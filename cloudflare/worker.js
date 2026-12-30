/**
 * GDTG — Cloudflare Worker + Durable Object cho phòng giao dịch WebSocket.
 *
 * Bản này chạy trên Cloudflare Workers thay cho server.js (Node):
 * - Worker chỉ chuyển tiếp kết nối /ws tới một Durable Object duy nhất (RoomHub)
 *   giữ toàn bộ phòng trong bộ nhớ + DO storage (tự lưu bền, không mất khi Worker khởi động lại).
 * - Giao thức JSON qua WebSocket giữ nguyên như server.js để client hiện tại dùng lại được:
 *   client gửi {type:"create"|"join"|"resume"|"action"|"chat"|"leave"|"ping", ...}
 *   server trả {type:"joined"|"room"|"chat"|"error"|"left"|"replaced"|"pong", ...}
 *
 * Deploy: xem README.md trong thư mục này (npx wrangler deploy).
 */

const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const ROOM_TTL_MS = 24 * 60 * 60 * 1000;
const STORAGE_KEY = "rooms:v1";
const USERS_KEY = "users:v1";
const SESSIONS_KEY = "sessions:v1";
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const HUB_NAME = "gdtg-rooms";

function calcFee(amount) {
  if (!Number.isSafeInteger(amount) || amount <= 0) return 0;
  if (amount < 20000) return 0;
  if (amount <= 100000) return 3000;
  if (amount <= 500000) return 5000;
  if (amount <= 1000000) return 10000;
  return Math.round(amount * 0.01);
}

function randomBytes(length) {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bytes;
}

function randomHex(length) {
  return Array.from(randomBytes(length), (b) => b.toString(16).padStart(2, "0")).join("");
}

function randomCode() {
  const bytes = randomBytes(8);
  let code = "";
  for (let i = 0; i < 8; i += 1) code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return code;
}

function newToken() {
  return randomHex(18);
}

function nowIso() {
  return new Date().toISOString();
}

function normalizeCode(value) {
  return String(value || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
}

function clonePlain(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value));
}

function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function hexToBytes(hex) {
  const bytes = new Uint8Array(Math.floor(String(hex).length / 2));
  for (let i = 0; i < bytes.length; i += 1) bytes[i] = parseInt(String(hex).slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(text)));
  return bytesToHex(new Uint8Array(digest));
}

export class RoomHub {
  constructor(state, env) {
    this.state = state;
    this.env = env || {};
    this.rooms = new Map(); // code -> room (room.sockets là Set các socket đang gắn)
    this.info = new Map(); // socket -> { roomCode, role, user }
    this.users = new Map(); // email -> user record
    this.sessions = new Map(); // token -> { userId, exp }
    this.attempts = new Map(); // key -> { count, until } cho chống brute force
    this.ready = state.blockConcurrencyWhile(async () => {
      const savedUsers = await state.storage.get(USERS_KEY);
      if (savedUsers && typeof savedUsers === "object") this.users = new Map(Object.entries(savedUsers));
      const savedSessions = await state.storage.get(SESSIONS_KEY);
      if (savedSessions && typeof savedSessions === "object") {
        const now = Date.now();
        for (const [token, sess] of Object.entries(savedSessions)) {
          if (sess && sess.exp > now) this.sessions.set(token, sess);
        }
      }
      const saved = await state.storage.get(STORAGE_KEY);
      if (Array.isArray(saved)) {
        for (const raw of saved) {
          const room = { ...raw, sockets: new Set() };
          // Socket cũ không còn sau khi DO khởi động lại — đặt lại ngoại tuyến cho đúng.
          for (const role of ["buyer", "seller"]) {
            if (room.participants && room.participants[role]) room.participants[role].online = false;
          }
          this.rooms.set(raw.code, room);
        }
      }
      await this.scheduleCleanup();
    });
  }

  async scheduleCleanup() {
    try {
      const current = await this.state.storage.getAlarm();
      if (!current) await this.state.storage.setAlarm(Date.now() + 60 * 60 * 1000);
    } catch {
      /* storage không hỗ trợ alarm ở môi trường giả lập — bỏ qua */
    }
  }

  async alarm() {
    const cutoff = Date.now() - ROOM_TTL_MS;
    for (const [code, room] of this.rooms) {
      if (room.sockets.size === 0 && new Date(room.createdAt).getTime() < cutoff) this.rooms.delete(code);
    }
    await this.persist();
    await this.scheduleCleanup();
  }

  async persist() {
    const data = [];
    for (const room of this.rooms.values()) {
      const { sockets, ...rest } = room;
      data.push(clonePlain(rest));
    }
    await this.state.storage.put(STORAGE_KEY, data);
  }

  async persistAuth() {
    await this.state.storage.put(USERS_KEY, Object.fromEntries(this.users));
    await this.state.storage.put(SESSIONS_KEY, Object.fromEntries(this.sessions));
  }

