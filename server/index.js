/**
 * GDTG — máy chủ tĩnh + WebSocket cho phòng giao dịch.
 *
 * Giữ dữ liệu phòng trong bộ nhớ (không lưu xuống ổ đĩa) nên:
 *  - Khởi động lại máy chủ = phòng mất hết.
 *  - Tất cả kết nối qua một máy chủ đơn; khi chạy nhiều máy chủ cần thêm
 *    trạng thái dùng chung (Redis...).
 *
 * Cách chạy:
 *   npm install
 *   npm start            # lắng nghe 0.0.0.0:8000 hoặc $PORT
 */
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { WebSocketServer } = require("ws");

const ROOT = path.resolve(__dirname, "..");
const PORT = Number(process.env.PORT || 8000);
const HOST = "0.0.0.0";

/* ---------- Biểu phí (đồng bộ với frontend) ---------- */

function calcFee(amount) {
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  if (amount < 20000) return 0;
  if (amount <= 100000) return 3000;
  if (amount <= 500000) return 5000;
  if (amount <= 1000000) return 10000;
  return Math.round(amount * 0.01);
}

const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

function genCode(rooms) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const bytes = crypto.randomBytes(8);
    let code = "";
    for (let i = 0; i < 8; i += 1) {
      code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
    }
    if (!rooms.has(code)) return code;
  }
  throw new Error("Không thể sinh mã phòng duy nhất");
}

/* ---------- Trạng thái phòng trong bộ nhớ ---------- */

const connections = new Map(); // connId -> ws (declared here vì isOnline dùng)
const rooms = new Map(); // code -> room
const MAX_ROOMS = 2000;
const MAX_DESC_LEN = 200;
const MAX_NAME_LEN = 60;
const MAX_MESSAGES = 200; // số sự kiện giữ lại trong phòng
const MAX_AMOUNT = 10000000000; // 10 tỷ đồng, giới hạn nhập liệu hợp lý

const STATUSES = ["awaiting_payment", "paid", "shipped", "completed", "cancelled"];
const TERMINAL_STATUSES = ["completed", "cancelled"];

const STATUS_LABELS = {
  awaiting_payment: "Chờ thanh toán",
  paid: "Đã thanh toán",
  shipped: "Đã bàn giao",
  completed: "Hoàn tất",
  cancelled: "Đã huỷ",
};

const ROLE_LABELS = { buyer: "Người mua", seller: "Người bán" };

function nowIso() {
  return new Date().toISOString();
}

function isOnline(connId) {
  if (connId == null) return false;
  const conn = connections.get(connId);
  return !!conn && conn.readyState === conn.OPEN;
}

let nextIdCounter = 0;

function pushEvent(room, type, name, role) {
  room.events.push({
    at: nowIso(),
    type,
    name: name || "",
    role: role || null,
    text: describeEvent(type, name, role),
  });
  if (room.events.length > MAX_MESSAGES) {
    room.events.splice(0, room.events.length - MAX_MESSAGES);
  }
  room.updatedAt = nowIso();
}

function describeEvent(type, name, role) {
  const who = name && role ? `${name} (${ROLE_LABELS[role]})` : name ? name : role ? ROLE_LABELS[role] : "Đối tác";
  switch (type) {
    case "created":
      return `${who} đã tạo phòng`;
    case "joined":
      return `${who} đã tham gia phòng`;
    case "paid":
      return `${who} đã thanh toán`;
    case "shipped":
      return `${who} đã bàn giao`;
    case "confirmed":
      return `${who} đã xác nhận — tiền được chuyển cho người bán`;
    case "cancelled":
      return `${who} đã huỷ phòng`;
    default:
      return type;
  }
}

function serializeRoom(room, viewerId) {
  const viewerRole =
    room.buyerConnId === viewerId ? "buyer" : room.sellerConnId === viewerId ? "seller" : null;
  return {
    code: room.code,
    amount: room.amount,
    fee: room.fee,
    total: room.amount + room.fee,
    desc: room.desc,
    status: room.status,
    statusLabel: STATUS_LABELS[room.status] || room.status,
    creatorRole: room.creatorRole,
    buyer: {
      name: room.buyerName,
      online: isOnline(room.buyerConnId),
      you: room.buyerConnId === viewerId,
    },
    seller: {
      name: room.sellerName,
      online: isOnline(room.sellerConnId),
      you: room.sellerConnId === viewerId,
    },
    you: viewerRole,
    events: room.events.slice(),
    createdAt: room.createdAt,
    updatedAt: room.updatedAt,
  };
}

