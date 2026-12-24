/**
 * GDTG realtime client — WebSocket wrapper.
 *
 * Window global: window.GDTGRealtime
 *
 * Events:
 *   onState(cb)   — "connecting" | "online" | "offline"
 *   onRoom(cb)    — room object returned by the server (broadcasts)
 *   onError(cb)   — error not tied to a pending command (e.g. lost room)
 *
 * API:
 *   isOnline(), createRoom(), joinRoom(), sendAction(), leaveRoom(), retry()
 */
(function () {
  "use strict";

  const MAX_RECONNECT_DELAY_MS = 15000;
  const CMD_TIMEOUT_MS = 8000;
  const KEEPALIVE_MS = 20000;

  let socket = null;
  let state = "offline";
  let reconnectTimer = null;
  let watchdogTimer = null;
  let keepaliveTimer = null;
  let unloadPending = false;
  let reconnectAttempts = 0;
  let current = null; // { code, name, role } — room being tracked
  let pendingCommand = null; // { resolve, reject, match(msg) } — one at a time

  const stateListeners = new Set();
  const roomListeners = new Set();
  const errorListeners = new Set();

  function setState(next) {
    if (state === next) return;
    state = next;
    stateListeners.forEach((cb) => { try { cb(next); } catch { /* bỏ qua lỗi listener */ } });
  }

  function emitRoom(room) {
    roomListeners.forEach((cb) => { try { cb(room); } catch { /* bỏ qua lỗi listener */ } });
  }

  function emitError(message) {
    errorListeners.forEach((cb) => { try { cb(message); } catch { /* bỏ qua lỗi listener */ } });
  }

  function clearWatchdog() {
    if (watchdogTimer) clearTimeout(watchdogTimer);
    watchdogTimer = null;
  }

  function armWatchdog() {
    clearWatchdog();
    watchdogTimer = setTimeout(() => {
      // không nhận tin nhắn nào trong 3x khoảng ping — coi như đã mất kết nối
      try { if (socket) socket.close(); } catch { /* bỏ qua */ }
    }, KEEPALIVE_MS * 3);
  }

  function closeSocket() {
    clearWatchdog();
    clearInterval(keepaliveTimer);
    keepaliveTimer = null;
    if (socket) {
      const s = socket;
      socket = null;
      s.onopen = s.onmessage = s.onclose = s.onerror = null;
      try { s.close(); } catch { /* bỏ qua */ }
    }
  }

  function connect() {
    if (unloadPending) return;
    if (socket) return;
    clearTimeout(reconnectTimer);

    let url;
    try {
      url = (location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/ws";
      socket = new WebSocket(url);
    } catch {
      setState("offline");
      scheduleReconnect();
      return;
    }

    setState("connecting");

    socket.onopen = () => {
      reconnectAttempts = 0;
      setState("online");
      armWatchdog();
      clearInterval(keepaliveTimer);
      keepaliveTimer = setInterval(() => safeSend({ type: "ping" }), KEEPALIVE_MS);
      // Nếu đang theo dõi phòng, nối lại phòng (sau khi reconnect)
      if (current) {
        safeSend({ type: "join", code: current.code, role: current.role, name: current.name });
      }
    };

    socket.onmessage = (event) => {
      armWatchdog();
      let msg;
      try { msg = JSON.parse(event.data); } catch { return; }

      if (msg && (msg.type === "room_created" || msg.type === "room_joined" || msg.type === "room_update")) {
        const room = msg.room;
        if (msg.type === "room_created" || msg.type === "room_joined") {
          current = {
            code: room.code,
            name: current?.name ?? "",
            role: room.you || current?.role || null,
          };
        }
        if (pendingCommand && pendingCommand.match(msg)) {
          const cmd = pendingCommand;
          pendingCommand = null;
          cmd.resolve(msg);
        }
        emitRoom(room);
        return;
      }

      if (msg && msg.type === "action_result") {
        if (pendingCommand && pendingCommand.action === msg.action) {
          const cmd = pendingCommand;
          pendingCommand = null;
          cmd.resolve(msg);
        }
        return;
      }

      if (msg && msg.type === "pong") return;

      if (msg && msg.type === "error") {
        if (pendingCommand) {
          const cmd = pendingCommand;
          pendingCommand = null;
          cmd.reject(new Error(msg.message || "Có lỗi xảy ra."));
        } else {
          emitError(msg.message || "Có lỗi xảy ra.");
        }
      }
    };

    socket.onclose = () => {
      socket = null;
      clearWatchdog();
      clearInterval(keepaliveTimer);
      keepaliveTimer = null;
      setState("offline");
      if (pendingCommand) {
        const cmd = pendingCommand;
        pendingCommand = null;
        cmd.reject(new Error("Kết nối đến máy chủ đã mất."));
      }
      if (!unloadPending) scheduleReconnect();
    };

    socket.onerror = () => {
      // onclose sẽ được gọi tiếp theo và xử lý tái nối
    };
  }

  function scheduleReconnect() {
    if (unloadPending) return;
    if (reconnectAttempts >= 6) return; // dừng sau 6 lần — nhấn pill để thử lại
    reconnectAttempts += 1;
    const delay = Math.min(1000 * reconnectAttempts, MAX_RECONNECT_DELAY_MS);
    clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(connect, delay);
  }

  function safeSend(obj) {
    try {
      if (socket && socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify(obj));
        return true;
      }
    } catch { /* bỏ qua */ }
    return false;
  }

  function waitCommand(matcher, action, label, timeoutMs = CMD_TIMEOUT_MS) {
    return new Promise((resolve, reject) => {
      if (!socket || socket.readyState !== WebSocket.OPEN) {
        reject(new Error("Chưa kết nối đến máy chủ."));
        return;
      }
      if (pendingCommand) {
        reject(new Error("Đang xử lý yêu cầu trước đó."));
        return;
      }
      const cmd = {
        action: action || null,
        match: (msg) => !!(matcher && matcher(msg)),
        resolve,
        reject,
      };
      pendingCommand = cmd;
      setTimeout(() => {
        if (pendingCommand === cmd) {
          pendingCommand = null;
          reject(new Error(label + ": hết thời gian chờ phản hồi."));
        }
      }, timeoutMs);
    });
  }

  function createRoom({ role, amount, desc, name }) {
    const wait = waitCommand((m) => m.type === "room_created", null, "Tạo phòng");
    current = { code: "", name: name || "", role };
    safeSend({ type: "create", role, amount, desc, name: name || "" });
    return wait.then((msg) => msg.room);
  }

  function joinRoom({ code, name, role }) {
    const rejoin = !!current && current.code === code;
    const wait = waitCommand((m) => m.type === "room_joined", null, "Vào phòng");
    const payload = { type: "join", code, name: name ?? current?.name ?? "" };
    const requestedRole = role || (rejoin ? current?.role : null);
    if (requestedRole) payload.role = requestedRole;
    safeSend(payload);
    if (!rejoin || !current) current = { code, name: name || "", role: requestedRole || null };
    return wait.then((msg) => msg.room);
  }

  function sendAction(action) {
    const wait = waitCommand((m) => m.type === "action_result", action, "Chờ kết quả", 6000);
    safeSend({ type: "action", action });
    return wait.then((msg) => msg.action);
  }

  function leaveRoom() {
    const prev = current;
    current = null;
    safeSend({ type: "leave" });
    return prev || null;
  }

  function waitOnline(timeoutMs = 2500) {
    if (isOnline()) return Promise.resolve(true);
    return new Promise((resolve) => {
      let done = false;
      const finish = (ok) => {
        if (done) return;
        done = true;
        stateListeners.delete(onState);
        clearTimeout(timer);
        resolve(ok);
      };
      const onState = (s) => { if (s === "online") finish(true); };
      stateListeners.add(onState);
      const timer = setTimeout(() => finish(isOnline()), timeoutMs);
    });
  }

  function retry() {
    reconnectAttempts = 0;
    clearTimeout(reconnectTimer);
    if (!socket) connect();
  }

  function isOnline() {
    return state === "online" && !!socket && socket.readyState === WebSocket.OPEN;
  }

  function onPageHide() {
    unloadPending = true;
    clearTimeout(reconnectTimer);
    clearWatchdog();
    clearInterval(keepaliveTimer);
    closeSocket();
  }

  window.addEventListener("pagehide", onPageHide);
  window.addEventListener("beforeunload", onPageHide);

  connect();

  window.GDTGRealtime = {
    onState: (cb) => { stateListeners.add(cb); cb(state); return () => stateListeners.delete(cb); },
    onRoom: (cb) => { roomListeners.add(cb); return () => roomListeners.delete(cb); },
    onError: (cb) => { errorListeners.add(cb); return () => errorListeners.delete(cb); },
    isOnline,
    waitOnline,
    createRoom,
    joinRoom,
    sendAction,
    leaveRoom,
    retry,
    get selectedRoom() { return current; },
    get state() { return state; },
  };
})();