  async fetch(request) {
    await this.ready;
    const url = new URL(request.url);
    if (url.pathname.startsWith("/auth/") || url.pathname === "/rooms/mine") {
      return this.handleHttpRoute(request, url);
    }
    if (url.pathname === "/healthz") {
      return Response.json({ ok: true, rooms: this.rooms.size });
    }
    if (String(request.headers.get("Upgrade") || "").toLowerCase() !== "websocket") {
      return new Response("Expected WebSocket", { status: 426 });
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    server.accept();
    this.info.set(server, { roomCode: null, role: null, user: null });
    server.addEventListener("message", (event) => {
      void this.handleMessage(server, event.data);
    });
    server.addEventListener("close", () => {
      void this.handleClose(server);
    });
    return new Response(null, { status: 101, webSocket: client });
  }

  async handleClose(ws) {
    this.detach(ws);
    this.info.delete(ws);
    await this.persist();
  }

  // ---------- helpers (cùng ngữ nghĩa với server.js) ----------

  infoOf(ws) {
    let info = this.info.get(ws);
    if (!info) {
      info = { roomCode: null, role: null, user: null };
      this.info.set(ws, info);
    }
    return info;
  }

  newCode() {
    for (let i = 0; i < 50; i += 1) {
      const code = randomCode();
      if (!this.rooms.has(code)) return code;
    }
    const err = new Error("Không tạo được mã phòng mới.");
    err.code = "CODE_EXHAUSTED";
    throw err;
  }

  addEvent(room, actorRole, text) {
    room.events.push({
      id: randomHex(6),
      at: nowIso(),
      actorRole: actorRole || null,
      text
    });
    if (room.events.length > 60) room.events.splice(0, room.events.length - 60);
    room.updatedAt = nowIso();
  }

  participantView(participant) {
    if (!participant) return null;
    return { joined: true, online: Boolean(participant.online), name: participant.name || null };
  }

  publicRoom(room) {
    return {
      code: room.code,
      amount: room.amount,
      fee: room.fee,
      total: room.total,
      desc: room.desc,
      status: room.status,
      creatorRole: room.creatorRole,
      participants: {
        buyer: this.participantView(room.participants.buyer),
        seller: this.participantView(room.participants.seller)
      },
      events: room.events.slice(-30),
      messages: room.messages.slice(-50),
      createdAt: room.createdAt,
      updatedAt: room.updatedAt
    };
  }

  send(ws, payload) {
    if (ws.readyState !== WebSocket.OPEN) return;
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      /* socket đang đóng — handler close sẽ dọn dẹp */
    }
  }

  sendError(ws, code, message) {
    this.send(ws, { type: "error", code, message });
  }

  sendRoom(ws, room) {
    this.send(ws, { type: "room", role: this.infoOf(ws).role || null, room: this.publicRoom(room) });
  }

  broadcast(room, exceptWs = null) {
    for (const ws of room.sockets) {
      if (ws !== exceptWs) this.sendRoom(ws, room);
    }
  }

  broadcastPayload(room, payload) {
    for (const ws of room.sockets) this.send(ws, payload);
  }

  sendJoined(ws, room, role, token) {
    this.send(ws, { type: "joined", role, token, room: this.publicRoom(room) });
  }

  detach(ws, options = {}) {
    const info = this.info.get(ws);
    const room = info && info.roomCode ? this.rooms.get(info.roomCode) : null;
    if (!room) return null;
    room.sockets.delete(ws);
    const role = info.role;
    info.roomCode = null;
    info.role = null;
    if (role && room.participants[role]) room.participants[role].online = false;
    if (!options.silent) this.broadcast(room);
    return room;
  }

  attach(ws, room, role) {
    const info = this.infoOf(ws);
    if (info.roomCode && info.roomCode !== room.code) this.detach(ws);
    else this.detach(ws, { silent: true });
    room.sockets.add(ws);
    info.roomCode = room.code;
    info.role = role;
    if (room.participants[role]) room.participants[role].online = true;
  }

  replaceSameRoleSocket(room, role, exceptWs) {
    for (const oldWs of [...room.sockets]) {
      if (oldWs !== exceptWs && this.infoOf(oldWs).role === role) {
        this.send(oldWs, { type: "replaced" });
        room.sockets.delete(oldWs);
        const info = this.infoOf(oldWs);
        info.roomCode = null;
        info.role = null;
        try {
          oldWs.close(4000, "replaced");
        } catch {
          /* ignore */
        }
      }
    }
  }

  leaveRoomSlot(ws) {
    const info = this.info.get(ws);
    const room = info && info.roomCode ? this.rooms.get(info.roomCode) : null;
    const role = info ? info.role : null;
    if (!room || !role) {
      this.detach(ws);
      return;
    }

    if (room.status === "waiting_peer" || room.status === "awaiting_payment") {
      this.detach(ws, { silent: true });
      room.participants[role] = null;
      if (!room.participants.buyer && !room.participants.seller) {
        this.rooms.delete(room.code);
        return;
      }
      room.status = "waiting_peer";
      this.addEvent(room, role, role === "buyer" ? "Người mua đã rời phòng — chờ đối tác" : "Người bán đã rời phòng — chờ đối tác");
      this.broadcast(room);
      return;
    }

    this.detach(ws);
  }