function sendJson(ws, obj) {
  if (ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(obj));
  }
}

function broadcast(room, viewerSwap) {
  for (const memberId of room.members) {
    const conn = connections.get(memberId);
    if (!conn) continue;
    sendJson(conn, {
      type: "room_update",
      room: serializeRoom(room, memberId),
    });
  }
}

/* ---------- Ứng xử các tin nhắn ---------- */

function sendError(ws, message) {
  sendJson(ws, { type: "error", message });
}

function validateName(raw) {
  if (raw == null) return "";
  return String(raw).trim().slice(0, MAX_NAME_LEN);
}

function validateDesc(raw) {
  if (raw == null) return "";
  return String(raw).trim().slice(0, MAX_DESC_LEN);
}

function handleCreate(ws, msg) {
  if (ws.roomCode) {
    sendError(ws, "Bạn đang tham gia một phòng rồi. Hãy rời phòng trước khi tạo phòng mới.");
    return;
  }
  const role = msg.role;
  if (role !== "buyer" && role !== "seller") {
    sendError(ws, "Vai trò không hợp lệ.");
    return;
  }
  const amount = Number(msg.amount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > MAX_AMOUNT) {
    sendError(ws, "Giá trị giao dịch phải là số dương và không vượt quá 10 tỷ đồng.");
    return;
  }
  if (rooms.size >= MAX_ROOMS) {
    sendError(ws, "Hệ thống đang rất bận. Vui lòng thử lại sau.");
    return;
  }

  const code = genCode(rooms);
  const now = nowIso();
  const room = {
    code,
    amount: Math.round(amount),
    fee: 0,
    total: 0,
    desc: validateDesc(msg.desc),
    creatorRole: role,
    status: "awaiting_payment",
    buyerName: role === "buyer" ? validateName(msg.name) : "",
    sellerName: role === "seller" ? validateName(msg.name) : "",
    creatorConnId: ws.connId,
    buyerConnId: role === "buyer" ? ws.connId : null,
    sellerConnId: role === "seller" ? ws.connId : null,
    members: new Set([ws.connId]),
    events: [],
    createdAt: now,
    updatedAt: now,
  };
  room.fee = calcFee(room.amount);
  room.total = room.amount + room.fee;

  pushEvent(room, "created", room.buyerName || room.sellerName, role);
  rooms.set(code, room);

  ws.roomCode = code;
  ws.roomRole = role;

  broadcast(room);
  sendJson(ws, { type: "room_created", room: serializeRoom(room, ws.connId) });
}

