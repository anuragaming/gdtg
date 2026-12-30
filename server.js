const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const os = require("os");
const { WebSocket, WebSocketServer } = require("ws");

const PAGES_ROOT = path.join(__dirname, "cloudflare", "pages");
const ROOT = PAGES_ROOT;
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || "0.0.0.0";
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const ROOM_TTL_MS = 24 * 60 * 60 * 1000;

const rooms = new Map();

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8"
};

function calcFee(amount) {
  if (!Number.isSafeInteger(amount) || amount <= 0) return 0;
  if (amount < 20000) return 0;
  if (amount <= 100000) return 3000;
  if (amount <= 500000) return 5000;
  if (amount <= 1000000) return 10000;
  return Math.round(amount * 0.01);
}

function randomCode() {
  const bytes = crypto.randomBytes(8);
  let code = "";
  for (let i = 0; i < 8; i += 1) code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return code;
}

function newCode() {
  for (let i = 0; i < 50; i += 1) {
    const code = randomCode();
    if (!rooms.has(code)) return code;
  }
  const err = new Error("Không tạo được mã phòng mới.");
  err.code = "CODE_EXHAUSTED";
  throw err;
}

function newToken() {
  return crypto.randomBytes(18).toString("hex");
}

function nowIso() {
  return new Date().toISOString();
}