  // ---------- handlers (cùng ngữ nghĩa với server.js) ----------

  handleCreate(ws, msg) {
    const role = msg.role;
    if (role !== "buyer" && role !== "seller") {
      this.sendError(ws, "INVALID_ROLE", "Vai trò không hợp lệ.");
      return;
    }
    const amount = Number(msg.amount);
    if (!Number.isSafeInteger(amount) || amount <= 0 || amount > 999999999999) {
      this.sendError(ws, "INVALID_AMOUNT", "Giá trị giao dịch không hợp lệ.");
      return;
    }

    this.leaveRoomSlot(ws);

    const fee = calcFee(amount);
    const desc = typeof msg.desc === "string" ? msg.desc.trim().slice(0, 200) : "";
    const code = this.newCode();
    const token = newToken();
    const actor = this.infoOf(ws).user;
    const room = {
      code,
      amount,
      fee,
      total: amount + fee,
      desc,
      status: "waiting_peer",
      creatorRole: role,
      ownerUserId: actor ? actor.id : null,
      participants: {
        buyer: role === "buyer" ? { token, online: true, joinedAt: nowIso(), userId: actor ? actor.id : null, name: actor ? actor.name : null } : null,
        seller: role === "seller" ? { token, online: true, joinedAt: nowIso(), userId: actor ? actor.id : null, name: actor ? actor.name : null } : null
      },
      sockets: new Set(),
      events: [],
      messages: [],
      createdAt: nowIso(),
      updatedAt: nowIso()
    };

    this.addEvent(room, role, role === "buyer" ? "Người mua tạo phòng" : "Người bán tạo phòng");
    this.rooms.set(code, room);
    this.attach(ws, room, role);
    this.sendJoined(ws, room, role, token);
    this.broadcast(room, ws);
  }

  handleJoin(ws, msg) {
    const code = normalizeCode(msg.code);
    if (code.length !== 8) {
      this.sendError(ws, "INVALID_CODE", "Mã phòng cần đủ 8 ký tự chữ và số.");
      return;
    }

    const room = this.rooms.get(code);
    if (!room) {
      this.sendError(ws, "ROOM_NOT_FOUND", "Không tìm thấy phòng với mã này. Kiểm tra lại mã phòng.");
      return;
    }
    if (room.status === "cancelled") {
      this.sendError(ws, "ROOM_CLOSED", "Phòng này đã huỷ.");
      return;
    }
    if (this.infoOf(ws).roomCode === room.code) {
      this.sendError(ws, "ALREADY_IN_ROOM", "Bạn đã ở trong phòng này.");
      return;
    }

    // Đã là thành viên của phòng (cùng tài khoản, hoặc đúng token phòng đã lưu):
    // nối lại đúng vai cũ thay vì báo phòng đã đủ người — trường hợp người dùng
    // lỡ đóng tab/thoát ra rồi vào lại bằng mã phòng.
    const actorInfo = this.infoOf(ws);
    const isMember = (participant) =>
      Boolean(participant) &&
      ((actorInfo.user && participant.userId === actorInfo.user.id) ||
        (typeof msg.token === "string" && msg.token && participant.token === msg.token));
    let rejoinRole = null;
    if (isMember(room.participants.buyer)) rejoinRole = "buyer";
    else if (isMember(room.participants.seller)) rejoinRole = "seller";
    if (rejoinRole) {
      if (actorInfo.roomCode && actorInfo.roomCode !== room.code) this.leaveRoomSlot(ws);
      this.replaceSameRoleSocket(room, rejoinRole, ws);
      this.attach(ws, room, rejoinRole);
      this.sendJoined(ws, room, rejoinRole, room.participants[rejoinRole].token);
      this.broadcast(room, ws);
      return;
    }

    const role = !room.participants.buyer ? "buyer" : !room.participants.seller ? "seller" : null;
    if (!role) {
      this.sendError(ws, "ROOM_FULL", "Phòng này đã đủ hai người. Mã phòng chỉ dùng cho một người mua và một người bán.");
      return;
    }

    this.leaveRoomSlot(ws);

    const actor = this.infoOf(ws).user;
    const token = newToken();
    room.participants[role] = { token, online: true, joinedAt: nowIso(), userId: actor ? actor.id : null, name: actor ? actor.name : null };
    this.attach(ws, room, role);
    this.addEvent(room, role, role === "buyer" ? "Người mua đã vào phòng" : "Người bán đã vào phòng");

    if (room.participants.buyer && room.participants.seller && room.status === "waiting_peer") {
      room.status = "awaiting_payment";
      this.addEvent(room, null, "Đã đủ hai bên — chờ người mua thanh toán");
    }

    this.sendJoined(ws, room, role, token);
    this.broadcast(room, ws);
  }