function handleJoin(ws, msg) {
  if (ws.roomCode) {
    sendError(ws, "Bạn đang tham gia một phòng rồi. Hãy rời phòng trước khi vào phòng khác.");
    return;
  }
  const code = String(msg.code || "").toUpperCase().trim();
  if (!/^[A-Z0-9]{8}$/.test(code)) {
    sendError(ws, "Mã phòng cần đủ 8 ký tự chữ và số.");
    return;
  }
  const room = rooms.get(code);
  if (!room) {
    sendError(ws, "Không tìm thấy phòng với mã này.");
    return;
  }
  if (TERMINAL_STATUSES.includes(room.status)) {
    sendError(ws, "Phòng đã kết thúc. Không thể vào phòng này.");
    return;
  }

  const requestedRole = msg.role === "buyer" || msg.role === "seller" ? msg.role : null;

  // Nếu client cho biết vai trò muốn đặt, chấp nhận khi slot còn trống.
  // Ngược lại, tự suy ra slot còn trống (người tham gia không chọn vai trò).
  let role;
  if (requestedRole) {
    const slotConn = requestedRole === "buyer" ? room.buyerConnId : room.sellerConnId;
    if (isOnline(slotConn)) {
      sendError(ws, requestedRole === "buyer" ? "Người mua đã tham gia phòng này rồi." : "Người bán đã tham gia phòng này rồi.");
      return;
    }
    role = requestedRole;
  } else {
    const buyerFree = !isOnline(room.buyerConnId);
    const sellerFree = !isOnline(room.sellerConnId);
    if (buyerFree && !sellerFree) role = "buyer";
    else if (sellerFree && !buyerFree) role = "seller";
    else if (buyerFree && sellerFree) {
      // Phòng chưa có ai (hiếm khi xảy ra), ưu tiên người bán vì đây là người sẽ bàn giao
      role = room.creatorRole === "buyer" ? "seller" : "buyer";
    } else {
      sendError(ws, "Phòng đã đầy hai bên.");
      return;
    }
  }

  const name = validateName(msg.name);
  if (role === "buyer") {
    room.buyerConnId = ws.connId;
    if (name) room.buyerName = name;
  } else {
    room.sellerConnId = ws.connId;
    if (name) room.sellerName = name;
  }
  room.members.add(ws.connId);
  ws.roomCode = code;
  ws.roomRole = role;

  pushEvent(room, "joined", name || room[role === "buyer" ? "buyerName" : "sellerName"], role);

  broadcast(room);
  sendJson(ws, { type: "room_joined", room: serializeRoom(room, ws.connId) });
}

function handleAction(ws, msg) {
  const code = ws.roomCode;
  if (!code) {
    sendError(ws, "Bạn chưa tham gia phòng nào.");
    return;
  }
  const room = rooms.get(code);
  if (!room) {
    sendError(ws, "Phòng không còn trên máy chủ.");
    return;
  }
  const action = String(msg.action || "");
  const role = ws.roomRole;
  const status = room.status;

  const fail = (message) => sendError(ws, message);

  if (action === "pay") {
    if (role !== "buyer") return fail("Chỉ người mua mới thanh toán.");
    if (status !== "awaiting_payment") return fail("Phòng đã thanh toán hoặc đã kết thúc.");
    room.status = "paid";
    pushEvent(room, "paid", room.buyerName, "buyer");
  } else if (action === "ship") {
    if (role !== "seller") return fail("Chỉ người bán mới bàn giao.");
    if (status !== "paid") return fail("Phòng chưa nhận thanh toán.");
    room.status = "shipped";
    pushEvent(room, "shipped", room.sellerName, "seller");
  } else if (action === "confirm") {
    if (role !== "buyer") return fail("Chỉ người mua mới xác nhận.");
    if (status !== "shipped") return fail("Phòng chưa bàn giao.");
    room.status = "completed";
    pushEvent(room, "confirmed", room.buyerName, "buyer");
  } else if (action === "cancel") {
    if (role !== "buyer" && role !== "seller") return fail("Bạn không có quyền huỷ phòng.");
    if (status !== "awaiting_payment" && status !== "paid") return fail("Phòng không thể huỷ ở trạng thái này.");
    room.status = "cancelled";
    pushEvent(room, "cancelled", role === "buyer" ? room.buyerName : room.sellerName, role);
  } else {
    fail("Hành động không hỗ trợ.");
    return;
  }

  sendJson(ws, { type: "action_result", action, ok: true, status: room.status });

  broadcast(room);
}

function handleLeave(ws) {
  const code = ws.roomCode;
  if (!code) return;
  const room = rooms.get(code);
  ws.roomCode = null;
  ws.roomRole = null;
  if (room) {
    if (ws.connId === room.buyerConnId) room.buyerConnId = null;
    if (ws.connId === room.sellerConnId) room.sellerConnId = null;
    room.members.delete(ws.connId);
    broadcast(room);
  }
  sendJson(ws, { type: "room_left", code });
}

/* ---------- HTTP tĩnh ---------- */

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".woff2": "font/woff2",
};

const ALLOWED_ROOT_FILES = new Set(["/index.html", "/favicon.svg"]);
const ALLOWED_EXTENSIONS = new Set([
  ".html",
  ".js",
  ".css",
  ".svg",
  ".png",
  ".jpg",
  ".jpeg",
  ".ico",
  ".txt",
  ".json",
  ".woff2",
]);

