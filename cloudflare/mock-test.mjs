/**
 * Kiểm tra logic Worker (RoomHub) bằng cách giả lập tối thiểu runtime
 * Durable Object của Cloudflare ngay trong Node — không cần wrangler/workerd.
 *
 * Chạy: node cloudflare/mock-test.mjs
 */
import { RoomHub } from "./worker.js";

class MockSocket {
  constructor() {
    this.readyState = 1; // WebSocket.OPEN
    this.sent = [];
    this.closedWith = null;
  }
  send(data) {
    if (this.readyState !== 1) throw new Error("send on closed socket");
    this.sent.push(JSON.parse(String(data)));
  }
  close(code, reason) {
    this.readyState = 3;
    this.closedWith = { code, reason };
  }
  last(pred) {
    return [...this.sent].reverse().find(pred);
  }
  joined() {
    return this.last((m) => m.type === "joined");
  }
  roomIs(status) {
    return this.last((m) => m.type === "room" && m.room && m.room.status === status);
  }
  errorIs(code) {
    return this.last((m) => m.type === "error" && m.code === code);
  }
}

function fakeState(storageData) {
  const data = storageData || new Map();
  return {
    storageData: data,
    storage: {
      async get(key) {
        const v = data.get(key);
        return v === undefined ? undefined : structuredClone(v);
      },
      async put(key, value) {
        data.set(key, structuredClone(value));
      },
      async getAlarm() {
        return null;
      },
      async setAlarm() {}
    },
    blockConcurrencyWhile(fn) {
      return fn();
    }
  };
}

const assert = (cond, label) => {
  if (!cond) throw new Error("ASSERT FAIL: " + label);
  console.log("ok -", label);
};

const state = fakeState();
const hub = new RoomHub(state, {});
await hub.ready;

async function msg(sock, obj) {
  await hub.handleMessage(sock, typeof obj === "string" ? obj : JSON.stringify(obj));
}
async function msgOn(h, sock, obj) {
  await h.handleMessage(sock, typeof obj === "string" ? obj : JSON.stringify(obj));
}

// --- room 1: seller creates, buyer joins, wrong code/roles ---
const A = new MockSocket();
await msg(A, { type: "create", role: "seller", amount: 2500000, desc: "Tai khoan game test" });
const aJ = A.joined();
assert(aJ && aJ.room.status === "waiting_peer", "A created waiting_peer room");
const code = aJ.room.code;
const tokenA = aJ.token;
assert(/^[A-Z0-9]{8}$/.test(code), "code 8 chars: " + code);
assert(aJ.room.fee === 25000 && aJ.room.total === 2525000, "fee 1% server-side");
assert(aJ.role === "seller" && tokenA.length >= 16, "A role+token");

const B = new MockSocket();
await msg(B, { type: "join", code: "ZZZZ9999" });
assert(B.errorIs("ROOM_NOT_FOUND"), "wrong code rejected");
await msg(B, { type: "join", code: code.toLowerCase() });
const bJ = B.joined();
assert(bJ.role === "buyer" && bJ.room.status === "awaiting_payment", "B joined as buyer (lowercase code ok)");
assert(A.roomIs("awaiting_payment") && A.roomIs("awaiting_payment").room.participants.buyer.online, "A sees buyer online");

// --- chat ---
const Out = new MockSocket();
await msg(Out, { type: "chat", text: "tin ngoai" });
assert(Out.errorIs("NOT_IN_ROOM"), "outsider chat rejected");
await msg(B, { type: "chat", text: "   " });
assert(B.errorIs("EMPTY_MESSAGE"), "blank chat rejected");
await msg(B, { type: "chat", text: "Chào bạn <script>alert(1)</script>" });
const chatA = A.last((m) => m.type === "chat");
assert(chatA && chatA.message.role === "buyer" && chatA.message.text.includes("<script>"), "chat broadcast verbatim with role");
await msg(B, { type: "chat", text: "y".repeat(500) });
const longChat = A.last((m) => m.type === "chat" && m.message.text.startsWith("yyy"));
assert(longChat && longChat.message.text.length === 300, "server trims chat to 300");