  handleResume(ws, msg) {
    const code = normalizeCode(msg.code);
    const role = msg.role;
    const token = typeof msg.token === "string" ? msg.token : "";
    const room = this.rooms.get(code);

    if (!room) {
      this.sendError(ws, "ROOM_NOT_FOUND", "Không tìm thấy phòng với mã này.");
      return;
    }
    if (room.status === "cancelled") {
      this.sendError(ws, "ROOM_CLOSED", "Phòng này đã huỷ.");
      return;
    }
    if (role !== "buyer" && role !== "seller") {
      this.sendError(ws, "INVALID_ROLE", "Vai trò không hợp lệ.");
      return;
    }

    const participant = room.participants[role];
    if (!participant || participant.token !== token) {
      this.sendError(ws, "UNAUTHORIZED", "Phiên kết nối không hợp lệ. Hãy vào phòng lại bằng mã phòng.");
      return;
    }

    if (this.infoOf(ws).roomCode && this.infoOf(ws).roomCode !== room.code) this.leaveRoomSlot(ws);
    this.replaceSameRoleSocket(room, role, ws);
    this.attach(ws, room, role);
    this.sendJoined(ws, room, role, token);
    this.broadcast(room, ws);
  }

  handleAction(ws, msg) {
    const info = this.info.get(ws);
    const room = info && info.roomCode ? this.rooms.get(info.roomCode) : null;
    const role = info ? info.role : null;
    if (!room || !role) {
      this.sendError(ws, "NOT_IN_ROOM", "Bạn chưa ở trong phòng nào.");
      return;
    }

    const action = String(msg.action || "");
    const invalid = (message) => this.sendError(ws, "INVALID_ACTION", message);

    if (action === "pay") {
      if (role !== "buyer" || room.status !== "awaiting_payment") {
        invalid("Chỉ người mua mới xác nhận thanh toán được, khi phòng đang chờ thanh toán.");
        return;
      }
      room.status = "held";
      this.addEvent(room, role, "Người mua đã thanh toán — GDTG đang giữ tiền");
    } else if (action === "deliver") {
      if (role !== "seller" || room.status !== "held") {
        invalid("Chỉ người bán mới xác nhận bàn giao được, khi GDTG đang giữ tiền.");
        return;
      }
      room.status = "delivered";
      this.addEvent(room, role, "Người bán đã bàn giao — chờ người mua xác nhận");
    } else if (action === "confirm") {
      if (role !== "buyer" || room.status !== "delivered") {
        invalid("Chỉ người mua mới xác nhận hoàn tất được, sau khi người bán bàn giao.");
        return;
      }
      room.status = "completed";
      this.addEvent(room, role, "Người mua xác nhận hoàn tất — đã tất toán cho người bán");
    } else if (action === "dispute") {
      if (room.status !== "held" && room.status !== "delivered") {
        invalid("Chỉ mở tranh chấp được khi tiền đang được giữ hoặc đã bàn giao.");
        return;
      }
      room.status = "disputed";
      this.addEvent(room, role, role === "buyer" ? "Người mua mở tranh chấp" : "Người bán mở tranh chấp");
    } else if (action === "cancel") {
      if (room.status !== "waiting_peer" && room.status !== "awaiting_payment") {
        invalid("Chỉ huỷ phòng được trước khi người mua thanh toán.");
        return;
      }
      room.status = "cancelled";
      this.addEvent(room, role, "Phòng đã bị huỷ");
    } else {
      invalid("Thao tác không hợp lệ.");
      return;
    }

    this.broadcast(room);
  }

  handleLeave(ws) {
    this.leaveRoomSlot(ws);
    this.send(ws, { type: "left" });
  }

  handleChat(ws, msg) {
    const info = this.info.get(ws);
    const room = info && info.roomCode ? this.rooms.get(info.roomCode) : null;
    const role = info ? info.role : null;
    if (!room || !role) {
      this.sendError(ws, "NOT_IN_ROOM", "Bạn chưa ở trong phòng nào.");
      return;
    }
    if (room.status === "cancelled") {
      this.sendError(ws, "ROOM_CLOSED", "Phòng đã huỷ nên không thể gửi tin nhắn.");
      return;
    }

    const text = typeof msg.text === "string" ? msg.text.trim().slice(0, 300) : "";
    if (!text) {
      this.sendError(ws, "EMPTY_MESSAGE", "Vui lòng nhập nội dung tin nhắn.");
      return;
    }

    const sender = room.participants[role];
    const entry = {
      id: randomHex(6),
      at: nowIso(),
      role,
      name: sender && sender.name ? sender.name : null,
      text
    };
    room.messages.push(entry);
    if (room.messages.length > 100) room.messages.splice(0, room.messages.length - 100);
    room.updatedAt = nowIso();
    this.broadcastPayload(room, { type: "chat", code: room.code, message: entry });
  }