function normalizeCode(value) {
  return String(value || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
}

function addEvent(room, actorRole, text) {
  room.events.push({
    id: crypto.randomBytes(6).toString("hex"),
    at: nowIso(),
    actorRole: actorRole || null,
    text
  });
  if (room.events.length > 60) room.events.splice(0, room.events.length - 60);
  room.updatedAt = nowIso();
}

function participantView(participant) {
  if (!participant) return null;
  return { joined: true, online: Boolean(participant.online) };
}

function publicRoom(room) {
  return {
    code: room.code,
    amount: room.amount,
    fee: room.fee,
    total: room.total,
    desc: room.desc,
    status: room.status,
    creatorRole: room.creatorRole,
    participants: {
      buyer: participantView(room.participants.buyer),
      seller: participantView(room.participants.seller)
    },
    events: room.events.slice(-30),
    messages: room.messages.slice(-50),
    createdAt: room.createdAt,
    updatedAt: room.updatedAt
  };
}

function send(ws, payload) {
  if (ws.readyState !== WebSocket.OPEN) return;
  try {
    ws.send(JSON.stringify(payload));
  } catch {
    /* socket đang đóng — handler close sẽ dọn dẹp */
  }
}

function sendError(ws, code, message) {
  send(ws, { type: "error", code, message });
}

function sendRoom(ws, room) {
  send(ws, { type: "room", role: ws.role || null, room: publicRoom(room) });
}

function broadcast(room, exceptWs = null) {
  for (const ws of room.sockets) {
    if (ws !== exceptWs) sendRoom(ws, room);
  }
}

function broadcastPayload(room, payload) {
  for (const ws of room.sockets) send(ws, payload);
}

function sendJoined(ws, room, role, token) {
  send(ws, { type: "joined", role, token, room: publicRoom(room) });
}

function detach(ws, options = {}) {
  const room = ws.roomCode ? rooms.get(ws.roomCode) : null;
  if (!room) return null;
  room.sockets.delete(ws);
  const role = ws.role;
  ws.roomCode = null;
  ws.role = null;
  if (role && room.participants[role]) room.participants[role].online = false;
  if (!options.silent) broadcast(room);
  return room;
}

function attach(ws, room, role) {
  if (ws.roomCode && ws.roomCode !== room.code) detach(ws);
  else detach(ws, { silent: true });
  room.sockets.add(ws);
  ws.roomCode = room.code;
  ws.role = role;
  if (room.participants[role]) room.participants[role].online = true;
}

function replaceSameRoleSocket(room, role, exceptWs) {
  for (const oldWs of [...room.sockets]) {
    if (oldWs !== exceptWs && oldWs.role === role) {
      send(oldWs, { type: "replaced" });
      room.sockets.delete(oldWs);
      oldWs.roomCode = null;
      oldWs.role = null;
      oldWs.close(4000, "replaced");
    }
  }
}

function handleCreate(ws, msg) {
  const role = msg.role;
  if (role !== "buyer" && role !== "seller") {
    sendError(ws, "INVALID_ROLE", "Vai trò không hợp lệ.");
    return;
  }
  const amount = Number(msg.amount);
  if (!Number.isSafeInteger(amount) || amount <= 0 || amount > 999999999999) {
    sendError(ws, "INVALID_AMOUNT", "Giá trị giao dịch không hợp lệ.");
    return;
  }

  leaveRoomSlot(ws);

  const fee = calcFee(amount);
  const desc = typeof msg.desc === "string" ? msg.desc.trim().slice(0, 200) : "";
  const code = newCode();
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

  addEvent(room, role, role === "buyer" ? "Người mua tạo phòng" : "Người bán tạo phòng");
  rooms.set(code, room);
  attach(ws, room, role);
  sendJoined(ws, room, role, token);
  broadcast(room, ws);
}

function handleJoin(ws, msg) {
  const code = normalizeCode(msg.code);
  if (code.length !== 8) {
    sendError(ws, "INVALID_CODE", "Mã phòng cần đủ 8 ký tự chữ và số.");
    return;
  }

  const room = rooms.get(code);
  if (!room) {
    sendError(ws, "ROOM_NOT_FOUND", "Không tìm thấy phòng với mã này. Kiểm tra lại mã phòng.");
    return;
  }
  if (room.status === "cancelled") {
    sendError(ws, "ROOM_CLOSED", "Phòng này đã huỷ.");
    return;
  }
  if (ws.roomCode === room.code) {
    sendError(ws, "ALREADY_IN_ROOM", "Bạn đã ở trong phòng này.");
    return;
  }

  // Đã là thành viên của phòng (đúng token phòng đã lưu): nối lại đúng vai cũ
  // thay vì báo phòng đã đủ người — người dùng lỡ đóng tab/thoát ra rồi vào lại bằng mã.
  const tokenMatches = (participant) =>
    Boolean(participant) && typeof msg.token === "string" && msg.token && participant.token === msg.token;
  let rejoinRole = null;
  if (tokenMatches(room.participants.buyer)) rejoinRole = "buyer";
  else if (tokenMatches(room.participants.seller)) rejoinRole = "seller";
  if (rejoinRole) {
    if (ws.roomCode && ws.roomCode !== room.code) leaveRoomSlot(ws);
    replaceSameRoleSocket(room, rejoinRole, ws);
    attach(ws, room, rejoinRole);
    sendJoined(ws, room, rejoinRole, room.participants[rejoinRole].token);
    broadcast(room, ws);
    return;
  }

  const role = !room.participants.buyer ? "buyer" : !room.participants.seller ? "seller" : null;
  if (!role) {
    sendError(ws, "ROOM_FULL", "Phòng này đã đủ hai người. Mã phòng chỉ dùng cho một người mua và một người bán.");
    return;
  }

  leaveRoomSlot(ws);

  const token = newToken();
  room.participants[role] = { token, online: true, joinedAt: nowIso() };
  attach(ws, room, role);
  addEvent(room, role, role === "buyer" ? "Người mua đã vào phòng" : "Người bán đã vào phòng");

  if (room.participants.buyer && room.participants.seller && room.status === "waiting_peer") {
    room.status = "awaiting_payment";
    addEvent(room, null, "Đã đủ hai bên — chờ người mua thanh toán");
  }

  sendJoined(ws, room, role, token);
  broadcast(room, ws);
}

function handleResume(ws, msg) {
  const code = normalizeCode(msg.code);
  const role = msg.role;
  const token = typeof msg.token === "string" ? msg.token : "";
  const room = rooms.get(code);

  if (!room) {
    sendError(ws, "ROOM_NOT_FOUND", "Không tìm thấy phòng với mã này.");
    return;
  }
  if (room.status === "cancelled") {
    sendError(ws, "ROOM_CLOSED", "Phòng này đã huỷ.");
    return;
  }
  if (role !== "buyer" && role !== "seller") {
    sendError(ws, "INVALID_ROLE", "Vai trò không hợp lệ.");
    return;
  }

  const participant = room.participants[role];
  if (!participant || participant.token !== token) {
    sendError(ws, "UNAUTHORIZED", "Phiên kết nối không hợp lệ. Hãy vào phòng lại bằng mã phòng.");
    return;
  }

  if (ws.roomCode && ws.roomCode !== room.code) leaveRoomSlot(ws);
  replaceSameRoleSocket(room, role, ws);
  attach(ws, room, role);
  sendJoined(ws, room, role, token);
  broadcast(room, ws);
}

function handleAction(ws, msg) {
  const room = ws.roomCode ? rooms.get(ws.roomCode) : null;
  const role = ws.role;
  if (!room || !role) {
    sendError(ws, "NOT_IN_ROOM", "Bạn chưa ở trong phòng nào.");
    return;
  }

  const action = String(msg.action || "");
  const invalid = (message) => sendError(ws, "INVALID_ACTION", message);

  if (action === "pay") {
    if (role !== "buyer" || room.status !== "awaiting_payment") {
      invalid("Chỉ người mua mới xác nhận thanh toán được, khi phòng đang chờ thanh toán.");
      return;
    }
    room.status = "held";
    addEvent(room, role, "Người mua đã thanh toán — GDTG đang giữ tiền");
  } else if (action === "deliver") {
    if (role !== "seller" || room.status !== "held") {
      invalid("Chỉ người bán mới xác nhận bàn giao được, khi GDTG đang giữ tiền.");
      return;
    }
    room.status = "delivered";
    addEvent(room, role, "Người bán đã bàn giao — chờ người mua xác nhận");
  } else if (action === "confirm") {
    if (role !== "buyer" || room.status !== "delivered") {
      invalid("Chỉ người mua mới xác nhận hoàn tất được, sau khi người bán bàn giao.");
      return;
    }
    room.status = "completed";
    addEvent(room, role, "Người mua xác nhận hoàn tất — đã tất toán cho người bán");
  } else if (action === "dispute") {
    if (room.status !== "held" && room.status !== "delivered") {
      invalid("Chỉ mở tranh chấp được khi tiền đang được giữ hoặc đã bàn giao.");
      return;
    }
    room.status = "disputed";
    addEvent(room, role, role === "buyer" ? "Người mua mở tranh chấp" : "Người bán mở tranh chấp");
  } else if (action === "cancel") {
    if (room.status !== "waiting_peer" && room.status !== "awaiting_payment") {
      invalid("Chỉ huỷ phòng được trước khi người mua thanh toán.");
      return;
    }
    room.status = "cancelled";
    addEvent(room, role, "Phòng đã bị huỷ");
  } else {
    invalid("Thao tác không hợp lệ.");
    return;
  }

  broadcast(room);
}

function leaveRoomSlot(ws) {
  const room = ws.roomCode ? rooms.get(ws.roomCode) : null;
  const role = ws.role;
  if (!room || !role) {
    detach(ws);
    return;
  }

  if (room.status === "waiting_peer" || room.status === "awaiting_payment") {
    detach(ws, { silent: true });
    room.participants[role] = null;
    if (!room.participants.buyer && !room.participants.seller) {
      rooms.delete(room.code);
      return;
    }
    room.status = "waiting_peer";
    addEvent(room, role, role === "buyer" ? "Người mua đã rời phòng — chờ đối tác" : "Người bán đã rời phòng — chờ đối tác");
    broadcast(room);
    return;
  }

  detach(ws);
}

function handleLeave(ws) {
  leaveRoomSlot(ws);
  send(ws, { type: "left" });
}

function handleChat(ws, msg) {
  const room = ws.roomCode ? rooms.get(ws.roomCode) : null;
  const role = ws.role;
  if (!room || !role) {
    sendError(ws, "NOT_IN_ROOM", "Bạn chưa ở trong phòng nào.");
    return;
  }
  if (room.status === "cancelled") {
    sendError(ws, "ROOM_CLOSED", "Phòng đã huỷ nên không thể gửi tin nhắn.");
    return;
  }

  const text = typeof msg.text === "string" ? msg.text.trim().slice(0, 300) : "";
  if (!text) {
    sendError(ws, "EMPTY_MESSAGE", "Vui lòng nhập nội dung tin nhắn.");
    return;
  }

  const entry = {
    id: crypto.randomBytes(6).toString("hex"),
    at: nowIso(),
    role,
    text
  };
  room.messages.push(entry);
  if (room.messages.length > 100) room.messages.splice(0, room.messages.length - 100);
  room.updatedAt = nowIso();
  broadcastPayload(room, { type: "chat", code: room.code, message: entry });
}

function handleMessage(ws, raw) {
  let msg;
  try {
    msg = JSON.parse(String(raw));
  } catch {
    sendError(ws, "BAD_JSON", "Dữ liệu gửi lên không hợp lệ.");
    return;
  }

  if (!msg || typeof msg !== "object") {
    sendError(ws, "BAD_MESSAGE", "Dữ liệu gửi lên không hợp lệ.");
    return;
  }

  try {
    if (msg.type === "create") handleCreate(ws, msg);
    else if (msg.type === "join") handleJoin(ws, msg);
    else if (msg.type === "resume") handleResume(ws, msg);
    else if (msg.type === "action") handleAction(ws, msg);
    else if (msg.type === "chat") handleChat(ws, msg);
    else if (msg.type === "leave") handleLeave(ws);
    else if (msg.type === "ping") send(ws, { type: "pong", at: Date.now() });
    else sendError(ws, "UNKNOWN_TYPE", "Loại dữ liệu không được hỗ trợ.");
  } catch (err) {
    sendError(ws, err.code || "SERVER_ERROR", "Máy chủ gặp lỗi khi xử lý yêu cầu.");
  }
}

function sendPlain(res, status, text) {
  res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" });
  res.end(text);
}

function serveStatic(req, res) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    sendPlain(res, 405, "Method Not Allowed");
    return;
  }

  let pathname = "/";
  try {
    pathname = decodeURIComponent(new URL(req.url || "/", "http://localhost").pathname);
  } catch {
    sendPlain(res, 400, "Bad Request");
    return;
  }

  if (pathname === "/healthz") {
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-cache" });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
    return;
  }
  if (pathname.includes("\0")) {
    sendPlain(res, 400, "Bad Request");
    return;
  }

  if (pathname === "/") pathname = "/index.html";
  const filePath = path.normalize(path.join(ROOT, pathname));
  const relative = path.relative(ROOT, filePath);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    sendPlain(res, 404, "Not Found");
    return;
  }
  if (relative === "node_modules" || relative.startsWith(`node_modules${path.sep}`) || relative === ".git" || relative.startsWith(`.git${path.sep}`)) {
    sendPlain(res, 404, "Not Found");
    return;
  }

  const serveFile = () => {
    try {
      fs.stat(filePath, (statErr, stat) => {
        const target = !statErr && stat.isDirectory() ? path.join(filePath, "index.html") : filePath;
        fs.readFile(target, (readErr, data) => {
          if (readErr) {
            sendPlain(res, 404, "Not Found");
            return;
          }
          let body = data;
          if (target === path.join(ROOT, "index.html")) {
            body = Buffer.from(
              data.toString("utf8").replace(
                '<meta name="gdtg-ws-url" content="">',
                '<meta name="gdtg-ws-url" content="same-origin">'
              ),
              "utf8"
            );
          }
          res.writeHead(200, {
            "Content-Type": MIME[path.extname(target).toLowerCase()] || "application/octet-stream",
            "Cache-Control": "no-cache"
          });
          res.end(req.method === "HEAD" ? undefined : body);
        });
      });
    } catch {
      sendPlain(res, 400, "Bad Request");
    }
  };
  serveFile();
}