// --- flow + role enforcement ---
await msg(A, { type: "action", action: "deliver" });
assert(A.errorIs("INVALID_ACTION"), "seller cannot deliver before payment");
await msg(B, { type: "action", action: "pay" });
assert(A.roomIs("held") && B.roomIs("held"), "pay -> held both");
await msg(A, { type: "action", action: "deliver" });
assert(A.roomIs("delivered") && B.roomIs("delivered"), "deliver -> delivered both");
await msg(A, { type: "action", action: "confirm" });
assert(A.errorIs("INVALID_ACTION"), "seller cannot confirm");
await msg(B, { type: "action", action: "confirm" });
assert(A.roomIs("completed") && B.roomIs("completed"), "buyer confirm -> completed both");
await msg(A, { type: "action", action: "pay" });
assert(A.errorIs("INVALID_ACTION"), "no actions after completion");

// --- persistence across DO restart (new hub, same storage) ---
const hub2 = new RoomHub(state, {});
await hub2.ready;
const C = new MockSocket();
await msgOn(hub2, C, { type: "resume", code, role: "seller", token: "wrong" });
assert(C.errorIs("UNAUTHORIZED"), "resume wrong token rejected after restart");
await msgOn(hub2, C, { type: "resume", code, role: "seller", token: tokenA });
const cJ = C.joined();
assert(cJ && cJ.room.status === "completed", "room survives DO restart via storage");
assert(cJ.room.messages.length >= 2, "chat history survives restart: " + cJ.room.messages.length);
assert(cJ.room.participants.buyer.online === false, "stale online reset to offline on load");
assert(cJ.room.participants.seller.online === true, "resumed seller online again");

// replaced: another socket resumes same role on hub2
const D = new MockSocket();
await msgOn(hub2, D, { type: "resume", code, role: "seller", token: tokenA });
await msgOn(hub2, D, { type: "ping" });
assert(C.last((m) => m.type === "replaced"), "old socket got replaced");
assert(C.closedWith && C.closedWith.code === 4000, "old socket closed 4000");

// --- dispute room ---
const E = new MockSocket();
const F = new MockSocket();
await msgOn(hub2, E, { type: "create", role: "buyer", amount: 500000 });
const eJ = E.joined();
await msgOn(hub2, F, { type: "join", code: eJ.room.code });
await msgOn(hub2, E, { type: "action", action: "pay" });
await msgOn(hub2, F, { type: "action", action: "dispute" });
assert(E.roomIs("disputed") && F.roomIs("disputed"), "dispute -> disputed both");

// --- cancel room + chat blocked ---
const G = new MockSocket();
const H = new MockSocket();
await msgOn(hub2, G, { type: "create", role: "buyer", amount: 150000 });
const gJ = G.joined();
await msgOn(hub2, H, { type: "join", code: gJ.room.code });
await msgOn(hub2, G, { type: "action", action: "cancel" });
assert(G.roomIs("cancelled") && H.roomIs("cancelled"), "cancel -> cancelled both");
await msgOn(hub2, H, { type: "chat", text: "hello?" });
assert(H.errorIs("ROOM_CLOSED"), "chat after cancel rejected");
const I = new MockSocket();
await msgOn(hub2, I, { type: "join", code: gJ.room.code });
assert(I.errorIs("ROOM_CLOSED"), "join cancelled room rejected");

// --- leave frees slot before payment ---
const J = new MockSocket();
const K = new MockSocket();
await msgOn(hub2, J, { type: "create", role: "buyer", amount: 30000 });
const jJ = J.joined();
await msgOn(hub2, K, { type: "join", code: jJ.room.code });
await msgOn(hub2, J, { type: "leave" });
const freed = K.last((m) => m.type === "room" && m.room.status === "waiting_peer" && m.room.participants.buyer === null);
assert(freed, "leave before payment frees buyer slot (peer sees waiting_peer)");

// --- malformed input ---
const M = new MockSocket();
await msgOn(hub2, M, "{not json");
assert(M.errorIs("BAD_JSON"), "bad json rejected");
await msgOn(hub2, M, { type: "wat" });
assert(M.errorIs("UNKNOWN_TYPE"), "unknown type rejected");
await msgOn(hub2, M, { type: "create", role: "buyer", amount: 0 });
assert(M.errorIs("INVALID_AMOUNT"), "zero amount rejected");