  // ---------- Tài khoản & phiên đăng nhập ----------

  publicUser(user) {
    if (!user) return null;
    return { id: user.id, email: user.email, name: user.name || null };
  }

  userById(id) {
    for (const user of this.users.values()) {
      if (user.id === id) return user;
    }
    return null;
  }

  bearerToken(request) {
    const header = String(request.headers.get("Authorization") || "");
    const match = header.match(/^Bearer\s+(.+)$/i);
    return match ? match[1].trim() : "";
  }

  async userFromToken(token) {
    if (!token) return null;
    const key = await sha256Hex(token);
    const sess = this.sessions.get(key);
    if (!sess) return null;
    if (!sess.exp || sess.exp <= Date.now()) {
      this.sessions.delete(key);
      await this.persistAuth();
      return null;
    }
    return this.userById(sess.userId);
  }

  async makeSession(userId) {
    const token = randomHex(24);
    // Chỉ lưu hash của token — lộ storage cũng không lấy được phiên đăng nhập.
    this.sessions.set(await sha256Hex(token), { userId, exp: Date.now() + SESSION_TTL_MS });
    await this.persistAuth();
    return token;
  }

  async hashPassword(password, saltBytes) {
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits(
      { name: "PBKDF2", salt: saltBytes, iterations: 100000, hash: "SHA-256" },
      key,
      256
    );
    return bytesToHex(new Uint8Array(bits));
  }

  async verifyPassword(password, stored) {
    if (!stored || typeof stored !== "string") return false;
    const sep = stored.indexOf(":");
    if (sep <= 0) return false;
    const salt = hexToBytes(stored.slice(0, sep));
    const expected = stored.slice(sep + 1);
    const actual = await this.hashPassword(password, salt);
    if (actual.length !== expected.length) return false;
    let diff = 0;
    for (let i = 0; i < actual.length; i += 1) diff |= actual.charCodeAt(i) ^ expected.charCodeAt(i);
    return diff === 0;
  }

  rateKey(request, email) {
    return `${request.headers.get("CF-Connecting-IP") || "unknown"}|${email}`;
  }

  rateLimited(key) {
    const now = Date.now();
    const rec = this.attempts.get(key);
    if (!rec || rec.until <= now) {
      this.attempts.set(key, { count: 0, until: now + 60000 });
      return false;
    }
    return rec.count >= 12;
  }

  recordAttempt(key, ok) {
    if (ok) {
      this.attempts.delete(key);
      return;
    }
    const now = Date.now();
    const rec = this.attempts.get(key);
    if (!rec || rec.until <= now) this.attempts.set(key, { count: 1, until: now + 60000 });
    else rec.count += 1;
  }

  async verifyTurnstile(token, request) {
    const secret = this.env.TURNSTILE_SECRET_KEY;
    // Chưa cấu hình gì (môi trường dev) thì bỏ qua. Đã đặt site key mà thiếu secret
    // thì chặn đăng nhập (fail-closed) — phải đặt cả hai khóa cùng lúc.
    if (!secret) return !this.env.TURNSTILE_SITE_KEY;
    if (!token) return false;
    try {
      const form = new FormData();
      form.append("secret", secret);
      form.append("response", String(token));
      const ip = request.headers.get("CF-Connecting-IP");
      if (ip) form.append("remoteip", ip);
      const res = await fetch(TURNSTILE_VERIFY_URL, { method: "POST", body: form });
      const data = await res.json();
      return data.success === true;
    } catch {
      return false;
    }
  }