const server = http.createServer(serveStatic);
const wss = new WebSocketServer({ server, path: "/ws", maxPayload: 16 * 1024 });

wss.on("connection", (ws) => {
  ws.isAlive = true;
  ws.on("pong", () => {
    ws.isAlive = true;
  });
  ws.on("message", (raw) => handleMessage(ws, raw));
  ws.on("close", () => detach(ws));
  ws.on("error", () => {});
});

const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    ws.ping();
  }
}, 30000);
if (typeof heartbeat.unref === "function") heartbeat.unref();
wss.on("close", () => clearInterval(heartbeat));

const cleanup = setInterval(() => {
  const cutoff = Date.now() - ROOM_TTL_MS;
  for (const [code, room] of rooms) {
    if (room.sockets.size === 0 && new Date(room.createdAt).getTime() < cutoff) rooms.delete(code);
  }
}, 60 * 60 * 1000);
if (typeof cleanup.unref === "function") cleanup.unref();

function lanAddresses() {
  const addresses = [];
  for (const ifaces of Object.values(os.networkInterfaces())) {
    for (const info of ifaces || []) {
      if (info.family === "IPv4" && !info.internal) addresses.push(info.address);
    }
  }
  return addresses;
}

server.listen(PORT, HOST, () => {
  console.log(`GDTG server: http://localhost:${PORT}`);
  for (const address of lanAddresses()) {
    console.log(`GDTG server (cùng WiFi): http://${address}:${PORT}`);
  }
  console.log(`WebSocket: ws://localhost:${PORT}/ws`);
});

function shutdown() {
  for (const ws of wss.clients) {
    try {
      ws.terminate();
    } catch {
      /* ignore */
    }
  }
  wss.close();
  server.close(() => process.exit(0));
  if (typeof server.closeAllConnections === "function") server.closeAllConnections();
  setTimeout(() => process.exit(0), 2000).unref();
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