// --- solo room deleted when creator leaves ---
const L = new MockSocket();
await msgOn(hub2, L, { type: "create", role: "seller", amount: 100000 });
const lJ = L.joined();
await msgOn(hub2, L, { type: "leave" });
await msgOn(hub2, M, { type: "join", code: lJ.room.code });
assert(M.errorIs("ROOM_NOT_FOUND"), "solo room deleted after creator leaves");

// --- email/password auth over HTTP routes ---
async function api(path, opts = {}) {
  const req = new Request("http://worker" + path, {
    method: opts.method || "GET",
    headers: {
      "Content-Type": "application/json",
      ...(opts.token ? { Authorization: "Bearer " + opts.token } : {})
    },
    body: opts.body ? JSON.stringify(opts.body) : undefined
  });
  const res = await hub2.fetch(req);
  let data = null;
  try {
    data = await res.json();
  } catch {}
  return { status: res.status, data };
}

let r = await api("/auth/config");
assert(r.status === 200 && r.data.emailPassword === true && r.data.providers.google === false && r.data.captchaSiteKey === null, "auth config public (no captcha/oauth env in mock)");

r = await api("/auth/register", { method: "POST", body: { email: "LanAnh@Example.com", name: "Lan Anh", password: "123" } });
assert(r.status === 400, "short password rejected");

r = await api("/auth/register", { method: "POST", body: { email: "LanAnh@Example.com", name: "Lan Anh", password: "mat-khau-123" } });
assert(r.status === 200 && r.data.token && r.data.user.email === "lananh@example.com" && r.data.user.name === "Lan Anh", "register ok, token issued");
const tokenLan = r.data.token;

r = await api("/auth/register", { method: "POST", body: { email: "lananh@example.com", password: "mat-khau-123" } });
assert(r.status === 409, "duplicate email rejected 409");

r = await api("/auth/login", { method: "POST", body: { email: "lananh@example.com", password: "sai-mat-khau" } });
assert(r.status === 401, "wrong password rejected 401");

r = await api("/auth/login", { method: "POST", body: { email: "lananh@example.com", password: "mat-khau-123" } });
assert(r.status === 200 && r.data.token, "login ok");
const tokenLan2 = r.data.token;

r = await api("/auth/me");
assert(r.status === 401, "me without token 401");
r = await api("/auth/me", { token: tokenLan2 });
assert(r.status === 200 && r.data.user.email === "lananh@example.com", "me with token returns user");

// --- authenticated room binding + /rooms/mine + resumeUser ---
const S1 = new MockSocket();
await msgOn(hub2, S1, { type: "auth", token: tokenLan2 });
assert(S1.last((m) => m.type === "auth_ok" && m.user && m.user.email === "lananh@example.com"), "ws auth_ok with user");
await msgOn(hub2, S1, { type: "create", role: "buyer", amount: 200000, desc: "Phong co tai khoan" });
const sJ = S1.joined();
assert(sJ && sJ.room.status === "waiting_peer", "logged-in user created room");

r = await api("/rooms/mine", { token: tokenLan2 });
assert(r.status === 200 && r.data.rooms.some((x) => x.code === sJ.room.code && x.role === "buyer"), "rooms/mine lists owned room");

await msgOn(hub2, S1, { type: "chat", text: "xin chào từ phòng có tài khoản" });
const namedChat = S1.last((m) => m.type === "chat");
assert(namedChat && namedChat.message.name === "Lan Anh", "chat entry carries account name");

const S2 = new MockSocket();
await msgOn(hub2, S2, { type: "resumeUser", code: sJ.room.code });
assert(S2.errorIs("UNAUTHORIZED"), "resumeUser without login rejected");
await msgOn(hub2, S2, { type: "auth", token: tokenLan2 });
await msgOn(hub2, S2, { type: "resumeUser", code: sJ.room.code });
assert(S2.joined() && S2.joined().role === "buyer", "resumeUser re-enters own room from new socket");