function serveStatic(req, res) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Method Not Allowed");
    return;
  }

  let urlPath;
  try {
    urlPath = new URL(req.url, "http://localhost").pathname;
  } catch {
    res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Bad Request");
    return;
  }

  if (urlPath === "/") urlPath = "/index.html";

  const filePath = path.resolve(ROOT, "." + urlPath);
  const rel = path.relative(ROOT, filePath);

  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Forbidden");
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  const parts = rel.split(path.sep);
  const mime = MIME[ext];
  const isAssetsFile = rel === "assets" || (rel.startsWith("assets" + path.sep) && mime);
  const isAllowedRootFile = ALLOWED_ROOT_FILES.has("/" + rel);

  if (!mime || (!isAssetsFile && !isAllowedRootFile)) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not Found");
    return;
  }

  fs.stat(filePath, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not Found");
      return;
    }
    res.writeHead(200, {
      "Content-Type": mime,
      "Cache-Control": path.basename(filePath) === "index.html" ? "no-cache" : "public, max-age=3600",
      "Content-Length": st.size,
      "X-Content-Type-Options": "nosniff",
    });
    if (req.method === "HEAD") {
      res.end();
      return;
    }
    fs.createReadStream(filePath).pipe(res);
  });
}

/* ---------- Máy chủ ---------- */

const server = http.createServer((req, res) => {
  if (req.url === "/health" || req.url === "/health/") {
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size, connections: connections.size }));
    return;
  }
  serveStatic(req, res);
});

const wss = new WebSocketServer({ server, path: "/ws", maxPayload: 16 * 1024 });

wss.on("connection", (ws, req) => {
  const connId = ++nextIdCounter;
  ws.connId = connId;
  ws.roomCode = null;
  ws.roomRole = null;
  ws.alive = true;
  connections.set(connId, ws);

  sendJson(ws, { type: "welcome", viewerId: connId });

  ws.on("pong", () => {
    ws.alive = true;
  });

  ws.on("message", (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      sendError(ws, "Tin nhắn không hợp lệ.");
      return;
    }
    if (!msg || typeof msg !== "object") {
      sendError(ws, "Tin nhắn không hợp lệ.");
      return;
    }

    switch (msg.type) {
      case "ping":
        sendJson(ws, { type: "pong" });
        break;
      case "create":
        handleCreate(ws, msg);
        break;
      case "join":
        handleJoin(ws, msg);
        break;
      case "action":
        handleAction(ws, msg);
        break;
      case "leave":
        handleLeave(ws);
        break;
      default:
        sendError(ws, "Loại tin nhắn không hỗ trợ.");
    }
  });

  ws.on("close", () => {
    connections.delete(connId);
    if (ws.roomCode) {
      const room = rooms.get(ws.roomCode);
      ws.roomCode = null;
      ws.roomRole = null;
      if (room) {
        if (room.buyerConnId === connId) room.buyerConnId = null;
        if (room.sellerConnId === connId) room.sellerConnId = null;
        room.members.delete(connId);
        broadcast(room);
      }
    }
  });

  ws.on("error", () => {
    /* lỗi socket được xử lý ở close */
  });
});

// Ping định kỳ để giữ kết nối còn sống / phát hiện kết nối chết
const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.alive === false) {
      ws.terminate();
      continue;
    }
    ws.alive = false;
    ws.ping();
  }
}, 30000);

wss.on("close", () => clearInterval(heartbeat));

server.listen(PORT, HOST, () => {
  console.log(`GDTG server listening on http://${HOST}:${PORT}`);
  console.log("WebSocket endpoint: ws://${HOST}:${PORT}/ws");
});

process.on("SIGINT", () => {
  console.log("\nĐang tắt server...");
  clearInterval(heartbeat);
  for (const ws of wss.clients) ws.terminate();
  server.close(() => process.exit(0));
});

process.on("SIGTERM", () => {
  clearInterval(heartbeat);
  for (const ws of wss.clients) ws.terminate();
  server.close(() => process.exit(0));
});