  json(data, status = 200) {
    return Response.json(data, {
      status,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS"
      }
    });
  }

  async readJson(request) {
    try {
      const body = await request.json();
      return body && typeof body === "object" ? body : {};
    } catch {
      return {};
    }
  }

  newUserId() {
    let id = randomHex(8);
    while (this.userById(id)) id = randomHex(8);
    return id;
  }

  async authRegister(request) {
    const body = await this.readJson(request);
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    const name = String(body.name || "").trim().slice(0, 60) || email.split("@")[0] || "Thành viên";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return this.json({ error: "Email không hợp lệ." }, 400);
    if (password.length < 8 || password.length > 200) return this.json({ error: "Mật khẩu cần từ 8 đến 200 ký tự." }, 400);
    const key = this.rateKey(request, email);
    if (this.rateLimited(key)) return this.json({ error: "Quá nhiều lần thử. Hãy chờ một phút rồi thử lại." }, 429);
    if (!(await this.verifyTurnstile(body.turnstileToken, request))) {
      return this.json({ error: "Xác minh không phải robot chưa đạt. Hãy thử lại." }, 400);
    }
    if (this.users.has(email)) return this.json({ error: "Email này đã có tài khoản. Hãy đăng nhập." }, 409);

    const salt = randomBytes(16);
    const hash = await this.hashPassword(password, salt);
    const user = {
      id: this.newUserId(),
      email,
      name,
      pass: `${bytesToHex(salt)}:${hash}`,
      providers: {},
      createdAt: nowIso()
    };
    this.users.set(email, user);
    this.recordAttempt(key, true);
    const token = await this.makeSession(user.id);
    return this.json({ token, user: this.publicUser(user) });
  }

  async authLogin(request) {
    const body = await this.readJson(request);
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    const key = this.rateKey(request, email);
    if (this.rateLimited(key)) return this.json({ error: "Quá nhiều lần thử. Hãy chờ một phút rồi thử lại." }, 429);
    if (!(await this.verifyTurnstile(body.turnstileToken, request))) {
      return this.json({ error: "Xác minh không phải robot chưa đạt. Hãy thử lại." }, 400);
    }
    const user = this.users.get(email);
    const ok = Boolean(user && user.pass && (await this.verifyPassword(password, user.pass)));
    if (!ok) {
      this.recordAttempt(key, false);
      return this.json({ error: "Email hoặc mật khẩu không đúng." }, 401);
    }
    this.recordAttempt(key, true);
    const token = await this.makeSession(user.id);
    return this.json({ token, user: this.publicUser(user) });
  }

  async authMe(request) {
    const user = await this.userFromToken(this.bearerToken(request));
    if (!user) return this.json({ error: "Bạn chưa đăng nhập." }, 401);
    return this.json({ user: this.publicUser(user) });
  }

  async authLogout(request) {
    const token = this.bearerToken(request);
    if (token && this.sessions.delete(await sha256Hex(token))) await this.persistAuth();
    return this.json({ ok: true });
  }

  async roomsMine(request) {
    const user = await this.userFromToken(this.bearerToken(request));
    if (!user) return this.json({ error: "Bạn chưa đăng nhập." }, 401);
    const mine = [];
    for (const room of this.rooms.values()) {
      const role =
        room.participants.buyer && room.participants.buyer.userId === user.id
          ? "buyer"
          : room.participants.seller && room.participants.seller.userId === user.id
            ? "seller"
            : null;
      if (!role) continue;
      mine.push({
        code: room.code,
        status: room.status,
        amount: room.amount,
        fee: room.fee,
        total: room.total,
        desc: room.desc,
        role,
        creatorRole: room.creatorRole,
        createdAt: room.createdAt,
        updatedAt: room.updatedAt
      });
    }
    mine.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
    return this.json({ rooms: mine, user: this.publicUser(user) });
  }

  oauthEnabled(provider) {
    if (provider === "google") return Boolean(this.env.GOOGLE_CLIENT_ID && this.env.GOOGLE_CLIENT_SECRET);
    if (provider === "facebook") return Boolean(this.env.FACEBOOK_APP_ID && this.env.FACEBOOK_APP_SECRET);
    return false;
  }

  isAllowedReturn(target) {
    if (!target) return false;
    try {
      const url = new URL(target);
      if (this.env.AUTH_RETURN_ORIGIN && url.origin === this.env.AUTH_RETURN_ORIGIN) return true;
      if (url.protocol === "https:" && url.hostname === "gdtg.pages.dev") return true;
      if (url.protocol === "https:" && url.hostname.endsWith(".pages.dev")) return true;
      if ((url.protocol === "http:" || url.protocol === "https:") && (url.hostname === "localhost" || url.hostname === "127.0.0.1")) return true;
      return false;
    } catch {
      return false;
    }
  }

  startOAuth(provider, url) {
    if (!this.oauthEnabled(provider)) return this.json({ error: "Đăng nhập bằng " + provider + " chưa được cấu hình." }, 404);
    const returnTo = url.searchParams.get("returnTo") || "";
    if (!this.isAllowedReturn(returnTo)) return this.json({ error: "Địa chỉ quay lại không hợp lệ." }, 400);
    const state = randomHex(16);
    const redirectUri = `${url.origin}/auth/${provider}/callback`;
    const params = new URLSearchParams({ redirect_uri: redirectUri, state });
    let target;
    if (provider === "google") {
      params.set("client_id", this.env.GOOGLE_CLIENT_ID);
      params.set("response_type", "code");
      params.set("scope", "openid email profile");
      params.set("access_type", "online");
      params.set("prompt", "select_account");
      target = `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
    } else {
      params.set("client_id", this.env.FACEBOOK_APP_ID);
      params.set("scope", "email,public_profile");
      target = `https://www.facebook.com/v19.0/dialog/oauth?${params}`;
    }
    return this.state.storage.put(`oauth:${state}`, { provider, returnTo, at: Date.now() }).then(() => Response.redirect(target, 302));
  }

  async googleProfile(code, redirectUri) {
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: this.env.GOOGLE_CLIENT_ID,
        client_secret: this.env.GOOGLE_CLIENT_SECRET,
        redirect_uri: redirectUri,
        grant_type: "authorization_code"
      })
    });
    if (!tokenRes.ok) throw new Error("google token");
    const tokenData = await tokenRes.json();
    const res = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: `Bearer ${tokenData.access_token}` }
    });
    if (!res.ok) throw new Error("google userinfo");
    const profile = await res.json();
    return { sub: String(profile.sub || ""), email: profile.email || null, name: profile.name || null };
  }

  async facebookProfile(code, redirectUri) {
    const tokenUrl = new URL("https://graph.facebook.com/v19.0/oauth/access_token");
    tokenUrl.searchParams.set("client_id", this.env.FACEBOOK_APP_ID);
    tokenUrl.searchParams.set("client_secret", this.env.FACEBOOK_APP_SECRET);
    tokenUrl.searchParams.set("redirect_uri", redirectUri);
    tokenUrl.searchParams.set("code", code);
    const tokenRes = await fetch(tokenUrl);
    if (!tokenRes.ok) throw new Error("facebook token");
    const tokenData = await tokenRes.json();
    const meUrl = new URL("https://graph.facebook.com/v19.0/me");
    meUrl.searchParams.set("fields", "id,name,email");
    meUrl.searchParams.set("access_token", tokenData.access_token);
    const res = await fetch(meUrl);
    if (!res.ok) throw new Error("facebook me");
    const profile = await res.json();
    return { sub: String(profile.id || ""), email: profile.email || null, name: profile.name || null };
  }

  async upsertOAuthUser(provider, profile) {
    let user = null;
    for (const candidate of this.users.values()) {
      if (candidate.providers && candidate.providers[provider] === profile.sub) {
        user = candidate;
        break;
      }
    }
    if (!user) {
      const email = profile.email || `${provider}_${profile.sub}@no-email.local`;
      // Không tự liên kết tài khoản OAuth với tài khoản mật khẩu trùng email:
      // hệ thống chưa xác minh quyền sở hữu email, liên kết tự động sẽ cho phép
      // kẻ tấn công chiếm sẵn tài khoản bằng email của nạn nhân rồi vẫn giữ mật khẩu.
      const emailTaken = [...this.users.values()].some((candidate) => candidate.email === email);
      user = {
        id: this.newUserId(),
        email,
        name: profile.name || email.split("@")[0],
        pass: null,
        providers: {},
        createdAt: nowIso()
      };
      this.users.set(emailTaken ? `${provider}:${profile.sub}` : email, user);
    }
    if (!user.providers) user.providers = {};
    user.providers[provider] = profile.sub;
    if (profile.name && user.pass === null) user.name = profile.name;
    await this.persistAuth();
    return user;
  }

  async oauthCallback(provider, request, url) {
    const code = url.searchParams.get("code") || "";
    const state = url.searchParams.get("state") || "";
    const rec = state ? await this.state.storage.get(`oauth:${state}`) : null;
    if (state) await this.state.storage.delete(`oauth:${state}`);
    const fail = (message) => {
      if (rec && rec.returnTo) return Response.redirect(`${rec.returnTo}#auth_error=${encodeURIComponent(message)}`, 302);
      return this.json({ error: message }, 400);
    };

    if (!code || !rec || rec.provider !== provider) return fail("Phiên đăng nhập đã hết hạn. Hãy thử lại.");
    if (Date.now() - rec.at > 10 * 60 * 1000) return fail("Phiên đăng nhập đã hết hạn. Hãy thử lại.");

    const redirectUri = `${url.origin}/auth/${provider}/callback`;
    let profile;
    try {
      profile = provider === "google" ? await this.googleProfile(code, redirectUri) : await this.facebookProfile(code, redirectUri);
    } catch {
      return fail("Đăng nhập bằng " + provider + " thất bại. Hãy thử lại.");
    }
    if (!profile || !profile.sub) return fail("Không lấy được thông tin tài khoản. Hãy thử lại.");

    const user = await this.upsertOAuthUser(provider, profile);
    const token = await this.makeSession(user.id);
    return Response.redirect(`${rec.returnTo}#auth_token=${token}`, 302);
  }

  async handleHttpRoute(request, url) {
    const path = url.pathname;
    try {
      if (path === "/auth/config" && request.method === "GET") {
        return this.json({
          emailPassword: true,
          captchaSiteKey: this.env.TURNSTILE_SITE_KEY || null,
          providers: {
            google: this.oauthEnabled("google"),
            facebook: this.oauthEnabled("facebook")
          }
        });
      }
      if (path === "/auth/register" && request.method === "POST") return this.authRegister(request);
      if (path === "/auth/login" && request.method === "POST") return this.authLogin(request);
      if (path === "/auth/me" && request.method === "GET") return this.authMe(request);
      if (path === "/auth/logout" && request.method === "POST") return this.authLogout(request);
      if (path === "/rooms/mine" && request.method === "GET") return this.roomsMine(request);
      if (path === "/auth/google" && request.method === "GET") return this.startOAuth("google", url);
      if (path === "/auth/facebook" && request.method === "GET") return this.startOAuth("facebook", url);
      if (path === "/auth/google/callback" && request.method === "GET") return this.oauthCallback("google", request, url);
      if (path === "/auth/facebook/callback" && request.method === "GET") return this.oauthCallback("facebook", request, url);
    } catch {
      return this.json({ error: "Máy chủ gặp lỗi. Hãy thử lại." }, 500);
    }
    return this.json({ error: "Không tìm thấy." }, 404);
  }

  async handleAuthMessage(ws, msg) {
    const user = await this.userFromToken(typeof msg.token === "string" ? msg.token : "");
    const info = this.infoOf(ws);
    if (user) {
      info.user = this.publicUser(user);
      this.send(ws, { type: "auth_ok", user: info.user });
    } else {
      info.user = null;
      this.send(ws, { type: "auth_error", message: "Phiên đăng nhập đã hết hạn hoặc không hợp lệ." });
    }
  }

  handleDeauth(ws) {
    this.infoOf(ws).user = null;
    this.send(ws, { type: "auth_ok", user: null });
  }

  handleResumeUser(ws, msg) {
    const info = this.infoOf(ws);
    if (!info.user) {
      this.sendError(ws, "UNAUTHORIZED", "Hãy đăng nhập để quay lại phòng này.");
      return;
    }
    const code = normalizeCode(msg.code);
    if (code.length !== 8) {
      this.sendError(ws, "INVALID_CODE", "Mã phòng cần đủ 8 ký tự chữ và số.");
      return;
    }
    const room = this.rooms.get(code);
    if (!room) {
      this.sendError(ws, "ROOM_NOT_FOUND", "Không tìm thấy phòng với mã này.");
      return;
    }
    if (room.status === "cancelled") {
      this.sendError(ws, "ROOM_CLOSED", "Phòng này đã huỷ.");
      return;
    }
    const role = ["buyer", "seller"].find((r) => room.participants[r] && room.participants[r].userId === info.user.id) || null;
    if (!role) {
      this.sendError(ws, "UNAUTHORIZED", "Tài khoản này không phải thành viên của phòng.");
      return;
    }

    if (info.roomCode && info.roomCode !== room.code) this.leaveRoomSlot(ws);
    this.replaceSameRoleSocket(room, role, ws);
    this.attach(ws, room, role);
    this.sendJoined(ws, room, role, room.participants[role].token);
    this.broadcast(room, ws);
  }

  async handleMessage(ws, raw) {
    await this.ready;
    let msg;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      this.sendError(ws, "BAD_JSON", "Dữ liệu gửi lên không hợp lệ.");
      await this.persist();
      return;
    }

    if (!msg || typeof msg !== "object") {
      this.sendError(ws, "BAD_MESSAGE", "Dữ liệu gửi lên không hợp lệ.");
      await this.persist();
      return;
    }

    try {
      if (msg.type === "auth") await this.handleAuthMessage(ws, msg);
      else if (msg.type === "deauth") this.handleDeauth(ws);
      else if (msg.type === "resumeUser") this.handleResumeUser(ws, msg);
      else if (msg.type === "create") this.handleCreate(ws, msg);
      else if (msg.type === "join") this.handleJoin(ws, msg);
      else if (msg.type === "resume") this.handleResume(ws, msg);
      else if (msg.type === "action") this.handleAction(ws, msg);
      else if (msg.type === "chat") this.handleChat(ws, msg);
      else if (msg.type === "leave") this.handleLeave(ws);
      else if (msg.type === "ping") this.send(ws, { type: "pong", at: Date.now() });
      else this.sendError(ws, "UNKNOWN_TYPE", "Loại dữ liệu không được hỗ trợ.");
    } catch (err) {
      this.sendError(ws, err.code || "SERVER_ERROR", "Máy chủ gặp lỗi khi xử lý yêu cầu.");
    }
    await this.persist();
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (
      request.method === "OPTIONS" &&
      (url.pathname.startsWith("/auth/") || url.pathname === "/rooms/mine")
    ) {
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Headers": "Content-Type, Authorization",
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS"
        }
      });
    }
    if (url.pathname === "/") {
      return new Response(
        "GDTG WebSocket Worker — kết nối WebSocket tại /ws, kiểm tra máy chủ tại /healthz. Trang giao diện nằm trên Pages, không phải ở đây.",
        { status: 200, headers: { "Content-Type": "text/plain; charset=utf-8" } }
      );
    }
    if (
      url.pathname !== "/ws" &&
      url.pathname !== "/healthz" &&
      !url.pathname.startsWith("/auth/") &&
      url.pathname !== "/rooms/mine"
    ) {
      return new Response("Not Found", { status: 404 });
    }
    const stub = env.ROOMS.get(env.ROOMS.idFromName(HUB_NAME));
    return stub.fetch(request);
  }
};