// second account cannot resume someone else's room
r = await api("/auth/register", { method: "POST", body: { email: "nguoi2@example.com", password: "mat-khau-456" } });
const token2 = r.data.token;
const S3 = new MockSocket();
await msgOn(hub2, S3, { type: "auth", token: token2 });
await msgOn(hub2, S3, { type: "resumeUser", code: sJ.room.code });
assert(S3.errorIs("UNAUTHORIZED"), "other account cannot resume room");

// filling the seller slot, then: stranger by code still ROOM_FULL, member by code rejoins own slot
const SG = new MockSocket();
await msgOn(hub2, SG, { type: "join", code: sJ.room.code });
assert(SG.joined() && SG.joined().role === "seller", "guest fills seller slot");
const S4 = new MockSocket();
await msgOn(hub2, S4, { type: "auth", token: token2 });
await msgOn(hub2, S4, { type: "join", code: sJ.room.code });
assert(S4.errorIs("ROOM_FULL"), "stranger joining a full room still gets ROOM_FULL");
const S5 = new MockSocket();
await msgOn(hub2, S5, { type: "auth", token: tokenLan2 });
await msgOn(hub2, S5, { type: "join", code: sJ.room.code });
assert(S5.joined() && S5.joined().role === "buyer", "member rejoining by code reconnects own slot instead of ROOM_FULL");
assert(S1.last((m) => m.type === "replaced"), "previous socket replaced on code rejoin");

// guest token rejoin by code (main room is seller=A via tokenA)
const TJ = new MockSocket();
await msgOn(hub2, TJ, { type: "join", code, token: tokenA });
assert(TJ.joined() && TJ.joined().role === "seller", "saved room token rejoins own slot by code");

// sessions + users survive restart (hub3 on same storage)
const hub3 = new RoomHub(state, {});
await hub3.ready;
r = await (async () => {
  const req = new Request("http://worker/auth/me", { headers: { Authorization: "Bearer " + tokenLan2 } });
  const res = await hub3.fetch(req);
  return { status: res.status, data: await res.json() };
})();
assert(r.status === 200 && r.data.user.email === "lananh@example.com", "session survives DO restart");

// logout revokes session
r = await api("/auth/logout", { method: "POST", token: tokenLan2, body: {} });
assert(r.status === 200, "logout ok");
r = await api("/auth/me", { token: tokenLan2 });
assert(r.status === 401, "token revoked after logout");

// --- hardening: session tokens are hashed at rest ---
const storedSessions = state.storageData.get("sessions:v1") || {};
const storedKeys = Object.keys(storedSessions);
assert(storedKeys.length > 0 && storedKeys.every((k) => /^[0-9a-f]{64}$/.test(k)), "session keys are sha256 hashes, not raw tokens");
assert(!storedKeys.includes(token2), "raw token never stored");

// --- hardening: OAuth upsert never auto-links a password account by email ---
const lanUser = hub2.users.get("lananh@example.com");
const oauthUser = await hub2.upsertOAuthUser("google", { sub: "g-sub-1", email: "lananh@example.com", name: "Lan Anh Google" });
assert(oauthUser.id !== lanUser.id, "google account with same email stays a separate user");
r = await api("/auth/login", { method: "POST", body: { email: "lananh@example.com", password: "mat-khau-123" } });
assert(r.status === 200, "original password account still logs in with its own password");
const oauthAgain = await hub2.upsertOAuthUser("google", { sub: "g-sub-1", email: "lananh@example.com", name: "Lan Anh Google" });
assert(oauthAgain.id === oauthUser.id, "same google sub resolves to same oauth user");

// --- hardening: Turnstile fail-closed when site key set but secret missing ---
const fakeReq = { headers: new Headers() };
assert((await hub2.verifyTurnstile("", fakeReq)) === true, "turnstile bypass when nothing configured");
const hubTs = new RoomHub(fakeState(), { TURNSTILE_SITE_KEY: "1x00000000000000000000AA" });
await hubTs.ready;
assert((await hubTs.verifyTurnstile("anything", fakeReq)) === false, "turnstile fail-closed when site key set but secret missing");

console.log("ALL WORKER MOCK TESTS PASSED, main room =", code);
