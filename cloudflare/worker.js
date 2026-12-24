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

export class RoomHub {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.rooms = new Map(); // code -> room (room.sockets là Set các socket đang gắn)
    this.info = new Map(); // socket -> { roomCode, role }
    this.ready = state.blockConcurrencyWhile(async () => {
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

  async fetch(request) {
    await this.ready;
    const url = new URL(request.url);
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
    this.info.set(server, { roomCode: null, role: null });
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
      info = { roomCode: null, role: null };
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
    return { joined: true, online: Boolean(participant.online) };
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
    const room = {
      code,
      amount,
      fee,
      total: amount + fee,
      desc,
      status: "waiting_peer",
      creatorRole: role,
      participants: {
        buyer: role === "buyer" ? { token, online: true, joinedAt: nowIso() } : null,
        seller: role === "seller" ? { token, online: true, joinedAt: nowIso() } : null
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

    const role = !room.participants.buyer ? "buyer" : !room.participants.seller ? "seller" : null;
    if (!role) {
      this.sendError(ws, "ROOM_FULL", "Phòng này đã đủ hai người. Mã phòng chỉ dùng cho một người mua và một người bán.");
      return;
    }

    this.leaveRoomSlot(ws);

    const token = newToken();
    room.participants[role] = { token, online: true, joinedAt: nowIso() };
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

    const entry = {
      id: randomHex(6),
      at: nowIso(),
      role,
      text
    };
    room.messages.push(entry);
    if (room.messages.length > 100) room.messages.splice(0, room.messages.length - 100);
    room.updatedAt = nowIso();
    this.broadcastPayload(room, { type: "chat", code: room.code, message: entry });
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
      if (msg.type === "create") this.handleCreate(ws, msg);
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
    if (url.pathname === "/") {
      return new Response(
        "GDTG WebSocket Worker — kết nối WebSocket tại /ws, kiểm tra máy chủ tại /healthz. Trang giao diện nằm trên Pages, không phải ở đây.",
        { status: 200, headers: { "Content-Type": "text/plain; charset=utf-8" } }
      );
    }
    if (url.pathname !== "/ws" && url.pathname !== "/healthz") {
      return new Response("Not Found", { status: 404 });
    }
    const stub = env.ROOMS.get(env.ROOMS.idFromName(HUB_NAME));
    return stub.fetch(request);
  }
};
