(() => {
  "use strict";

  /* ============================================================
     GDTG — ứng dụng một trang (trang chủ, phòng giao dịch, quản trị)
     ============================================================ */

  const numberFormat = new Intl.NumberFormat("vi-VN");
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const esc = (value) => String(value == null ? "" : value).replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[ch]));

  const formatVnd = (value) => {
    const n = Number(value);
    return Number.isFinite(n) ? `${numberFormat.format(Math.round(n))}đ` : "—";
  };
  const digitsOnly = (value) => String(value || "").replace(/\D/g, "");
  const normalizeCode = (value) => String(value || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
  const otherRole = (role) => (role === "buyer" ? "seller" : "buyer");
  const ROLE_LABELS = { buyer: "Người mua", seller: "Người bán" };

  const feeForAmount = (amount) => {
    if (!Number.isSafeInteger(amount) || amount <= 0) return 0;
    if (amount < 20000) return 0;
    if (amount <= 100000) return 3000;
    if (amount <= 500000) return 5000;
    if (amount <= 1000000) return 10000;
    return Math.round(amount * 0.01);
  };
  const holdFeeForDays = (days) => {
    if (!Number.isInteger(days) || days < 7) return 0;
    return Math.ceil(days / 7) * 3000;
  };

  const formatDateTime = (iso) => {
    if (!iso) return "—";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "—";
    try {
      return d.toLocaleString("vi-VN", {
        timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", year: "numeric",
        hour: "2-digit", minute: "2-digit", hour12: false
      });
    } catch { return d.toLocaleString("vi-VN"); }
  };
  const formatShort = (iso) => {
    if (!iso) return "—";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "—";
    try {
      return d.toLocaleString("vi-VN", {
        timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit",
        hour: "2-digit", minute: "2-digit", hour12: false
      });
    } catch { return d.toLocaleString("vi-VN"); }
  };
  const formatTime = (iso) => {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    try {
      return d.toLocaleTimeString("vi-VN", {
        timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit",
        second: "2-digit", hour12: false
      });
    } catch { return d.toLocaleTimeString("vi-VN"); }
  };

  const STATUS_LABELS = {
    waiting_peer: "Chờ đối tác",
    awaiting_amount: "Chờ người bán nhập số tiền",
    amount_review: "Chờ người mua xác nhận số tiền",
    awaiting_payment: "Chờ thanh toán",
    payment_reported: "Đang đối soát thanh toán",
    held: "Đã giữ tiền — chờ bàn giao",
    delivered: "Đang kiểm tra",
    completed: "Hoàn tất",
    disputed: "Đang khiếu nại",
    cancel_requested: "Chờ đối tác phản hồi hủy",
    cancelled: "Đã hủy"
  };
  const statusLabel = (status) => STATUS_LABELS[status] || status || "Không rõ";
  const statusTone = (status) => {
    if (status === "completed") return "positive";
    if (status === "disputed" || status === "cancel_requested" || status === "cancelled") return "danger";
    if (status === "waiting_peer") return "neutral";
    if (["awaiting_amount", "amount_review", "awaiting_payment", "payment_reported"].includes(status)) return "warning";
    return "";
  };

  /* ---------- WebSocket / API ---------- */
  function resolveWsUrl() {
    let fromQuery = "";
    try { fromQuery = new URLSearchParams(window.location.search).get("ws") || ""; } catch { /* ignore */ }
    if (fromQuery.trim()) return fromQuery.trim();
    const meta = document.querySelector('meta[name="gdtg-ws-url"]');
    const configured = String(window.GDTG_WS_URL || (meta && meta.content) || "").trim();
    if (configured === "same-origin") {
      if (window.location.protocol === "file:") return "ws://127.0.0.1:3000/ws";
      const scheme = window.location.protocol === "https:" ? "wss:" : "ws:";
      return `${scheme}//${window.location.host}/ws`;
    }
    if (configured) return configured;
    const host = window.location.hostname || "";
    const isPrivateHost =
      window.location.protocol === "file:" || host === "localhost" || host === "127.0.0.1" ||
      host === "::1" || host === "[::1]" || host === "0.0.0.0" || host.endsWith(".local") ||
      /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host);
    if (!isPrivateHost) return "";
    if (window.location.protocol === "file:") return "ws://127.0.0.1:3000/ws";
    return `${window.location.protocol === "https:" ? "wss:" : "ws:"}//${window.location.host}/ws`;
  }
  const WS_URL = resolveWsUrl();
  const liveEnabled = Boolean(WS_URL && "WebSocket" in window);
  const API_BASE = (() => {
    if (!WS_URL) return "";
    try {
      const u = new URL(WS_URL, window.location.href);
      u.protocol = u.protocol === "wss:" ? "https:" : "http:";
      return u.origin;
    } catch { return ""; }
  })();

  async function apiFetch(path, options = {}) {
    const token = options.token !== undefined ? options.token : authToken;
    const headers = { "Content-Type": "application/json" };
    if (token) headers.Authorization = `Bearer ${token}`;
    let res;
    try {
      res = await fetch(`${API_BASE}${path}`, {
        method: options.method || "GET",
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined
      });
    } catch {
      throw new Error("Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.");
    }
    let data = null;
    try { data = await res.json(); } catch { data = null; }
    if (!res.ok) {
      const err = new Error((data && data.error) || `Yêu cầu thất bại (${res.status}).`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  /* ---------- Toast, dialog, copy ---------- */
  const toastRegion = $("#toast-region");
  function toast(message, type = "") {
    if (!toastRegion || !message) return;
    const el = document.createElement("div");
    el.className = `toast${type ? ` is-${type}` : ""}`;
    el.textContent = String(message);
    el.setAttribute("role", "status");
    toastRegion.appendChild(el);
    window.setTimeout(() => {
      el.classList.add("is-leaving");
      window.setTimeout(() => el.remove(), 220);
    }, 3600);
  }

  function openDialog(dialog) {
    if (!dialog) return;
    if (typeof dialog.showModal === "function") {
      if (!dialog.open) {
        try { dialog.showModal(); } catch { dialog.setAttribute("open", ""); }
      }
    } else {
      dialog.setAttribute("open", "");
    }
  }
  function closeDialog(dialog) {
    if (!dialog) return;
    if (typeof dialog.close === "function") {
      if (dialog.open) {
        try { dialog.close(); } catch { dialog.removeAttribute("open"); }
      }
    } else {
      dialog.removeAttribute("open");
    }
  }
  async function copyText(text, okMessage = "Đã sao chép.") {
    const value = String(text || "");
    if (!value) return false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(value);
      } else {
        const ta = document.createElement("textarea");
        ta.value = value;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        ta.remove();
      }
      toast(okMessage, "success");
      return true;
    } catch {
      toast("Không sao chép được. Hãy chọn và sao chép thủ công.", "error");
      return false;
    }
  }
  function inviteUrl(code) {
    return `${window.location.origin}/room/${encodeURIComponent(normalizeCode(code))}`;
  }

  /* ---------- Confirm / info dialogs ---------- */
  let confirmResolver = null;
  function askConfirm({ title = "Xác nhận", body = "", okText = "Xác nhận", cancelText = "Hủy", danger = false } = {}) {
    const dialog = $("#dialog-confirm");
    if (!dialog) return Promise.resolve(window.confirm(body || title));
    if (confirmResolver) { const old = confirmResolver; confirmResolver = null; old(false); }
    $("#confirm-title").textContent = title;
    $("#confirm-body").textContent = body;
    const ok = $("#confirm-ok");
    const cancel = $("#confirm-cancel");
    ok.textContent = okText;
    cancel.textContent = cancelText;
    ok.className = `btn ${danger ? "btn-danger" : "btn-primary"}`;
    openDialog(dialog);
    return new Promise((resolve) => {
      confirmResolver = resolve;
      window.setTimeout(() => { try { ok.focus(); } catch { /* ignore */ } }, 30);
    });
  }
  function resolveConfirm(value) {
    const dialog = $("#dialog-confirm");
    closeDialog(dialog);
    if (confirmResolver) { const r = confirmResolver; confirmResolver = null; r(value); }
  }
  function showInfo(title, body) {
    const dialog = $("#dialog-info");
    if (!dialog) return;
    $("#info-title").textContent = title || "Thông tin";
    $("#info-body").textContent = body || "";
    openDialog(dialog);
  }

  /* ---------- Ảnh: nén phía trình duyệt, tối đa ~160KB ---------- */
  const MAX_IMAGE_DATA_LENGTH = 210000; // data URL <= ~158KB nhị phân, dưới ngưỡng máy chủ 180KB
  function loadImageElement(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("Không đọc được ảnh. Hãy chọn ảnh PNG, JPEG hoặc WEBP khác."));
      img.src = src;
    });
  }
  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error("Không đọc được tệp ảnh."));
      reader.readAsDataURL(file);
    });
  }
  async function compressImageFile(file) {
    if (!file) throw new Error("Chưa chọn ảnh.");
    const okType = /^image\/(png|jpeg|webp)$/i.test(file.type || "");
    if (!okType) throw new Error("Chỉ nhận ảnh PNG, JPEG hoặc WEBP.");
    if (file.size > 20 * 1024 * 1024) throw new Error("Ảnh quá lớn (tối đa 20MB).");
    const source = await readFileAsDataUrl(file);
    const img = await loadImageElement(source);
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (!width || !height) throw new Error("Ảnh không hợp lệ.");
    let maxDim = 1600;
    for (let attempt = 0; attempt < 12; attempt += 1) {
      const scale = Math.min(1, maxDim / Math.max(width, height));
      const w = Math.max(1, Math.round(width * scale));
      const h = Math.max(1, Math.round(height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Trình duyệt không hỗ trợ xử lý ảnh.");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      for (const quality of [0.82, 0.72, 0.62, 0.52, 0.44, 0.36, 0.3]) {
        const out = canvas.toDataURL("image/jpeg", quality);
        if (out.length <= MAX_IMAGE_DATA_LENGTH) return out;
      }
      maxDim = Math.max(240, Math.round(maxDim * 0.75));
    }
    throw new Error("Không nén được ảnh xuống dưới 160KB. Hãy chọn ảnh nhỏ hơn.");
  }

  /* ---------- VietQR builder (EMVCo) ---------- */
  const PAY_BANKS = [
    { key: "cake", label: "Cake by VPBank", short: "Cake", bin: "546034", account: "0798592173", accountName: "GDTG" },
    { key: "vab", label: "VietABank", short: "VietABank", bin: "970427", account: "01510729", accountName: "GDTG" }
  ];
  function vietqrField(id, value) {
    const text = String(value);
    return `${id}${String(text.length).padStart(2, "0")}${text}`;
  }
  function crc16Ccitt(text) {
    let crc = 0xffff;
    for (let i = 0; i < text.length; i += 1) {
      crc ^= text.charCodeAt(i) << 8;
      for (let b = 0; b < 8; b += 1) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
    return crc.toString(16).toUpperCase().padStart(4, "0");
  }
  function buildVietQr(bank, amount, purpose) {
    const consumer = vietqrField("00", String(bank.bin).padStart(6, "0")) + vietqrField("01", bank.account);
    const merchant = vietqrField("00", "A000000727") + vietqrField("01", consumer) + vietqrField("02", "QRIBFTTA");
    let payload = vietqrField("00", "01") + vietqrField("01", amount > 0 ? "12" : "11") + vietqrField("38", merchant) + vietqrField("53", "704");
    if (amount > 0) payload += vietqrField("54", String(Math.round(amount)));
    payload += vietqrField("58", "VN");
    const cleanPurpose = String(purpose || "").toUpperCase().replace(/[^A-Z0-9 ]/g, " ").replace(/\s+/g, " ").trim().slice(0, 25);
    if (cleanPurpose) payload += vietqrField("62", vietqrField("08", cleanPurpose));
    payload += "6304";
    return payload + crc16Ccitt(payload);
  }
  function drawQrInto(el, payload) {
    if (!el) return false;
    if (el.dataset.payload === payload && el.firstChild) return true;
    if (typeof qrcode === "undefined") return false;
    try {
      const qr = qrcode(0, "M");
      qr.addData(payload, "Byte");
      qr.make();
      el.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 4, scalable: true });
      el.dataset.payload = payload;
      return true;
    } catch { return false; }
  }

  /* ============================================================
     Phiên đăng nhập, phòng đã lưu, WebSocket
     ============================================================ */
  const AUTH_TOKEN_KEY = "gdtg-auth-token";
  const AUTH_USER_KEY = "gdtg-auth-user";
  const ADMIN_TOKEN_KEY = "gdtg-admin-token";
  const ADMIN_EMAIL_KEY = "gdtg-admin-email";
  const ROOM_SESSIONS_KEY = "gdtg-room-sessions-v1";
  const ACTIVE_ROOM_KEY = "gdtg-active-room";

  let authToken = "";
  let authUser = null;
  let authMode = "login";
  let authConfig = null;
  let authConfigPromise = null;
  let authSyncing = false;
  let authWaiters = [];
  let pendingAfterAuth = null;
  let turnstileLoaded = false;
  let turnstilePromise = null;

  function loadAuthState() {
    try {
      authToken = window.localStorage.getItem(AUTH_TOKEN_KEY) || "";
      const raw = window.localStorage.getItem(AUTH_USER_KEY);
      authUser = raw ? JSON.parse(raw) : null;
      if (!authToken || !authUser || typeof authUser.email !== "string") {
        authToken = "";
        authUser = null;
      }
    } catch { authToken = ""; authUser = null; }
  }
  function saveAuthState(token, user) {
    authToken = token || "";
    authUser = user || null;
    try {
      if (authToken && authUser) {
        window.localStorage.setItem(AUTH_TOKEN_KEY, authToken);
        window.localStorage.setItem(AUTH_USER_KEY, JSON.stringify(authUser));
      } else {
        window.localStorage.removeItem(AUTH_TOKEN_KEY);
        window.localStorage.removeItem(AUTH_USER_KEY);
      }
    } catch { /* ignore */ }
  }
  function updateAuthUI() {
    $$(".js-auth-login").forEach((button) => { button.hidden = Boolean(authUser); });
    $$(".js-auth-chip").forEach((button) => {
      button.hidden = !authUser;
      if (authUser) {
        const name = authUser.name || authUser.email;
        const nameEl = $(".js-auth-name", button);
        if (nameEl) nameEl.textContent = name;
        button.title = authUser.email;
        const avatar = $(".avatar-dot", button);
        if (avatar) avatar.textContent = String(name || "?").trim().charAt(0).toUpperCase() || "?";
      }
    });
  }

  function loadRoomSessions() {
    try {
      const raw = window.localStorage.getItem(ROOM_SESSIONS_KEY);
      const data = raw ? JSON.parse(raw) : {};
      return data && typeof data === "object" ? data : {};
    } catch { return {}; }
  }
  function writeRoomSessions(sessions) {
    try { window.localStorage.setItem(ROOM_SESSIONS_KEY, JSON.stringify(sessions)); } catch { /* ignore */ }
  }
  function getRoomSession(code) {
    const c = normalizeCode(code);
    const s = loadRoomSessions()[c];
    return s && s.code === c && s.role && s.token ? s : null;
  }
  function saveRoomSession(session) {
    const code = normalizeCode(session.code);
    if (code.length !== 8 || !session.role || !session.token) return;
    const sessions = loadRoomSessions();
    const previous = sessions[code] || {};
    sessions[code] = {
      code,
      role: session.role,
      token: session.token,
      origin: session.origin || previous.origin || "join",
      updatedAt: new Date().toISOString()
    };
    writeRoomSessions(sessions);
  }
  function removeRoomSession(code) {
    const c = normalizeCode(code);
    const sessions = loadRoomSessions();
    if (sessions[c]) {
      delete sessions[c];
      writeRoomSessions(sessions);
    }
    if (getActiveRoomCode() === c) {
      try { window.localStorage.removeItem(ACTIVE_ROOM_KEY); } catch { /* ignore */ }
    }
  }
  function getActiveRoomCode() {
    try { return normalizeCode(window.localStorage.getItem(ACTIVE_ROOM_KEY) || ""); } catch { return ""; }
  }
  function setActiveRoomCode(code) {
    const c = normalizeCode(code || "");
    try {
      if (c) window.localStorage.setItem(ACTIVE_ROOM_KEY, c);
      else window.localStorage.removeItem(ACTIVE_ROOM_KEY);
    } catch { /* ignore */ }
  }
  function getActiveRoomSession() {
    const sessions = loadRoomSessions();
    const candidates = [];
    const active = getActiveRoomCode();
    if (active && sessions[active]) candidates.push(sessions[active]);
    for (const s of Object.values(sessions)) {
      if (!candidates.includes(s)) candidates.push(s);
    }
    candidates.sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")));
    return candidates[0] || null;
  }

  /* ---------- Turnstile (chỉ tải khi máy chủ cấu hình site key) ---------- */
  function loadTurnstileScript() {
    if (turnstileLoaded || window.turnstile) {
      turnstileLoaded = true;
      return Promise.resolve(true);
    }
    if (!turnstilePromise) {
      turnstilePromise = new Promise((resolve) => {
        const script = document.createElement("script");
        script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
        script.async = true;
        script.defer = true;
        script.onload = () => { turnstileLoaded = true; resolve(true); };
        script.onerror = () => { turnstilePromise = null; resolve(false); };
        document.head.appendChild(script);
      });
    }
    return turnstilePromise;
  }
  async function ensureCaptchaWidget(container, config) {
    if (!container) return null;
    const siteKey = config && config.captchaSiteKey;
    if (!siteKey) { container.hidden = true; return null; }
    container.hidden = false;
    if (container.dataset.sitekey !== siteKey) {
      container.dataset.sitekey = siteKey;
      container.innerHTML = "";
      delete container.dataset.widgetId;
    }
    if (container.dataset.widgetId) return Number(container.dataset.widgetId);
    const loaded = await loadTurnstileScript();
    if (!loaded || !window.turnstile) return null;
    try {
      const id = window.turnstile.render(container, { sitekey: siteKey });
      container.dataset.widgetId = String(id);
      return id;
    } catch { return null; }
  }
  function getCaptchaToken(container) {
    try {
      const id = container && container.dataset.widgetId;
      if (window.turnstile && id) return window.turnstile.getResponse(Number(id)) || "";
    } catch { /* ignore */ }
    return "";
  }
  function resetCaptcha(container) {
    try {
      const id = container && container.dataset.widgetId;
      if (window.turnstile && id) window.turnstile.reset(Number(id));
    } catch { /* ignore */ }
  }

  function loadAuthConfig(force = false) {
    if (!authConfigPromise || force) {
      authConfigPromise = apiFetch("/auth/config", { token: "" }).then((data) => {
        authConfig = data;
        return data;
      }).catch((error) => {
        authConfigPromise = null;
        throw error;
      });
    }
    return authConfigPromise;
  }

  function showAuthError(message) {
    const el = $("#auth-error");
    if (!el) return;
    el.textContent = message || "";
    el.hidden = !message;
  }
  function showAuthSuccess(message) {
    const el = $("#auth-success");
    if (!el) return;
    el.textContent = message || "";
    el.hidden = !message;
  }
  function showAdminError(message) {
    const el = $("#admin-error");
    if (!el) return;
    el.textContent = message || "";
    el.hidden = !message;
  }
  function showAdminSuccess(message) {
    const el = $("#admin-success");
    if (!el) return;
    el.textContent = message || "";
    el.hidden = !message;
  }

  function setAuthMode(mode) {
    authMode = ["login", "register", "forgot"].includes(mode) ? mode : "login";
    const isForgot = authMode === "forgot";
    const isRegister = authMode === "register";
    $$("[data-auth-mode]").forEach((button) => {
      button.setAttribute("aria-selected", String(button.dataset.authMode === authMode));
    });
    const tabs = $(".auth-tabs");
    if (tabs) tabs.hidden = isForgot;
    const title = $("#auth-title");
    if (title) title.textContent = isForgot ? "Khôi phục mật khẩu" : isRegister ? "Đăng ký tài khoản" : "Đăng nhập";
    const nameField = $("#auth-name-field");
    if (nameField) nameField.hidden = !isRegister;
    const passwordField = $("#auth-password-field");
    if (passwordField) passwordField.hidden = isForgot;
    const otpField = $("#auth-otp-field");
    if (otpField) otpField.hidden = !(isRegister || isForgot);
    const resetField = $("#auth-reset-field");
    if (resetField) resetField.hidden = !isForgot;
    const back = $("#auth-back-login");
    if (back) back.hidden = !isForgot;
    const submit = $("#auth-submit");
    if (submit) submit.textContent = isForgot ? "Xác minh & đặt lại mật khẩu" : isRegister ? "Đăng ký" : "Đăng nhập";
    const password = $("#auth-password");
    if (password) {
      password.autocomplete = isRegister ? "new-password" : "current-password";
      password.placeholder = "Tối thiểu 8 ký tự";
    }
    const otpNote = $("#auth-otp-note");
    if (otpNote) { otpNote.hidden = true; otpNote.textContent = ""; }
    showAuthError("");
    showAuthSuccess("");
  }

  async function openAuthDialog(mode = "login") {
    const dialog = $("#dialog-auth");
    if (!dialog) return;
    setAuthMode(mode);
    openDialog(dialog);
    try {
      const config = await loadAuthConfig();
      const providers = config && config.providers ? config.providers : {};
      const returnTo = encodeURIComponent(`${window.location.origin}${window.location.pathname}${window.location.search}`);
      const oauth = $("#auth-oauth");
      const google = $("#auth-google");
      const facebook = $("#auth-facebook");
      if (oauth) oauth.hidden = !(providers.google || providers.facebook);
      if (google) {
        google.hidden = !providers.google;
        if (providers.google) google.href = `${API_BASE}/auth/google?returnTo=${returnTo}`;
      }
      if (facebook) {
        facebook.hidden = !providers.facebook;
        if (providers.facebook) facebook.href = `${API_BASE}/auth/facebook?returnTo=${returnTo}`;
      }
      await ensureCaptchaWidget($("#auth-captcha"), config);
      const email = $("#auth-email");
      if (email && !email.value) email.focus();
    } catch (error) {
      showAuthError(error && error.message ? error.message : "Không tải được cấu hình đăng nhập.");
    }
  }

  async function sendOtpForAuth() {
    const emailInput = $("#auth-email");
    const email = (emailInput ? emailInput.value : "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      showAuthError("Nhập email hợp lệ trước khi gửi mã.");
      if (emailInput) emailInput.focus();
      return;
    }
    const purpose = authMode === "register" ? "register" : "reset";
    const button = $("#auth-send-otp");
    const note = $("#auth-otp-note");
    const previous = button ? button.textContent : "";
    if (button) { button.disabled = true; button.textContent = "Đang gửi…"; }
    showAuthError("");
    showAuthSuccess("");
    try {
      const config = await loadAuthConfig();
      if (purpose === "register" && config.otp && !config.otp.register) {
        throw new Error("Chưa cấu hình gửi email (SMTP). Vui lòng thử lại sau.");
      }
      const data = await apiFetch("/auth/otp/request", {
        method: "POST", token: "",
        body: { email, purpose, turnstileToken: getCaptchaToken($("#auth-captcha")) || undefined }
      });
      const message = data.message || "Đã gửi mã xác minh 6 số tới Gmail của bạn.";
      if (note) { note.textContent = message; note.hidden = false; }
      showAuthSuccess(message);
      const otp = $("#auth-otp");
      if (otp) otp.focus();
    } catch (error) {
      showAuthError(error && error.message ? error.message : "Không gửi được mã xác minh.");
    } finally {
      if (button) { button.disabled = false; button.textContent = previous || "Gửi mã"; }
      resetCaptcha($("#auth-captcha"));
    }
  }

  async function submitAuthForm(event) {
    event.preventDefault();
    showAuthError("");
    showAuthSuccess("");
    const email = ($("#auth-email").value || "").trim().toLowerCase();
    const password = $("#auth-password") ? $("#auth-password").value : "";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      showAuthError("Email không hợp lệ.");
      $("#auth-email").focus();
      return;
    }
    const submit = $("#auth-submit");
    const previousLabel = submit ? submit.textContent : "";
    const captchaToken = getCaptchaToken($("#auth-captcha")) || undefined;
    try {
      if (authMode === "login") {
        if (password.length < 8) throw new Error("Mật khẩu cần tối thiểu 8 ký tự.");
        if (submit) { submit.disabled = true; submit.textContent = "Đang đăng nhập…"; }
        const data = await apiFetch("/auth/login", { method: "POST", token: "", body: { email, password, turnstileToken: captchaToken } });
        saveAuthState(data.token, data.user);
        updateAuthUI();
        if (socketReady) sendAuthToSocket();
        closeDialog($("#dialog-auth"));
        toast("Đã đăng nhập.", "success");
        if (pendingAfterAuth) {
          const action = pendingAfterAuth;
          pendingAfterAuth = null;
          if (action.type === "enterRoom") enterRoomCode(action.code);
          else if (action.type === "openRooms") openRoomsDialog();
        }
      } else if (authMode === "register") {
        if (password.length < 8) throw new Error("Mật khẩu cần tối thiểu 8 ký tự.");
        const code = digitsOnly($("#auth-otp").value).slice(0, 6);
        if (!/^\d{6}$/.test(code)) throw new Error("Nhập mã xác minh 6 số đã gửi tới Gmail.");
        if (submit) { submit.disabled = true; submit.textContent = "Đang tạo tài khoản…"; }
        const data = await apiFetch("/auth/register", {
          method: "POST", token: "",
          body: { email, password, name: ($("#auth-name").value || "").trim(), code, turnstileToken: captchaToken }
        });
        saveAuthState(data.token, data.user);
        updateAuthUI();
        if (socketReady) sendAuthToSocket();
        closeDialog($("#dialog-auth"));
        toast("Đăng ký thành công.", "success");
        if (pendingAfterAuth) {
          const action = pendingAfterAuth;
          pendingAfterAuth = null;
          if (action.type === "enterRoom") enterRoomCode(action.code);
          else if (action.type === "openRooms") openRoomsDialog();
        }
      } else if (authMode === "forgot") {
        const code = digitsOnly($("#auth-otp").value).slice(0, 6);
        if (!/^\d{6}$/.test(code)) throw new Error("Nhập mã xác minh 6 số đã gửi tới Gmail.");
        const newPassword = $("#auth-new-password").value;
        if (newPassword.length < 8) throw new Error("Mật khẩu mới cần tối thiểu 8 ký tự.");
        if (submit) { submit.disabled = true; submit.textContent = "Đang xác minh…"; }
        const verified = await apiFetch("/auth/otp/verify", { method: "POST", token: "", body: { email, purpose: "reset", code } });
        if (verified.admin && verified.adminToken) {
          saveAdminSession(verified.adminToken, verified.email || email);
          closeDialog($("#dialog-auth"));
          toast("Email quản trị đã được xác minh. Đang mở trang quản trị.", "success");
          navigate("/admin");
          return;
        }
        await apiFetch("/auth/reset", {
          method: "POST", token: "",
          body: { email, password: newPassword, resetToken: verified.resetToken, turnstileToken: captchaToken }
        });
        resetCaptcha($("#auth-captcha"));
        setAuthMode("login");
        $("#auth-email").value = email;
        $("#auth-password").value = "";
        showAuthSuccess("Đặt lại mật khẩu thành công. Hãy đăng nhập bằng mật khẩu mới.");
        toast("Đã đặt lại mật khẩu.", "success");
        $("#auth-password").focus();
      }
    } catch (error) {
      showAuthError(error && error.message ? error.message : "Thao tác thất bại. Hãy thử lại.");
      resetCaptcha($("#auth-captcha"));
    } finally {
      if (submit) { submit.disabled = false; submit.textContent = previousLabel; }
    }
  }

  async function logout() {
    try { await apiFetch("/auth/logout", { method: "POST", body: {} }); } catch { /* vẫn đăng xuất cục bộ */ }
    saveAuthState("", null);
    updateAuthUI();
    if (socketReady) sendWs({ type: "deauth" });
    closeDialog($("#dialog-rooms"));
    toast("Đã đăng xuất.");
  }

  async function refreshRooms() {
    const list = $("#rooms-list");
    const empty = $("#rooms-empty");
    const errorEl = $("#rooms-error");
    const userEl = $("#rooms-user");
    if (!list) return;
    if (errorEl) { errorEl.hidden = true; errorEl.textContent = ""; }
    list.innerHTML = "";
    const merged = new Map();
    for (const s of Object.values(loadRoomSessions())) {
      if (s && s.code) merged.set(s.code, { ...s, source: "local" });
    }
    if (authUser) {
      try {
        const data = await apiFetch("/rooms/mine");
        if (data.user) {
          authUser = data.user;
          try { window.localStorage.setItem(AUTH_USER_KEY, JSON.stringify(authUser)); } catch { /* ignore */ }
          updateAuthUI();
        }
        for (const room of Array.isArray(data.rooms) ? data.rooms : []) {
          const local = merged.get(room.code);
          merged.set(room.code, { ...room, token: local ? local.token : undefined, role: (local && local.role) || room.role, source: local ? "local" : "server" });
        }
      } catch (error) {
        if (errorEl) { errorEl.textContent = error.message || "Không tải được danh sách phòng."; errorEl.hidden = false; }
      }
    }
    if (userEl) userEl.textContent = authUser ? `Tài khoản: ${authUser.name ? `${authUser.name} · ` : ""}${authUser.email}` : "Chưa đăng nhập — chỉ hiện các phòng đã lưu trên thiết bị này.";
    const rooms = [...merged.values()].sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")));
    if (empty) empty.hidden = rooms.length > 0;
    for (const room of rooms) {
      const li = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.className = "room-list-item";
      button.dataset.openRoom = room.code;
      const roleLabel = ROLE_LABELS[room.role] || "Thành viên";
      const amountLabel = room.amount != null ? formatVnd(room.amount) : "Chưa có số tiền";
      button.innerHTML = `
        <span class="rli-main">
          <span class="rli-code">${esc(room.code)}</span>
          <span class="rli-desc">${esc(statusLabel(room.status))} · ${esc(roleLabel)}${room.desc ? ` · ${esc(room.desc)}` : ""}</span>
        </span>
        <span class="rli-side">
          <span class="rli-amount">${esc(amountLabel)}</span>
          <span class="pill ${room.source === "local" ? "pill-soft" : "pill-blue"}">${room.source === "local" ? "Thiết bị này" : "Tài khoản"}</span>
        </span>`;
      li.appendChild(button);
      list.appendChild(li);
    }
  }

  async function openRoomsDialog() {
    if (!authUser) {
      pendingAfterAuth = { type: "openRooms" };
      openAuthDialog("login");
      return;
    }
    const dialog = $("#dialog-rooms");
    if (!dialog) return;
    openDialog(dialog);
    await refreshRooms();
  }

  document.addEventListener("click", (event) => {
    const openBtn = event.target.closest("[data-open-room]");
    if (!openBtn) return;
    const code = normalizeCode(openBtn.dataset.openRoom);
    closeDialog($("#dialog-rooms"));
    navigate(`/room/${code}`);
    const local = getRoomSession(code);
    if (local) resumeStoredSession(local, false).catch(() => {});
    else if (authUser) resumeByAccount(code, false).catch(() => {});
  });

  /* ---------- WebSocket client ---------- */
  let socket = null;
  let socketReady = false;
  let socketPromise = null;
  let reconnectTimer = 0;
  let reconnectDelay = 1000;
  let sessionReplaced = false;
  let pendingRequest = null;
  let lastRequestOrigin = "join";
  let currentRoom = null;
  let myRole = null;
  let myToken = null;
  let attached = false;
  let autoResumeBusy = false;
  let autoAccountTriedFor = "";

  function sendWs(payload) {
    if (!socket || socket.readyState !== WebSocket.OPEN) return false;
    try { socket.send(JSON.stringify(payload)); return true; } catch { return false; }
  }
  function flushAuthWaiters() {
    const waiters = authWaiters;
    authWaiters = [];
    waiters.forEach((fn) => { try { fn(); } catch { /* ignore */ } });
  }
  function waitAuthSettled(timeoutMs = 1800) {
    if (!authToken || !authSyncing) return Promise.resolve();
    return new Promise((resolve) => {
      let done = false;
      const finish = () => { if (!done) { done = true; resolve(); } };
      authWaiters.push(finish);
      window.setTimeout(finish, timeoutMs);
    });
  }
  function sendAuthToSocket() {
    if (!socketReady || !authToken) { authSyncing = false; flushAuthWaiters(); return; }
    authSyncing = true;
    if (!sendWs({ type: "auth", token: authToken })) {
      authSyncing = false;
      flushAuthWaiters();
    }
  }
  function setConnStatus(state) {
    const el = $("#room-conn");
    if (!el) return;
    el.dataset.state = state;
    const text = $(".conn-text", el);
    if (text) text.textContent = state === "online" ? "Đã kết nối" : state === "connecting" ? "Đang kết nối" : state === "offline" ? "Mất kết nối" : "Chưa kết nối";
  }
  function clearPendingRequest(error) {
    if (!pendingRequest) return;
    const p = pendingRequest;
    pendingRequest = null;
    window.clearTimeout(p.timer);
    if (error) p.reject(error);
  }
  function wsRequest(message, kind, timeoutMs = 12000) {
    if (pendingRequest) return Promise.reject(new Error("Đang xử lý một yêu cầu khác. Hãy chờ một chút."));
    return new Promise((resolve, reject) => {
      if (!sendWs(message)) {
        reject(new Error("Chưa kết nối được máy chủ. Vui lòng thử lại."));
        return;
      }
      const timer = window.setTimeout(() => {
        if (!pendingRequest || pendingRequest.kind !== kind) return;
        pendingRequest = null;
        reject(new Error("Máy chủ không phản hồi. Hãy thử lại."));
      }, timeoutMs);
      pendingRequest = { kind, resolve, reject, timer };
    });
  }
  function scheduleReconnect() {
    if (reconnectTimer || !liveEnabled || sessionReplaced) return;
    if (!currentRoom && !getActiveRoomSession()) return;
    reconnectTimer = window.setTimeout(() => {
      reconnectTimer = 0;
      ensureSocket().catch(() => {
        reconnectDelay = Math.min(reconnectDelay * 2, 10000);
        scheduleReconnect();
      });
    }, reconnectDelay);
  }
  function handleSocketOpen(ws) {
    socketReady = true;
    reconnectDelay = 1000;
    setConnStatus("online");
    if (authToken) sendAuthToSocket();
    else { authSyncing = false; flushAuthWaiters(); }
    (async () => {
      await waitAuthSettled();
      if (sessionReplaced) return;
      tryAutoResume();
    })();
  }
  function ensureSocket() {
    if (!liveEnabled) return Promise.reject(new Error("Máy chủ WebSocket chưa được cấu hình."));
    if (socket && socket.readyState === WebSocket.OPEN) return Promise.resolve(socket);
    if (socketPromise) return socketPromise;
    setConnStatus("connecting");
    socketPromise = new Promise((resolve, reject) => {
      let ws;
      try { ws = new WebSocket(WS_URL); }
      catch (error) {
        socketPromise = null;
        setConnStatus("offline");
        reject(error);
        return;
      }
      socket = ws;
      let opened = false;
      ws.addEventListener("open", () => {
        if (socket !== ws) return;
        opened = true;
        socketPromise = null;
        handleSocketOpen(ws);
        resolve(ws);
      }, { once: true });
      ws.addEventListener("error", () => {
        if (socket !== ws || opened) return;
        socketPromise = null;
        setConnStatus("offline");
        reject(new Error("Không kết nối được máy chủ."));
      }, { once: true });
      ws.addEventListener("close", (event) => {
        if (socket !== ws) return;
        const wasReplaced = sessionReplaced || event.code === 4000;
        socket = null;
        socketReady = false;
        socketPromise = null;
        authSyncing = false;
        flushAuthWaiters();
        attached = false;
        if (!opened) { setConnStatus("offline"); reject(new Error("Không kết nối được máy chủ.")); }
        clearPendingRequest(new Error("Mất kết nối máy chủ. Hãy thử lại."));
        if (!wasReplaced) {
          setConnStatus("offline");
          scheduleReconnect();
          renderCurrentRoomIfVisible();
          updateLiveBar();
        }
      });
      ws.addEventListener("message", (event) => {
        let msg;
        try { msg = JSON.parse(event.data); } catch { return; }
        if (msg && typeof msg === "object") handleWsMessage(msg);
      });
    });
    return socketPromise;
  }

  function handleWsMessage(msg) {
    if (msg.type === "joined" && msg.room) {
      applyJoined(msg);
      if (pendingRequest && ["create", "join", "resume", "resumeUser"].includes(pendingRequest.kind)) {
        const p = pendingRequest;
        pendingRequest = null;
        window.clearTimeout(p.timer);
        p.resolve(msg);
      }
      return;
    }
    if (msg.type === "room" && msg.room) {
      const previous = currentRoom && currentRoom.code === msg.room.code ? currentRoom : null;
      currentRoom = msg.room;
      if (!Array.isArray(currentRoom.messages)) currentRoom.messages = [];
      if (!Array.isArray(currentRoom.events)) currentRoom.events = [];
      if (msg.role) myRole = msg.role;
      attached = true;
      if (previous && previous.status !== currentRoom.status) {
        roomFlash = "";
      }
      renderCurrentRoomIfVisible();
      updateLiveBar();
      return;
    }
    if (msg.type === "chat" && msg.message) {
      handleIncomingChat(msg);
      return;
    }
    if (msg.type === "auth_ok") {
      authSyncing = false;
      flushAuthWaiters();
      if (msg.user) {
        authUser = msg.user;
        try { window.localStorage.setItem(AUTH_USER_KEY, JSON.stringify(authUser)); } catch { /* ignore */ }
      } else if (authToken) {
        saveAuthState("", null);
      }
      updateAuthUI();
      if (currentRoute && currentRoute.name === "room" && !attached && !sessionReplaced) tryAutoResume();
      return;
    }
    if (msg.type === "auth_error") {
      authSyncing = false;
      flushAuthWaiters();
      saveAuthState("", null);
      updateAuthUI();
      return;
    }
    if (msg.type === "error") {
      const message = msg.message || "Máy chủ trả về lỗi. Hãy thử lại.";
      if (pendingRequest) {
        const p = pendingRequest;
        pendingRequest = null;
        window.clearTimeout(p.timer);
        p.reject(Object.assign(new Error(message), { code: msg.code }));
        return;
      }
      if (currentRoom && currentRoute && currentRoute.name === "room" && currentRoute.code === currentRoom.code) {
        roomFlash = message;
        renderCurrentRoomIfVisible();
      }
      toast(message, "error");
      return;
    }
    if (msg.type === "left") {
      attached = false;
      return;
    }
    if (msg.type === "replaced") {
      sessionReplaced = true;
      attached = false;
      setConnStatus("offline");
      const dialog = $("#dialog-replaced");
      if (dialog) openDialog(dialog);
      renderCurrentRoomIfVisible();
      updateLiveBar();
      return;
    }
  }

  function handleIncomingChat(msg) {
    if (!currentRoom || (msg.code && msg.code !== currentRoom.code)) return;
    if (!Array.isArray(currentRoom.messages)) currentRoom.messages = [];
    if (currentRoom.messages.some((m) => m.id === msg.message.id)) return;
    currentRoom.messages.push(msg.message);
    if (currentRoom.messages.length > 200) currentRoom.messages.splice(0, currentRoom.messages.length - 200);
    const mine = msg.message.role === myRole;
    const viewingChat = currentRoute && currentRoute.name === "room" && currentRoute.code === currentRoom.code && roomTab === "chat" && !document.hidden;
    if (!mine && !viewingChat) unreadChat += 1;
    if (viewingChat) {
      appendChatNode(msg.message);
      updateRoomTabBadge();
    } else {
      updateRoomTabBadge();
    }
  }

  function applyJoined(msg) {
    const room = msg.room;
    const code = normalizeCode(room.code);
    const origin = lastRequestOrigin || (getRoomSession(code) || {}).origin || "join";
    currentRoom = room;
    if (!Array.isArray(currentRoom.messages)) currentRoom.messages = [];
    if (!Array.isArray(currentRoom.events)) currentRoom.events = [];
    myRole = msg.role || myRole;
    myToken = msg.token || myToken;
    attached = true;
    sessionReplaced = false;
    roomFlash = "";
    roomError = "";
    saveRoomSession({ code, role: myRole, token: myToken, origin });
    setActiveRoomCode(code);
    if (!lastRequestOrigin) { /* keep saved origin */ }
    if (lastRoomCode !== code) {
      drafts = {};
      deliveryImages = [];
      evidenceImages = [];
      chatImage = null;
      roomTab = "transaction";
      unreadChat = 0;
      lastRoomCode = code;
    }
    currentRoom.scroll = true;
    updateAuthUI();
    if (!currentRoute || currentRoute.name !== "room" || currentRoute.code !== code) {
      const target = `/room/${code}`;
      if (currentRoute && currentRoute.name === "home") navigate(target);
      else navigate(target, { replace: true });
    } else {
      showRoomApp();
      renderRoom();
    }
    updateLiveBar();
  }

  async function tryAutoResume() {
    if (!socketReady || attached || autoResumeBusy || sessionReplaced || !liveEnabled) return;
    let session = null;
    let routeCode = "";
    if (currentRoute && currentRoute.name === "room") routeCode = normalizeCode(currentRoute.code || "");
    if (routeCode) session = getRoomSession(routeCode);
    if (!session) session = getActiveRoomSession();
    if (session) {
      autoResumeBusy = true;
      try {
        await resumeStoredSession(session, true);
      } catch (error) {
        if (routeCode && currentRoute && currentRoute.name === "room" && currentRoute.code === routeCode && !(attached && currentRoom)) {
          showRoomGate(routeCode, error.message || "");
        }
      } finally {
        autoResumeBusy = false;
      }
      return;
    }
    if (routeCode && routeCode.length === 8 && authUser && autoAccountTriedFor !== routeCode) {
      autoAccountTriedFor = routeCode;
      autoResumeBusy = true;
      try {
        await resumeByAccount(routeCode, true);
      } catch (error) {
        if (currentRoute && currentRoute.name === "room" && currentRoute.code === routeCode && !(attached && currentRoom)) {
          showRoomGate(routeCode, "");
        }
      } finally {
        autoResumeBusy = false;
      }
    }
  }

  async function resumeStoredSession(session, silent = false) {
    if (!session || !session.code || !session.role || !session.token) throw new Error("Phiên phòng không hợp lệ.");
    if (attached && currentRoom && currentRoom.code === session.code) return currentRoom;
    await ensureSocket();
    await waitAuthSettled();
    lastRequestOrigin = session.origin || "resume";
    try {
      const msg = await wsRequest({ type: "resume", code: session.code, role: session.role, token: session.token }, "resume");
      return msg.room;
    } catch (error) {
      if (error.code === "UNAUTHORIZED" || error.code === "ROOM_NOT_FOUND") {
        removeRoomSession(session.code);
        if (error.code === "ROOM_NOT_FOUND") {
          if (!silent) toast("Phòng không còn tồn tại.", "error");
          throw error;
        }
      }
      if (authUser && error.code !== "ROOM_NOT_FOUND") {
        try { await resumeByAccount(session.code, true); return currentRoom; } catch { /* fallthrough */ }
      }
      if (!silent) toast(error.message || "Không vào lại được phòng.", "error");
      throw error;
    }
  }

  async function resumeByAccount(code, silent = false) {
    const c = normalizeCode(code);
    if (!authUser) throw new Error("Hãy đăng nhập để vào lại phòng bằng tài khoản.");
    if (c.length !== 8) throw new Error("Mã phòng cần đủ 8 ký tự.");
    await ensureSocket();
    await waitAuthSettled();
    lastRequestOrigin = (getRoomSession(c) || {}).origin || "resumeUser";
    try {
      const msg = await wsRequest({ type: "resumeUser", code: c }, "resumeUser");
      return msg.room;
    } catch (error) {
      if (!silent) toast(error.message || "Không vào lại được phòng bằng tài khoản.", "error");
      throw error;
    }
  }

  async function createRoom(role, desc = "") {
    if (role !== "buyer" && role !== "seller") throw new Error("Chọn vai trò của bạn trước khi tạo phòng.");
    await ensureSocket();
    await waitAuthSettled();
    lastRequestOrigin = "create";
    return wsRequest({ type: "create", role, desc }, "create");
  }

  async function joinRoomByCode(code) {
    const c = normalizeCode(code);
    if (c.length !== 8) throw new Error("Mã phòng cần đủ 8 ký tự chữ và số.");
    const local = getRoomSession(c);
    if (local) {
      try {
        return await resumeStoredSession(local, true);
      } catch (error) {
        if (error.code === "ROOM_NOT_FOUND") throw error;
      }
    }
    await ensureSocket();
    await waitAuthSettled();
    lastRequestOrigin = "join";
    const token = (getRoomSession(c) || {}).token;
    return wsRequest({ type: "join", code: c, token: token || undefined }, "join");
  }

  async function enterRoomCode(code) {
    const c = normalizeCode(code);
    if (c.length !== 8) throw new Error("Mã phòng cần đủ 8 ký tự chữ và số.");
    if (attached && currentRoom && currentRoom.code === c) {
      navigate(`/room/${c}`);
      return currentRoom;
    }
    return joinRoomByCode(c);
  }

  function leaveCurrentRoom() {
    const code = currentRoom ? currentRoom.code : "";
    if (socketReady && currentRoom) sendWs({ type: "leave" });
    if (code) removeRoomSession(code);
    else setActiveRoomCode("");
    currentRoom = null;
    myRole = null;
    myToken = null;
    attached = false;
    roomError = "";
    roomFlash = "";
    roomTab = "transaction";
    unreadChat = 0;
    drafts = {};
    deliveryImages = [];
    evidenceImages = [];
    chatImage = null;
    lastRoomCode = "";
    closeDialog($("#dialog-replaced"));
    updateLiveBar();
    if (currentRoute && currentRoute.name === "room") navigate("/");
    else renderCurrentRoomIfVisible();
    toast("Đã rời phòng.");
  }

  async function rejoinAfterReplace() {
    closeDialog($("#dialog-replaced"));
    sessionReplaced = false;
    const session = currentRoom ? getRoomSession(currentRoom.code) : null;
    try {
      await ensureSocket();
      if (session) await resumeStoredSession(session, false);
      else if (currentRoom && authUser) await resumeByAccount(currentRoom.code, false);
    } catch (error) {
      toast(error.message || "Không mở lại được phòng.", "error");
    }
  }

  /* ---------- Router ---------- */
  let currentRoute = { name: "home", code: "" };
  let liveBarDismissed = false;

  function parseRoute() {
    let path = window.location.pathname.replace(/\/+$/, "") || "/";
    if (path === "/index.html") path = "/";
    if (path === "/admin" || path.startsWith("/admin/")) return { name: "admin", code: "" };
    const match = path.match(/^\/room\/([^/]+)$/);
    if (match) return { name: "room", code: normalizeCode(decodeURIComponent(match[1])) };
    if (path === "/room") return { name: "home", code: "" };
    return { name: "home", code: "" };
  }

  function navigate(path, { replace = false } = {}) {
    const target = String(path || "/");
    try {
      if (replace) window.history.replaceState(null, "", target);
      else window.history.pushState(null, "", target);
    } catch { window.location.href = target; return; }
    handleRoute();
    if (!target.includes("#")) {
      try { window.scrollTo({ top: 0, behavior: "instant" }); } catch { window.scrollTo(0, 0); }
    }
  }

  function handleRoute() {
    const route = parseRoute();
    currentRoute = route;
    const home = $("#view-home");
    const room = $("#view-room");
    const admin = $("#view-admin");
    if (home) home.hidden = route.name !== "home";
    if (room) room.hidden = route.name !== "room";
    if (admin) admin.hidden = route.name !== "admin";
    liveBarDismissed = false;
    if (route.name === "home") {
      document.title = "GDTG — Giao dịch trung gian an toàn, rõ ràng";
      updateLiveBar();
    } else if (route.name === "room") {
      document.title = route.code ? `Phòng ${route.code} — GDTG` : "Phòng giao dịch — GDTG";
      showRoomRoute(route.code);
    } else if (route.name === "admin") {
      document.title = "Quản trị — GDTG";
      showAdminRoute();
      updateLiveBar();
    }
  }

  function showRoomRoute(code) {
    const loading = $("#room-loading");
    const gate = $("#room-gate");
    const app = $("#room-app");
    const gateCode = $("#room-gate-code");
    const gateError = $("#room-gate-error");
    if (gateError) { gateError.hidden = true; gateError.textContent = ""; }
    if (currentRoom && currentRoom.code === code && myRole) {
      showRoomApp();
      if (currentRoom.participants) renderRoom();
      if (!attached && !sessionReplaced && liveEnabled) ensureSocket().catch(() => {});
      return;
    }
    if (loading) loading.hidden = false;
    if (gate) gate.hidden = true;
    if (app) app.hidden = true;
    const headerCode = $("#room-header-code");
    if (headerCode) headerCode.textContent = code ? `Phòng ${code}` : "Phòng giao dịch";
    const headerStatus = $("#room-header-status");
    if (headerStatus) headerStatus.hidden = true;
    if (code.length !== 8) {
      if (loading) loading.hidden = true;
      showRoomGate(code, "Mã phòng cần đủ 8 ký tự chữ và số.");
      return;
    }
    (async () => {
      if (!liveEnabled) {
        showRoomGate(code, "Máy chủ WebSocket chưa được cấu hình.");
        return;
      }
      try {
        await ensureSocket();
        await waitAuthSettled();
        if (attached && currentRoom && currentRoom.code === code) {
          showRoomApp();
          renderRoom();
          return;
        }
        const local = getRoomSession(code);
        if (local) {
          await resumeStoredSession(local, true);
          return;
        }
        if (authUser) {
          try { await resumeByAccount(code, true); return; } catch { /* hiện cổng vào phòng */ }
        }
        if (loading) loading.hidden = true;
        showRoomGate(code, "");
      } catch (error) {
        showRoomGate(code, error && error.message ? error.message : "");
      }
    })();
  }

  function showRoomGate(code, message = "") {
    const loading = $("#room-loading");
    const gate = $("#room-gate");
    const app = $("#room-app");
    if (loading) loading.hidden = true;
    if (app) app.hidden = true;
    if (gate) gate.hidden = false;
    const gateCode = $("#room-gate-code");
    if (gateCode) gateCode.textContent = code ? `Phòng ${code}` : "Mã phòng";
    const gateDesc = $("#room-gate-desc");
    if (gateDesc) {
      gateDesc.textContent = code
        ? "Bạn đang mở link mời vào phòng. Nhấn “Vào phòng” để nhận vai trò còn trống. Nếu bạn đã là thành viên, hệ thống sẽ đưa bạn về đúng vai trò của bạn."
        : "Mã phòng gồm 8 ký tự chữ và số.";
    }
    const err = $("#room-gate-error");
    if (err) { err.textContent = message || ""; err.hidden = !message; }
    const join = $("#room-gate-join");
    if (join) {
      join.disabled = code.length !== 8;
      join.textContent = "Vào phòng";
    }
    const login = $("#room-gate-login");
    if (login) login.textContent = authUser ? "Vào lại bằng tài khoản" : "Đăng nhập để vào lại";
    updateLiveBar();
  }

  function showRoomApp() {
    const loading = $("#room-loading");
    const gate = $("#room-gate");
    const app = $("#room-app");
    if (loading) loading.hidden = true;
    if (gate) gate.hidden = true;
    if (app) app.hidden = false;
  }

  function renderCurrentRoomIfVisible() {
    if (currentRoute && currentRoute.name === "room" && currentRoom && currentRoute.code === currentRoom.code) {
      if (attached || myRole) { showRoomApp(); renderRoom(); }
    }
    updateLiveBar();
  }

  function updateLiveBar() {
    const bar = $("#live-bar");
    if (!bar) return;
    const show = Boolean(currentRoom && currentRoute && currentRoute.name !== "room" && !liveBarDismissed);
    bar.hidden = !show;
    if (!show) return;
    const text = $("#live-bar-text");
    if (text) text.textContent = `Đang trong phòng ${currentRoom.code} · ${statusLabel(currentRoom.status)}${attached ? "" : " · mất kết nối"}`;
    const dot = $("#live-bar-dot");
    if (dot) dot.style.background = attached ? "#6ee7a8" : "#f5b85a";
  }

  /* ============================================================
     Trang chủ: tạo phòng, vào phòng, bảng phí
     ============================================================ */
  let homeRole = "";
  async function submitHomeCreate() {
    const btn = $("#home-create-btn");
    const errorEl = $("#home-create-error");
    const desc = ($("#home-create-desc") ? $("#home-create-desc").value : "").trim();
    if (errorEl) { errorEl.hidden = true; errorEl.textContent = ""; }
    if (homeRole !== "buyer" && homeRole !== "seller") {
      if (errorEl) { errorEl.textContent = "Hãy chọn vai trò người mua hoặc người bán."; errorEl.hidden = false; }
      return;
    }
    const original = btn ? btn.innerHTML : "";
    if (btn) { btn.disabled = true; btn.textContent = "Đang tạo phòng…"; }
    try {
      await createRoom(homeRole, desc);
    } catch (error) {
      if (errorEl) { errorEl.textContent = error.message || "Không tạo được phòng."; errorEl.hidden = false; }
      toast(error.message || "Không tạo được phòng.", "error");
    } finally {
      if (btn) { btn.disabled = !homeRole; btn.innerHTML = original; }
    }
  }

  async function submitJoinForm(codeRaw, { errorEl, submitBtn } = {}) {
    const code = normalizeCode(codeRaw);
    const showErr = (message) => {
      if (errorEl) { errorEl.textContent = message || ""; errorEl.hidden = !message; }
    };
    showErr("");
    if (code.length !== 8) { showErr("Mã phòng cần đủ 8 ký tự chữ và số."); return false; }
    const original = submitBtn ? submitBtn.textContent : "";
    if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = "Đang vào phòng…"; }
    try {
      await joinRoomByCode(code);
      return true;
    } catch (error) {
      showErr(error.message || "Không vào được phòng.");
      return false;
    } finally {
      if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = original; }
    }
  }

  function updateHomeRoleUI() {
    $$("[data-role-pick]").forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.rolePick === homeRole));
    });
    const btn = $("#home-create-btn");
    if (btn) btn.disabled = !homeRole;
    const hint = $("#home-create-hint");
    if (hint) {
      hint.textContent = homeRole === "buyer"
        ? "Bạn tạo phòng với vai trò Người mua. Người bán vào phòng sẽ nhập số tiền để bạn xác nhận."
        : homeRole === "seller"
          ? "Bạn tạo phòng với vai trò Người bán. Sau khi đủ hai người, bạn sẽ nhập số tiền để người mua xác nhận."
          : "Chọn vai trò của bạn để tạo phòng. Người bán sẽ nhập số tiền sau khi đủ hai người.";
    }
  }

  function openJoinDialog() {
    const dialog = $("#dialog-join");
    if (!dialog) return;
    const err = $("#join-error");
    if (err) { err.hidden = true; err.textContent = ""; }
    const input = $("#join-code");
    if (input) {
      input.value = "";
      window.setTimeout(() => { try { input.focus(); } catch { /* ignore */ } }, 40);
    }
    openDialog(dialog);
    ensureSocket().catch(() => {});
  }

  function updateFeeCalculator() {
    const input = $("#calc-amount");
    if (!input) return;
    const digits = digitsOnly(input.value).slice(0, 12);
    const amount = digits ? Number(digits) : 0;
    const fee = feeForAmount(amount);
    const total = amount + fee;
    const feeEl = $("#calc-fee");
    const totalEl = $("#calc-total");
    const netEl = $("#calc-net");
    if (feeEl) feeEl.textContent = formatVnd(fee);
    if (totalEl) totalEl.textContent = formatVnd(total);
    if (netEl) netEl.textContent = formatVnd(amount);
  }
  function updateHoldCalculator() {
    const input = $("#calc-hold-days");
    if (!input) return;
    const days = Number(input.value);
    const formula = $("#calc-hold-formula");
    const feeEl = $("#calc-hold-fee");
    const note = $("#calc-hold-note");
    if (!Number.isInteger(days) || days < 7 || days > 365) {
      if (formula) formula.textContent = "Từ 7 đến 365 ngày";
      if (feeEl) feeEl.textContent = "—";
      if (note) note.textContent = "Thời gian giam account tối thiểu 7 ngày, tối đa 365 ngày. Phí phải nhỏ hơn giá trị giao dịch.";
      return;
    }
    const fee = holdFeeForDays(days);
    if (formula) formula.textContent = `ceil(${days} / 7) × 3.000đ`;
    if (feeEl) feeEl.textContent = formatVnd(fee);
    if (note) note.textContent = "Ví dụ: 7–14 ngày là 3.000đ; 15–21 ngày là 6.000đ; mỗi tuần tiếp theo cộng 3.000đ. Phí trừ vào tiền người bán nhận và phải nhỏ hơn giá trị giao dịch.";
  }

  function initLanding() {
    $$('[data-quick-tab]').forEach((button) => {
      button.addEventListener('click', () => {
        const tab = button.dataset.quickTab === 'join' ? 'join' : 'create';
        $$('[data-quick-tab]').forEach((item) => item.setAttribute('aria-selected', String(item.dataset.quickTab === tab)));
        $$('[data-quick-panel]').forEach((panel) => { panel.hidden = panel.dataset.quickPanel !== tab; });
        if (tab === 'join') window.setTimeout(() => { try { $('#home-join-code')?.focus(); } catch {} }, 30);
      });
    });
    $$("[data-role-pick]").forEach((button) => {
      button.addEventListener("click", () => {
        homeRole = button.dataset.rolePick === "seller" ? "seller" : "buyer";
        updateHomeRoleUI();
      });
    });
    const createBtn = $("#home-create-btn");
    if (createBtn) createBtn.addEventListener("click", submitHomeCreate);
    const desc = $("#home-create-desc");
    if (desc) {
      desc.addEventListener("keydown", (event) => {
        if (event.key === "Enter") { event.preventDefault(); if (homeRole) submitHomeCreate(); }
      });
    }
    const homeJoinForm = $("#home-join-form");
    if (homeJoinForm) {
      const input = $("#home-join-code");
      if (input) input.addEventListener("input", () => { input.value = normalizeCode(input.value); });
      homeJoinForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        const inputEl = $("#home-join-code");
        const btn = $("#home-join-btn");
        await submitJoinForm(inputEl ? inputEl.value : "", { errorEl: $("#home-join-error"), submitBtn: btn });
      });
    }
    const joinForm = $("#join-form");
    if (joinForm) {
      const input = $("#join-code");
      if (input) input.addEventListener("input", () => { input.value = normalizeCode(input.value); });
      joinForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        const inputEl = $("#join-code");
        const btn = $("#join-submit");
        const ok = await submitJoinForm(inputEl ? inputEl.value : "", { errorEl: $("#join-error"), submitBtn: btn });
        if (ok) closeDialog($("#dialog-join"));
      });
    }
    $$(".js-open-join").forEach((button) => button.addEventListener("click", () => { closeMobileMenu(); openJoinDialog(); }));
    $$(".js-scroll-create").forEach((button) => {
      button.addEventListener("click", () => {
        closeMobileMenu();
        if (currentRoute.name !== "home") navigate("/");
        const card = $("#tao-phong");
        if (card) {
          card.scrollIntoView({ behavior: "smooth", block: "center" });
          const role = $("[data-role-pick]", card);
          if (role) window.setTimeout(() => { try { role.focus({ preventScroll: true }); } catch { /* ignore */ } }, 350);
        }
      });
    });
    const calcAmount = $("#calc-amount");
    if (calcAmount) {
      calcAmount.addEventListener("input", () => {
        const digits = digitsOnly(calcAmount.value).slice(0, 12);
        calcAmount.value = digits ? numberFormat.format(Number(digits)) : "";
        updateFeeCalculator();
      });
      updateFeeCalculator();
    }
    const calcHold = $("#calc-hold-days");
    if (calcHold) {
      calcHold.addEventListener("input", updateHoldCalculator);
      updateHoldCalculator();
    }
    // Scroll header state + progress
    const header = $(".site-header");
    const progress = $(".scroll-progress");
    const updateScroll = () => {
      const y = window.scrollY || window.pageYOffset || 0;
      if (header) header.classList.toggle("is-scrolled", y > 8);
      if (progress) {
        const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
        progress.style.width = `${Math.min(100, Math.max(0, (y / max) * 100)).toFixed(2)}%`;
      }
    };
    let scrollRaf = 0;
    window.addEventListener("scroll", () => {
      if (scrollRaf) return;
      scrollRaf = window.requestAnimationFrame(() => { scrollRaf = 0; updateScroll(); });
    }, { passive: true });
    window.addEventListener("resize", updateScroll, { passive: true });
    updateScroll();
    // Reveal
    const revealItems = $$("[data-reveal]");
    if (revealItems.length) {
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if ("IntersectionObserver" in window && !reduce) {
        const obs = new IntersectionObserver((entries) => {
          entries.forEach((entry) => {
            if (!entry.isIntersecting) return;
            entry.target.classList.add("is-visible");
            obs.unobserve(entry.target);
          });
        }, { rootMargin: "0px 0px -6% 0px", threshold: 0.08 });
        revealItems.forEach((el) => obs.observe(el));
      } else {
        revealItems.forEach((el) => el.classList.add("is-visible"));
      }
    }
    // Legal dialogs
    const legalCopy = {
      terms: {
        title: "Điều khoản sử dụng",
        body: "GDTG là nền tảng trung gian giúp người mua và người bán thỏa thuận, thanh toán và bàn giao minh bạch. GDTG không phải bên mua hay bên bán và không bảo đảm chống lừa đảo 0%. Người dùng tự chịu trách nhiệm về thông tin, sản phẩm/dịch vụ giao dịch và tuân thủ pháp luật. Ở chế độ demo, thao tác thanh toán chỉ mô phỏng, không phát sinh dòng tiền thật. Ở chế độ thật, quản trị viên đối soát thanh toán, tất toán và hoàn tiền thủ công theo biên bản phòng. Các mốc 24 giờ không tự động hoàn tiền hay tự động tất toán."
      },
      privacy: {
        title: "Chính sách bảo mật",
        body: "Dữ liệu phòng (mã phòng, số tiền, mô tả, trạng thái, tin nhắn, ảnh, biên bản) được lưu trên Cloudflare Durable Object của máy chủ GDTG để đồng bộ hai bên. Trên thiết bị, trình duyệt lưu token phiên đăng nhập, token quản trị (nếu đăng nhập quản trị) và token tham gia phòng trong localStorage để khôi phục phiên khi tải lại trang. Mã OTP 6 số được gửi tới Gmail qua SMTP và không bao giờ trả về qua API. Không chia sẻ mã OTP, mật khẩu hoặc token phiên cho bất kỳ ai, kể cả người tự nhận là quản trị viên."
      },
      disputes: {
        title: "Tranh chấp & hoàn tiền",
        body: "Khi có khiếu nại, giao dịch tạm đóng băng để quản trị viên đối chiếu biên bản, ảnh bàn giao, lịch sử trò chuyện và yêu cầu của hai bên. Quá hạn bàn giao 24 giờ chỉ mở nút yêu cầu admin can thiệp; quá hạn kiểm tra 24 giờ (hoặc hết thời hạn giam account) chỉ mở nút yêu cầu GDTG xét. Hệ thống không tự động hoàn tiền hay tự động chuyển tiền cho người bán. Nếu lỗi thuộc người bán hoặc người bán đồng ý hủy, người mua được hoàn toàn bộ tổng đã trả; phí giam account không bị thu. Nếu người mua xác nhận hoàn tất, phí giam account đã thỏa thuận được khấu trừ vào phần người bán nhận."
      },
      prohibited: {
        title: "Hàng hoá bị cấm",
        body: "Không sử dụng GDTG cho giao dịch trái pháp luật, hàng giả, hàng nhái, tài khoản hoặc dữ liệu bị đánh cắp, nội dung khiêu dâm, vũ khí, ma túy, dịch vụ lừa đảo hoặc rửa tiền. Tài khoản game, tài sản số và các giao dịch khác phải do người dùng có quyền sở hữu hợp pháp. GDTG có thể từ chối hỗ trợ và chuyển thông tin cho cơ quan chức năng khi phát hiện dấu hiệu vi phạm."
      }
    };
    $$("[data-legal]").forEach((button) => {
      button.addEventListener("click", () => {
        const item = legalCopy[button.dataset.legal];
        if (item) showInfo(item.title, item.body);
      });
    });
  }

  function closeMobileMenu() {
    const menu = $("#mobile-menu");
    const toggle = $(".menu-toggle");
    if (!menu || !toggle) return;
    menu.hidden = true;
    toggle.setAttribute("aria-expanded", "false");
    toggle.setAttribute("aria-label", "Mở menu");
  }

  function initHeaderAndDialogs() {
    const toggle = $(".menu-toggle");
    const menu = $("#mobile-menu");
    if (toggle && menu) {
      toggle.addEventListener("click", () => {
        const willOpen = menu.hidden;
        menu.hidden = !willOpen;
        toggle.setAttribute("aria-expanded", String(willOpen));
        toggle.setAttribute("aria-label", willOpen ? "Đóng menu" : "Mở menu");
      });
      $$("a", menu).forEach((a) => a.addEventListener("click", closeMobileMenu));
      window.addEventListener("resize", () => { if (window.innerWidth > 960) closeMobileMenu(); });
    }
    $$(".dialog").forEach((dialog) => {
      $$(".dialog-close", dialog).forEach((button) => button.addEventListener("click", () => closeDialog(dialog)));
      dialog.addEventListener("click", (event) => { if (event.target === dialog && dialog.id !== "dialog-confirm") closeDialog(dialog); });
      dialog.addEventListener("close", () => {
        if (dialog.id === "dialog-confirm" && confirmResolver) { const r = confirmResolver; confirmResolver = null; r(false); }
      });
    });
    const confirmOk = $("#confirm-ok");
    const confirmCancel = $("#confirm-cancel");
    if (confirmOk) confirmOk.addEventListener("click", () => resolveConfirm(true));
    if (confirmCancel) confirmCancel.addEventListener("click", () => resolveConfirm(false));
    $$("[data-link-home]").forEach((link) => {
      link.addEventListener("click", (event) => {
        event.preventDefault();
        if (currentRoute.name === "home") window.scrollTo({ top: 0, behavior: "smooth" });
        else navigate("/");
      });
    });
    $$("[data-link-admin]").forEach((link) => {
      link.addEventListener("click", (event) => { event.preventDefault(); navigate("/admin"); });
    });
    $$(".js-auth-login").forEach((button) => button.addEventListener("click", () => {
      closeMobileMenu();
      pendingAfterAuth = null;
      openAuthDialog("login");
    }));
    $$(".js-auth-chip").forEach((button) => button.addEventListener("click", () => {
      closeMobileMenu();
      openRoomsDialog();
    }));
    $$("[data-open-rooms]").forEach((button) => button.addEventListener("click", () => openRoomsDialog()));
    const authForm = $("#auth-form");
    if (authForm) authForm.addEventListener("submit", submitAuthForm);
    $$("[data-auth-mode]").forEach((button) => button.addEventListener("click", () => setAuthMode(button.dataset.authMode)));
    const forgotLink = $("#auth-forgot-link");
    if (forgotLink) forgotLink.addEventListener("click", () => setAuthMode("forgot"));
    const backLogin = $("#auth-back-login");
    if (backLogin) backLogin.addEventListener("click", () => setAuthMode("login"));
    const sendOtp = $("#auth-send-otp");
    if (sendOtp) sendOtp.addEventListener("click", sendOtpForAuth);
    const roomsRefresh = $("#rooms-refresh");
    if (roomsRefresh) roomsRefresh.addEventListener("click", refreshRooms);
    const roomsLogout = $("#rooms-logout");
    if (roomsLogout) roomsLogout.addEventListener("click", logout);
    const gateJoin = $("#room-gate-join");
    if (gateJoin) {
      gateJoin.addEventListener("click", async () => {
        const code = currentRoute.name === "room" ? normalizeCode(currentRoute.code) : "";
        const err = $("#room-gate-error");
        if (err) { err.hidden = true; err.textContent = ""; }
        gateJoin.disabled = true;
        const prev = gateJoin.textContent;
        gateJoin.textContent = "Đang vào phòng…";
        try {
          if (code.length !== 8) throw new Error("Mã phòng cần đủ 8 ký tự chữ và số.");
          await enterRoomCode(code);
        } catch (error) {
          if (err) { err.textContent = error.message || "Không vào được phòng."; err.hidden = false; }
        } finally {
          gateJoin.disabled = false;
          gateJoin.textContent = prev || "Vào phòng";
        }
      });
    }
    const gateLogin = $("#room-gate-login");
    if (gateLogin) {
      gateLogin.addEventListener("click", async () => {
        const code = currentRoute.name === "room" ? normalizeCode(currentRoute.code) : "";
        if (authUser) {
          try { await resumeByAccount(code, false); }
          catch (error) {
            const err = $("#room-gate-error");
            if (err) { err.textContent = error.message || ""; err.hidden = !error.message; }
          }
          return;
        }
        pendingAfterAuth = code.length === 8 ? { type: "enterRoom", code } : null;
        openAuthDialog("login");
      });
    }
    const leaveBtn = $("#room-leave-btn");
    if (leaveBtn) leaveBtn.addEventListener("click", async () => {
      const ok = await askConfirm({
        title: "Rời phòng?",
        body: "Chỉ bấm “Rời phòng” khi bạn thật sự muốn rời. Tải lại trang hoặc đóng tab không làm bạn rời phòng. Nếu cả hai bên rời phòng, phòng sẽ được xoá; nếu chỉ một bên rời, bên còn lại vẫn giữ phòng và bạn có thể vào lại bằng mã phòng hoặc tài khoản khi chưa đủ điều kiện xoá.",
        okText: "Rời phòng", cancelText: "Ở lại", danger: true
      });
      if (ok) leaveCurrentRoom();
    });
    const liveOpen = $("#live-bar-open");
    if (liveOpen) liveOpen.addEventListener("click", () => { if (currentRoom) navigate(`/room/${currentRoom.code}`); });
    const liveClose = $("#live-bar-close");
    if (liveClose) liveClose.addEventListener("click", () => { liveBarDismissed = true; updateLiveBar(); });
    const replacedClose = $("#replaced-close");
    if (replacedClose) replacedClose.addEventListener("click", () => closeDialog($("#dialog-replaced")));
    const replacedRejoin = $("#replaced-rejoin");
    if (replacedRejoin) replacedRejoin.addEventListener("click", rejoinAfterReplace);
    const lightbox = $("#dialog-lightbox");
    if (lightbox) {
      const closeLb = $(".lightbox-close", lightbox);
      if (closeLb) closeLb.addEventListener("click", () => closeDialog(lightbox));
      lightbox.addEventListener("click", (event) => { if (event.target === lightbox) closeDialog(lightbox); });
    }
  }

  /* ============================================================
     Phòng giao dịch: trạng thái & tiện ích hiển thị
     ============================================================ */
  let roomTab = "transaction";
  let unreadChat = 0;
  let roomFlash = "";
  let roomError = "";
  let drafts = {};
  let deliveryImages = [];
  let evidenceImages = [];
  let chatImage = null;
  let lastRoomCode = "";
  let serverClockOffset = 0;
  let transcriptContext = null;
  let lastActionAt = 0;
  let imageBusy = false;

  const FALLBACK_BANKS = [
    { bin: "546034", name: "CAKE by VPBank", shortName: "CAKE by VPBank" },
    { bin: "970427", name: "VietABank", shortName: "VietABank" },
    { bin: "970416", name: "ACB", shortName: "ACB" },
    { bin: "970418", name: "BIDV", shortName: "BIDV" },
    { bin: "970422", name: "MB Bank", shortName: "MB Bank" },
    { bin: "971025", name: "MoMo", shortName: "MoMo" },
    { bin: "970403", name: "Sacombank", shortName: "Sacombank" },
    { bin: "970407", name: "Techcombank", shortName: "Techcombank" },
    { bin: "970423", name: "TPBank", shortName: "TPBank" },
    { bin: "970436", name: "Vietcombank", shortName: "Vietcombank" },
    { bin: "970432", name: "VPBank", shortName: "VPBank" }
  ];
  function bankList() {
    return authConfig && Array.isArray(authConfig.banks) && authConfig.banks.length ? authConfig.banks : FALLBACK_BANKS;
  }
  function bankOptionsHtml(selectedBin = "") {
    const opts = ['<option value="">Chọn ngân hàng</option>'];
    for (const bank of bankList()) {
      const label = bank.shortName || bank.name || bank.bin;
      opts.push(`<option value="${esc(bank.bin)}" ${String(selectedBin) === String(bank.bin) ? "selected" : ""}>${esc(label)}</option>`);
    }
    return opts.join("");
  }
  function draftVal(key, fallback = "") {
    return Object.prototype.hasOwnProperty.call(drafts, key) ? String(drafts[key] == null ? "" : drafts[key]) : String(fallback == null ? "" : fallback);
  }
  function setDraft(key, value) { drafts[key] = value; }
  function clearDrafts(prefixes = []) {
    if (!prefixes.length) { drafts = {}; return; }
    for (const key of Object.keys(drafts)) {
      if (prefixes.some((p) => key.startsWith(p))) delete drafts[key];
    }
  }
  function roleLabel(role) { return role === "buyer" ? "Người mua" : role === "seller" ? "Người bán" : "Hệ thống"; }
  function safeImageSrc(data) {
    const s = String(data || "");
    return /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=\s]+$/i.test(s) ? s : "";
  }
  function serverNowMs() { return Date.now() + serverClockOffset; }
  function syncServerClock(room) {
    if (!room || !room.serverNow) return;
    const parsed = Date.parse(room.serverNow);
    if (Number.isFinite(parsed)) serverClockOffset = parsed - Date.now();
  }
  function isPast(iso) {
    if (!iso) return false;
    const t = Date.parse(iso);
    return Number.isFinite(t) && serverNowMs() >= t;
  }
  function formatDuration(ms) {
    const abs = Math.max(0, Math.abs(Math.round(ms / 1000)));
    const d = Math.floor(abs / 86400);
    const h = Math.floor((abs % 86400) / 3600);
    const m = Math.floor((abs % 3600) / 60);
    const s = abs % 60;
    const pad = (n) => String(n).padStart(2, "0");
    if (d > 0) return `${d} ngày ${pad(h)}:${pad(m)}:${pad(s)}`;
    return `${pad(h)}:${pad(m)}:${pad(s)}`;
  }
  function deadlineChip(key, iso, label) {
    if (!iso) return "";
    const over = isPast(iso);
    const remain = Date.parse(iso) - serverNowMs();
    return `<span class="deadline-chip${over ? " is-over" : ""}" data-deadline="${esc(iso)}" data-deadline-key="${esc(key)}" data-was-over="${over ? "1" : "0"}">${esc(label)}: <span class="countdown">${over ? "Đã quá hạn " + formatDuration(-remain) : "Còn " + formatDuration(remain)}</span></span>`;
  }
  function rollDeadlineChip(el) {
    if (!el) return "";
    const iso = el.dataset.deadline;
    const t = Date.parse(iso);
    if (!Number.isFinite(t)) return "";
    const remain = t - serverNowMs();
    const over = remain <= 0;
    return over ? "Đã quá hạn " + formatDuration(-remain) : "Còn " + formatDuration(remain);
  }
  let lastDeadlineRender = 0;
  function tickCountdowns() {
    if (!currentRoom || !currentRoute || currentRoute.name !== "room") return;
    let changedOver = false;
    $$("[data-deadline]").forEach((el) => {
      const iso = el.dataset.deadline;
      const t = Date.parse(iso);
      if (!Number.isFinite(t)) return;
      const remain = t - serverNowMs();
      const over = remain <= 0;
      const textEl = $(".countdown", el);
      if (textEl) textEl.textContent = over ? "Đã quá hạn " + formatDuration(-remain) : "Còn " + formatDuration(remain);
      if (over) el.classList.add("is-over");
      else el.classList.remove("is-over");
      const wasOver = el.dataset.wasOver === "1";
      if (over !== wasOver) {
        el.dataset.wasOver = over ? "1" : "0";
        const key = el.dataset.deadlineKey || "";
        if (["delivery", "inspection", "holdEnd"].includes(key)) changedOver = true;
      }
    });
    if (changedOver && Date.now() - lastDeadlineRender > 1200) {
      lastDeadlineRender = Date.now();
      renderRoom();
    }
  }

  function progressModel(room) {
    const both = Boolean(room.participants && room.participants.buyer && room.participants.seller);
    const confirmed = Boolean(room.payment && room.payment.confirmedAt);
    const delivered = Boolean(room.deliveredAt || room.delivery);
    const completed = room.status === "completed";
    const paidHeld = ["held", "delivered", "completed", "disputed", "cancel_requested"].includes(room.status) || confirmed;
    const steps = [
      { label: "Mời đối tác", sub: both ? "Đã đủ hai bên" : "Gửi mã hoặc link cho đối tác" },
      { label: "Thanh toán", sub: room.total ? `Tổng ${formatVnd(room.total)}` : "Chốt số tiền trước" },
      { label: "Bàn giao", sub: delivered ? "Người bán đã bàn giao" : "Người bán gửi minh chứng" },
      { label: "Kiểm tra", sub: completed ? "Đã hoàn tất" : "Người mua xác nhận" }
    ];
    const active =
      !both ? 0 :
      !paidHeld ? 1 :
      !delivered ? 2 :
      !completed ? 3 : 4;
    return steps.map((step, i) => {
      let state = "";
      if (completed ? i < 4 : i < active) state = "is-done";
      else if (!completed && i === active) state = "is-current";
      if (completed) state = "is-done";
      else if (room.status === "cancelled") state = i === 0 && both ? "is-done" : "";
      return { ...step, state };
    });
  }
  function stepCheckIcon() {
    return '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4.5 4.5L19 7"/></svg>';
  }
  function progressHtml(room) {
    const steps = progressModel(room);
    return `<div class="progress-steps" aria-label="Tiến trình giao dịch">
      ${steps.map((s, i) => `
        <div class="progress-step ${s.state}">
          <div class="step-node">
            <span class="step-dot">${s.state === "is-done" ? stepCheckIcon() : String(i + 1)}</span>
            <span class="step-line" aria-hidden="true"></span>
          </div>
          <span class="step-label">${esc(s.label)}</span>
          <span class="step-sub">${esc(s.sub)}</span>
        </div>`).join("")}
    </div>`;
  }

  function participantText(p, isSelf = false) {
    if (!p) return { name: isSelf ? "Bạn" : "Chưa vào phòng", state: isSelf ? "Đang chờ" : "Chưa vào phòng", cls: "is-absent" };
    const name = p.name || (isSelf ? "Bạn" : "Khách");
    let state = "Đối tác vắng";
    let cls = "is-absent";
    if (p.left) { state = "Đã rời phòng"; cls = "is-left"; }
    else if (p.online) { state = "Đang online"; cls = "is-online"; }
    else if (isSelf) { state = "Đang kết nối"; cls = "is-online"; }
    const display = isSelf ? (p.name ? `${p.name} (bạn)` : "Bạn") : name;
    return { name: display, state, cls };
  }

  function bankFormHtml(kind, room, role) {
    const isPayout = kind === "payout";
    const source = isPayout ? (room.payout || {}) : (room.refund && room.refund.bank ? room.refund.bank : {});
    const prefix = isPayout ? "payout" : "refund";
    const selectedBin = draftVal(`${prefix}-bank-bin`, source.bankBin || "");
    const accountNumber = draftVal(`${prefix}-account-number`, source.accountNumber || "");
    const accountName = draftVal(`${prefix}-account-name`, source.accountName || "");
    const submitted = isPayout ? Boolean(room.payout && room.payout.submittedAt) : Boolean(room.refund && room.refund.submittedAt);
    const title = isPayout ? "Thông tin nhận tiền của người bán" : "Thông tin nhận hoàn tiền của người mua";
    const hint = isPayout
      ? "GDTG chuyển khoản thủ công cho người bán sau khi đối soát. Bạn có thể cập nhật thông tin cho đến khi trạng thái là đã chuyển."
      : "GDTG hoàn tiền thủ công cho người mua. Bạn có thể gửi hoặc cập nhật thông tin cho đến khi trạng thái là đã hoàn.";
    return `<div class="card action-card ${isPayout ? "action-card-primary" : ""}">
      <div class="card-head">
        <div><h3>${esc(title)}</h3><p>${esc(hint)}</p></div>
        <span class="pill ${submitted ? "pill-warning" : "pill-soft"}">${submitted ? "Đã gửi — chờ xử lý" : "Chưa gửi"}</span>
      </div>
      <div class="field-row">
        <div class="field">
          <label for="${prefix}-bank-bin">Ngân hàng</label>
          <select id="${prefix}-bank-bin" data-draft="${prefix}-bank-bin">${bankOptionsHtml(selectedBin)}</select>
        </div>
        <div class="field">
          <label for="${prefix}-account-number">Số tài khoản</label>
          <input id="${prefix}-account-number" type="text" inputmode="numeric" autocomplete="off" maxlength="24" data-draft="${prefix}-account-number" value="${esc(accountNumber)}" placeholder="Chỉ gồm chữ số">
        </div>
      </div>
      <div class="field">
        <label for="${prefix}-account-name">Tên chủ tài khoản</label>
        <input id="${prefix}-account-name" type="text" autocomplete="off" maxlength="80" data-draft="${prefix}-account-name" value="${esc(accountName)}" placeholder="VIET HOA KHONG DAU">
      </div>
      <div class="btn-row">
        <button class="btn btn-primary" type="button" data-room-action="${isPayout ? "payout_submit" : "refund_submit"}">${submitted ? "Cập nhật thông tin" : "Gửi thông tin nhận tiền"}</button>
      </div>
    </div>`;
  }

  function bankSummaryHtml(bank) {
    if (!bank || !bank.accountNumber) return "";
    return `<div class="bank-details">
      <div class="bank-detail"><div class="meta-label">Ngân hàng</div><strong>${esc(bank.bankName || bank.bankBin || "—")}</strong></div>
      <div class="bank-detail"><div class="meta-label">Số tài khoản</div><strong class="mono">${esc(bank.accountNumber)}</strong></div>
      <div class="bank-detail"><div class="meta-label">Chủ tài khoản</div><strong>${esc(bank.accountName || "—")}</strong></div>
      <div class="bank-detail"><div class="meta-label">Trạng thái</div><strong>${esc(bank.status === "paid" ? "Đã chuyển" : bank.status === "pending" ? "Chờ chuyển" : "Chưa chuyển")}</strong></div>
    </div>`;
  }

  function paymentQrHtml(room) {
    const total = Number(room.total || 0);
    return `<div class="qr-grid">
      ${PAY_BANKS.map((bank) => `
        <div class="qr-card">
          <div class="qr-box" id="qr-${bank.key}" data-qr-bank="${bank.key}" aria-label="Mã VietQR ${esc(bank.label)}"></div>
          <div class="qr-caption">${esc(bank.label)}<small>${esc(bank.account)} · ${esc(bank.accountName)}</small></div>
        </div>`).join("")}
    </div>
    <div class="pay-summary">
      <span class="pill pill-dark">Số tiền: ${esc(formatVnd(total))}</span>
      <span class="pill pill-blue">Nội dung: ${esc(room.code)}</span>
      <span class="pill pill-soft">${room.paymentMode === "real" ? "Chế độ thanh toán thật" : "Chế độ demo"}</span>
    </div>
    <div class="bank-details">
      ${PAY_BANKS.map((bank) => `
        <div class="bank-detail">
          <div class="meta-label">${esc(bank.label)}</div>
          <strong class="mono">${esc(bank.account)}</strong>
          <button class="link-inline copy-mini" type="button" data-copy="${esc(bank.account)}">Sao chép STK</button>
        </div>`).join("")}
    </div>
    <p class="field-hint" style="margin-top:10px">Nội dung chuyển khoản ghi đúng mã phòng <strong>${esc(room.code)}</strong>. Tổng tiền đã gồm phí dịch vụ ${esc(formatVnd(room.fee))}. ${room.paymentMode === "real" ? "Sau khi chuyển khoản, người mua bấm báo đã chuyển để GDTG đối soát thủ công." : "Đây là chế độ demo: bấm xác nhận để mô phỏng GDTG giữ tiền, không phát sinh giao dịch thật."}</p>`;
  }

  function drawRoomQrs(room) {
    const root = $("#room-app");
    if (!root || !room || !room.total) return;
    for (const bank of PAY_BANKS) {
      const el = $(`#qr-${bank.key}`, root);
      if (!el) continue;
      const payload = buildVietQr(
        { bin: bank.bin, account: bank.account },
        Number(room.total || 0),
        room.code
      );
      const ok = drawQrInto(el, payload);
      if (!ok) el.innerHTML = `<span class="field-hint">Không vẽ được mã QR. Dùng thông tin chuyển khoản bên dưới.</span>`;
    }
  }

  function holdFeePreview(room, days) {
    const fee = holdFeeForDays(days);
    if (!Number.isInteger(days) || days < 7 || days > 365) return { fee: 0, valid: false, reason: "Thời gian giam account từ 7 đến 365 ngày." };
    if (room.amount && fee >= room.amount) return { fee, valid: false, reason: "Phí giam account phải nhỏ hơn giá trị giao dịch." };
    return { fee, valid: true, reason: "" };
  }

  function holdPanelHtml(room, role) {
    const amountExists = Boolean(room.amount);
    const canHold = amountExists && ["amount_review", "awaiting_payment"].includes(room.status);
    const hold = room.hold;
    if (!hold && !canHold) return "";
    const proposerLabel = hold ? roleLabel(hold.proposedBy) : "";
    let head = "";
    let body = "";
    if (hold) {
      const agreed = hold.status === "agreed";
      const confirmations = hold.confirmations || {};
      head = `<div class="hold-panel-head">
        <h4>Giam account có thời hạn</h4>
        <span class="pill ${agreed ? "pill-positive" : "pill-warning"}">${agreed ? "Hai bên đã đồng ý" : "Đang đề xuất"}</span>
      </div>`;
      body += `<div class="hold-facts">
        <div class="hold-fact">Thời hạn<strong>${esc(String(hold.days))} ngày</strong></div>
        <div class="hold-fact">Phí giam (trừ người bán)<strong>${esc(formatVnd(hold.fee))}</strong></div>
        <div class="hold-fact">Người đề xuất<strong>${esc(proposerLabel)}</strong></div>
        <div class="hold-fact">Xác nhận<strong>${esc(["buyer", "seller"].filter((r) => confirmations[r]).map(roleLabel).join(", ") || "—")}</strong></div>
        <div class="hold-fact">Bắt đầu<strong>${esc(hold.startAt ? formatDateTime(hold.startAt) : "Khi người bán bàn giao")}</strong></div>
        <div class="hold-fact">Kết thúc dự kiến<strong>${esc(hold.endAt ? formatDateTime(hold.endAt) : "Tính từ lúc bàn giao")}</strong></div>
      </div>`;
      if (agreed) {
        body += `<p class="field-hint" style="margin-top:10px">Điều khoản đã được hai bên xác nhận. Phí ${esc(formatVnd(hold.fee))} được trừ vào tiền người bán nhận khi tất toán. Nếu hoàn tiền do lỗi/hủy phía người bán, người mua được hoàn toàn bộ tổng đã trả và phí giam không bị thu. GDTG chỉ giữ tiền — không nhận tài khoản, mật khẩu hay thay đổi thông tin đăng nhập của bạn.</p>`;
      } else {
        body += `<p class="field-hint" style="margin-top:10px">${hold.proposedBy === role ? "Bạn đã đề xuất — chờ đối tác xác nhận điều khoản." : "Đối tác đề xuất — hãy xác nhận hoặc từ chối điều khoản trước khi thanh toán."} GDTG chỉ giữ tiền, không nhận tài khoản hay mật khẩu.</p>`;
      }
      const buttons = [];
      if (hold.status === "proposed" && hold.proposedBy !== role) {
        buttons.push(`<button class="btn btn-primary" type="button" data-room-action="hold_accept">Đồng ý điều khoản</button>`);
        buttons.push(`<button class="btn btn-secondary" type="button" data-room-action="hold_decline">Từ chối</button>`);
      }
      if (canHold) {
        buttons.push(`<button class="btn btn-danger-soft" type="button" data-room-action="hold_withdraw">${agreed ? "Rút thỏa thuận giam" : "Rút đề xuất"}</button>`);
      }
      if (buttons.length) body += `<div class="btn-row">${buttons.join("")}</div>`;
    } else {
      const daysRaw = draftVal("hold-days", "14");
      const days = Number(daysRaw);
      const preview = holdFeePreview(room, days);
      head = `<div class="hold-panel-head">
        <h4>Giam account có thời hạn (tùy chọn)</h4>
        <span class="pill pill-soft">Chưa thỏa thuận</span>
      </div>`;
      body += `<p class="field-hint">Đề xuất thời gian giam account trước khi thanh toán. Hai bên phải cùng xác nhận điều khoản; thời gian bắt đầu tính từ lúc người bán bàn giao và kết thúc sau số ngày đã chọn.</p>
      <div class="hold-form-row" style="margin-top:10px">
        <div class="field">
          <label for="hold-days">Số ngày (7–365)</label>
          <input id="hold-days" type="number" inputmode="numeric" min="7" max="365" step="1" data-draft="hold-days" value="${esc(daysRaw)}">
        </div>
        <div class="hold-calc-box" id="hold-calc-preview">
          <span>Công thức: <strong>ceil(${esc(Number.isInteger(days) ? String(days) : "…")} / 7) × 3.000đ</strong></span>
          <span>Phí: <strong>${preview.fee ? esc(formatVnd(preview.fee)) : "—"}</strong></span>
          <span>Người bán nhận dự kiến: <strong>${esc(formatVnd((room.amount || 0) - preview.fee))}</strong></span>
        </div>
      </div>
      <p class="field-hint" id="hold-calc-note" style="margin-top:8px">${preview.valid ? "Phí giam trừ vào tiền người bán, không cộng vào số tiền người mua trả. Phí phải nhỏ hơn giá trị giao dịch. GDTG chỉ giữ tiền, không nhận tài khoản/mật khẩu." : esc(preview.reason)}</p>
      <div class="btn-row">
        <button class="btn btn-secondary" type="button" data-room-action="hold_propose" ${preview.valid ? "" : "disabled"}>Đề xuất giam ${esc(Number.isInteger(days) && days >= 7 ? String(days) : "")} ngày</button>
      </div>`;
    }
    return `<div class="hold-panel" id="hold-panel">${head}${body}</div>`;
  }

  function deliveryCardHtml(room) {
    const delivery = room.delivery;
    if (!delivery) return "";
    const images = Array.isArray(delivery.images) ? delivery.images : [];
    return `<div class="card action-card delivery-card">
      <div class="card-head">
        <div><h3>Bàn giao của người bán</h3><p>Đã gửi lúc ${esc(formatDateTime(delivery.at))}</p></div>
        <span class="pill pill-positive">Đã bàn giao</span>
      </div>
      ${delivery.text ? `<div class="delivery-text">${esc(delivery.text)}</div>` : ""}
      ${images.length ? `<div class="image-grid">
        ${images.map((img) => {
          const src = safeImageSrc(img.data);
          return src ? `<button class="image-thumb" type="button" data-lightbox="${src}" aria-label="Xem ảnh bàn giao"><img src="${src}" alt="Ảnh bàn giao" loading="lazy"></button>` : "";
        }).join("")}
      </div>` : ""}
      ${images.length ? `<div class="delivery-meta"><span>${images.length} ảnh bàn giao</span><span>·</span><span>Mã băm từng ảnh có trong biên bản .json</span></div>` : ""}
    </div>`;
  }

  function optionsCardHtml(room, role) {
    const status = room.status;
    const parts = [];
    if (["waiting_peer", "awaiting_amount", "amount_review", "awaiting_payment"].includes(status)) {
      parts.push(`<div class="detail-section">
        <h3>Hủy giao dịch</h3>
        <p class="field-hint">Chỉ hủy được khi chưa có khoản thanh toán được xác nhận. Cả hai bên đều có thể hủy.</p>
        <div class="inline-reason">
          <input type="text" maxlength="300" data-draft="cancel-reason" value="${esc(draftVal("cancel-reason"))}" placeholder="Lý do hủy (không bắt buộc)">
          <button class="btn btn-danger-soft" type="button" data-room-action="cancel">Hủy giao dịch</button>
        </div>
      </div>`);
    }
    if (["held", "delivered"].includes(status)) {
      if (role === "buyer") {
        parts.push(`<div class="detail-section">
          <h3>Đề nghị hủy đơn</h3>
          <p class="field-hint">Người mua có thể đề xuất hủy; người bán cần đồng ý. Nếu người bán đồng ý hoặc hoàn tiền, toàn bộ tổng người mua đã trả sẽ được hoàn.</p>
          <div class="inline-reason">
            <input type="text" maxlength="300" data-draft="cancel-request-reason" value="${esc(draftVal("cancel-request-reason"))}" placeholder="Lý do đề nghị hủy">
            <button class="btn btn-secondary" type="button" data-room-action="request_cancel">Đề nghị hủy</button>
          </div>
        </div>`);
      }
      if (role === "seller") {
        parts.push(`<div class="detail-section">
          <h3>Hoàn tiền &amp; rút khỏi giao dịch</h3>
          <p class="field-hint">Người bán chủ động hủy: người mua được hoàn toàn bộ tổng đã trả, phí giam account không bị thu.</p>
          <div class="inline-reason">
            <input type="text" maxlength="300" data-draft="refund-cancel-reason" value="${esc(draftVal("refund-cancel-reason"))}" placeholder="Lý do hoàn tiền">
            <button class="btn btn-danger-soft" type="button" data-room-action="refund_cancel">Hoàn tiền &amp; hủy</button>
          </div>
        </div>`);
      }
      parts.push(`<div class="detail-section">
        <h3>Khiếu nại</h3>
        <p class="field-hint">Mở khiếu nại khiến giao dịch tạm đóng băng để quản trị viên xem xét. Không tự động hoàn tiền hay tất toán.</p>
        <div class="inline-reason">
          <input type="text" maxlength="500" data-draft="dispute-reason" value="${esc(draftVal("dispute-reason"))}" placeholder="Mô tả vấn đề">
          <button class="btn btn-danger-soft" type="button" data-room-action="dispute">Mở khiếu nại</button>
        </div>
      </div>`);
    }
    if (status === "cancel_requested" && role === "seller") {
      parts.push(`<div class="detail-section">
        <h3>Hoàn tiền ngay</h3>
        <p class="field-hint">Thay vì chỉ đồng ý hủy, bạn có thể ghi rõ lý do hoàn tiền.</p>
        <div class="inline-reason">
          <input type="text" maxlength="300" data-draft="refund-cancel-reason" value="${esc(draftVal("refund-cancel-reason"))}" placeholder="Lý do hoàn tiền">
          <button class="btn btn-danger-soft" type="button" data-room-action="refund_cancel">Hoàn tiền &amp; hủy</button>
        </div>
      </div>`);
    }
    if (status === "cancel_requested" && role === "buyer") {
      parts.push(`<div class="detail-section">
        <h3>Không đồng ý với phản hồi?</h3>
        <p class="field-hint">Nếu người bán chưa phản hồi hoặc bạn muốn GDTG xem xét, bạn có thể mở khiếu nại để đóng băng giao dịch và gửi bằng chứng.</p>
        <div class="inline-reason">
          <input type="text" maxlength="500" data-draft="dispute-reason" value="${esc(draftVal("dispute-reason"))}" placeholder="Mô tả vấn đề">
          <button class="btn btn-danger-soft" type="button" data-room-action="dispute">Mở khiếu nại</button>
        </div>
      </div>`);
    }
    if (!parts.length) return "";
    return `<div class="card timeline-card">
      <div class="card-head"><div><h3>Hủy &amp; tranh chấp</h3><p class="muted">Các lựa chọn cần cân nhắc kỹ</p></div></div>
      ${parts.join("")}
    </div>`;
  }

  function disputeEvidenceListHtml(dispute) {
    const evidence = dispute && Array.isArray(dispute.evidence) ? dispute.evidence : [];
    if (!evidence.length) return `<p class="field-hint" style="margin-top:10px">Chưa có bằng chứng nào được gửi. Hai bên có thể gửi nội dung và ảnh minh chứng bên dưới.</p>`;
    return `<div class="evidence-list">${evidence.map((ev) => {
      const images = Array.isArray(ev.images) ? ev.images : [];
      return `<div class="evidence-item">
        <div class="evidence-meta"><strong>${esc(roleLabel(ev.by))}</strong> <time datetime="${esc(ev.at)}">${esc(formatDateTime(ev.at))}</time></div>
        ${ev.text ? `<div class="delivery-text">${esc(ev.text)}</div>` : ""}
        ${images.length ? `<div class="image-grid">
          ${images.map((img) => {
            const src = safeImageSrc(img.data);
            return src ? `<button class="image-thumb" type="button" data-lightbox="${src}" aria-label="Xem ảnh bằng chứng"><img src="${src}" alt="Ảnh bằng chứng" loading="lazy"></button>` : "";
          }).join("")}
        </div>` : ""}
      </div>`;
    }).join("")}</div>`;
  }

  function disputeEvidenceFormHtml() {
    const previewHtml = evidenceImages.map((img, idx) => `
      <div class="attach-item">
        <img src="${safeImageSrc(img.dataUrl)}" alt="Ảnh bằng chứng xem trước">
        <button class="attach-remove" type="button" data-remove-evidence="${idx}" aria-label="Xóa ảnh bằng chứng">×</button>
        <span class="attach-meta">${Math.max(1, Math.round(img.bytes / 1024))}KB</span>
      </div>`).join("");
    return `<div class="detail-section evidence-form">
      <h3>Gửi bằng chứng của bạn</h3>
      <p class="field-hint">Cả hai bên đều có thể gửi bằng chứng nhiều lần. Nội dung và ảnh được lưu vào biên bản; ảnh tự nén dưới 180KB, tối đa 4 ảnh mỗi lần.</p>
      <div class="field">
        <label for="evidence-text">Nội dung bằng chứng</label>
        <textarea id="evidence-text" rows="3" maxlength="1000" data-draft="evidence-text" placeholder="Mô tả vấn đề, thông tin bàn giao, cam kết...">${esc(draftVal("evidence-text"))}</textarea>
      </div>
      ${previewHtml ? `<div class="attach-preview">${previewHtml}</div>` : ""}
      <div class="btn-row">
        <label class="btn btn-secondary file-btn">
          <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
          ${evidenceImages.length >= 4 ? "Đã đủ 4 ảnh" : "Thêm ảnh bằng chứng"}
          <input type="file" accept="image/png,image/jpeg,image/webp" multiple data-evidence-file ${evidenceImages.length >= 4 || imageBusy ? "disabled" : ""}>
        </label>
        <button class="btn btn-primary" type="button" data-room-action="submit_evidence" ${imageBusy ? "disabled" : ""}>Gửi bằng chứng</button>
      </div>
      <p class="field-hint" style="margin-top:8px">Bằng chứng đã gửi không sửa/xóa được và là một phần biên bản giao dịch.</p>
    </div>`;
  }

  function actionCardsHtml(room, role) {
    const status = room.status;
    const cards = [];
    const banner = (tone, icon, html) => `<div class="room-banner ${tone}"><span class="room-banner-icon" aria-hidden="true">${icon}</span><div>${html}</div></div>`;
    if (status === "waiting_peer") {
      cards.push(`<div class="card action-card action-card-primary">
        <div class="card-head">
          <div><h3>Mời đối tác vào phòng</h3><p>Bạn đang tạo phòng với vai trò ${esc(roleLabel(room.creatorRole || role))}. Gửi mã phòng hoặc link mời cho đối tác để họ vào phòng.</p></div>
          <span class="pill pill-warning">Chờ đối tác</span>
        </div>
        <div class="ledger"><div class="ledger-row is-total"><dt>Mã phòng</dt><i class="leader"></i><dd class="num" style="font-family:var(--font-mono);letter-spacing:.06em">${esc(room.code)}</dd></div></div>
        <div class="btn-row">
          <button class="btn btn-primary" type="button" data-copy="${esc(room.code)}">Sao chép mã phòng</button>
          <button class="btn btn-secondary" type="button" data-copy-link="${esc(room.code)}">Sao chép link mời</button>
        </div>
        <p class="field-hint" style="margin-top:10px">Đối tác vào bằng mã/link sẽ nhận vai trò còn trống (${esc(roleLabel(role === "buyer" ? "seller" : "buyer"))}). ${room.creatorRole === "buyer" ? "Sau khi đủ hai người, người bán sẽ nhập số tiền." : "Sau khi đủ hai người, bạn sẽ nhập số tiền để người mua xác nhận."}</p>
      </div>`);
    } else if (status === "awaiting_amount") {
      if (role === "seller") {
        const amountRaw = draftVal("amount-value", "");
        const amountDisplay = amountRaw ? numberFormat.format(Number(amountRaw)) : "";
        cards.push(`<div class="card action-card action-card-primary">
          <div class="card-head">
            <div><h3>Nhập số tiền giao dịch</h3><p>Chỉ người bán nhập số tiền. Người mua sẽ kiểm tra và xác nhận trước khi thanh toán.</p></div>
          </div>
          ${room.amountReviewReason ? banner("is-warn", "!", `<strong>Người mua yêu cầu chỉnh lại số tiền:</strong> ${esc(room.amountReviewReason)}`) : ""}
          <div class="field" style="margin-top:12px">
            <label for="set-amount-value">Số tiền (10.000đ – 10.000.000đ)</label>
            <input id="set-amount-value" type="text" inputmode="numeric" autocomplete="off" data-draft="amount-value" data-money="1" value="${esc(amountDisplay)}" placeholder="Ví dụ: 500.000">
          </div>
          <div class="field">
            <label for="set-amount-desc">Mô tả giao dịch (không bắt buộc)</label>
            <input id="set-amount-desc" type="text" maxlength="200" autocomplete="off" data-draft="amount-desc" value="${esc(draftVal("amount-desc", room.desc || ""))}" placeholder="Ví dụ: tài khoản game, thiết kế logo...">
          </div>
          <p class="field-hint" id="set-amount-hint">${room.amount ? `Số tiền trước đó: ${esc(formatVnd(room.amount))}. ` : ""}Phí dịch vụ được tính theo bảng phí và cộng vào số tiền người mua thanh toán.</p>
          <div class="btn-row">
            <button class="btn btn-primary" type="button" data-room-action="set_amount">Gửi số tiền cho người mua</button>
          </div>
        </div>`);
      } else {
        cards.push(`<div class="card action-card">
          <div class="card-head"><div><h3>Chờ người bán nhập số tiền</h3><p>Người bán đang chuẩn bị số tiền. Bạn sẽ nhận được cập nhật ngay khi họ gửi.</p></div><span class="pill pill-warning">Chờ số tiền</span></div>
          ${room.amountReviewReason ? banner("is-warn", "!", `<strong>Bạn đã yêu cầu chỉnh lại số tiền:</strong> ${esc(room.amountReviewReason)}`) : ""}
          <p class="field-hint" style="margin-top:10px">Chưa có khoản thanh toán nào được thực hiện. Chỉ sau khi bạn xác nhận số tiền thì phòng mới chuyển sang bước thanh toán.</p>
        </div>`);
      }
    } else if (status === "amount_review") {
      if (role === "buyer") {
        cards.push(`<div class="card action-card action-card-primary">
          <div class="card-head">
            <div><h3>Xác nhận số tiền</h3><p>Kiểm tra kỹ số tiền, phí dịch vụ và mô tả trước khi xác nhận. Sau khi xác nhận, số tiền sẽ bị khóa.</p></div>
            <span class="pill pill-warning">Chờ bạn xác nhận</span>
          </div>
          <div class="ledger">
            <div class="ledger-row"><dt>Giá trị giao dịch</dt><i class="leader"></i><dd class="num">${esc(formatVnd(room.amount))}</dd></div>
            <div class="ledger-row"><dt>Phí dịch vụ</dt><i class="leader"></i><dd class="num">${esc(formatVnd(room.fee))}</dd></div>
            <div class="ledger-row is-total"><dt>Tổng bạn thanh toán</dt><i class="leader"></i><dd class="num">${esc(formatVnd(room.total))}</dd></div>
          </div>
          ${room.desc ? `<p class="field-hint" style="margin-top:10px">Mô tả: ${esc(room.desc)}</p>` : ""}
          <div class="btn-row">
            <button class="btn btn-primary" type="button" data-room-action="confirm_amount">Xác nhận số tiền &amp; tiếp tục</button>
          </div>
          <div class="detail-section">
            <h3>Chưa đồng ý số tiền?</h3>
            <div class="inline-reason">
              <input type="text" maxlength="300" data-draft="amount-change-reason" value="${esc(draftVal("amount-change-reason"))}" placeholder="Lý do cần chỉnh lại số tiền">
              <button class="btn btn-secondary" type="button" data-room-action="request_amount_change">Yêu cầu chỉnh lại</button>
            </div>
            <p class="field-hint" style="margin-top:8px">Phòng sẽ quay lại bước người bán nhập số tiền. Số tiền chỉ được khóa sau khi bạn xác nhận.</p>
          </div>
        </div>`);
      } else {
        cards.push(`<div class="card action-card">
          <div class="card-head"><div><h3>Đã gửi số tiền — chờ người mua xác nhận</h3><p>Người mua đang kiểm tra số tiền ${esc(formatVnd(room.amount))} (tổng thanh toán ${esc(formatVnd(room.total))}).</p></div><span class="pill pill-warning">Chờ xác nhận</span></div>
          <p class="field-hint">Nếu người mua yêu cầu chỉnh lại, phòng sẽ quay lại bước nhập số tiền. Bạn có thể rút thỏa thuận giam account (nếu có) trước khi người mua xác nhận.</p>
        </div>`);
      }
    } else if (status === "awaiting_payment") {
      cards.push(`<div class="card action-card action-card-primary">
        <div class="card-head">
          <div><h3>Thanh toán ${esc(formatVnd(room.total))}</h3><p>Số tiền đã được khóa. Quét VietQR hoặc chuyển khoản đúng nội dung là mã phòng.</p></div>
          <span class="pill pill-warning">Chờ thanh toán</span>
        </div>
        ${paymentQrHtml(room)}
        <div class="btn-row">
          ${role === "buyer"
            ? room.paymentMode === "real"
              ? `<button class="btn btn-primary btn-lg" type="button" data-room-action="report_payment">Tôi đã chuyển khoản</button>`
              : `<button class="btn btn-primary btn-lg" type="button" data-room-action="pay">Xác nhận thanh toán (demo)</button>`
            : `<span class="field-hint">Đang chờ người mua thanh toán ${esc(formatVnd(room.total))}. Bạn chưa cần làm gì ở bước này.</span>`}
        </div>
        ${role === "buyer" ? `<p class="field-hint" style="margin-top:10px">${room.paymentMode === "real" ? "Sau khi chuyển khoản thành công, bấm nút trên để báo GDTG đối soát. Không tự hủy được sau khi đã báo chuyển khoản." : "Chế độ demo mô phỏng việc GDTG giữ tiền ngay sau một lần bấm. Không có giao dịch tiền thật nào diễn ra."}</p>` : ""}
      </div>`);
    } else if (status === "payment_reported") {
      cards.push(banner("is-warn", "…", `<strong>Đang chờ GDTG đối soát thanh toán.</strong> ${role === "buyer" ? "Bạn đã báo chuyển khoản " : "Người mua đã báo chuyển khoản "}${esc(formatVnd(room.total))}. Quản trị viên sẽ kiểm tra và xác nhận thủ công; hệ thống không tự động xác nhận và không tự hủy.`));
    } else if (status === "held") {
      if (role === "seller") {
        const previewHtml = deliveryImages.map((img, idx) => `
          <div class="attach-item">
            <img src="${safeImageSrc(img.dataUrl)}" alt="Ảnh bàn giao xem trước">
            <button class="attach-remove" type="button" data-remove-delivery="${idx}" aria-label="Xóa ảnh">×</button>
            <span class="attach-meta">${Math.max(1, Math.round(img.bytes / 1024))}KB</span>
          </div>`).join("");
        cards.push(`<div class="card action-card action-card-primary">
          <div class="card-head">
            <div><h3>Gửi bàn giao</h3><p>GDTG đang giữ ${esc(formatVnd(room.total))}. Gửi nội dung bàn giao và tối đa 4 ảnh minh chứng.</p></div>
            ${deadlineChip("delivery", room.deliveryDueAt, "Hạn bàn giao 24h")}
          </div>
          <div class="field">
            <label for="deliver-text">Nội dung bàn giao</label>
            <textarea id="deliver-text" rows="4" maxlength="2000" data-draft="deliver-text" placeholder="Thông tin tài khoản, ghi chú bàn giao, hướng dẫn...">${esc(draftVal("deliver-text"))}</textarea>
          </div>
          ${previewHtml ? `<div class="attach-preview">${previewHtml}</div>` : ""}
          <div class="btn-row">
            <label class="btn btn-secondary file-btn">
              <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
              ${deliveryImages.length >= 4 ? "Đã đủ 4 ảnh" : "Thêm ảnh (tối đa 4)"}
              <input type="file" accept="image/png,image/jpeg,image/webp" data-delivery-file ${deliveryImages.length >= 4 ? "disabled" : ""}>
            </label>
            <button class="btn btn-primary" type="button" data-room-action="deliver" ${imageBusy ? "disabled" : ""}>Gửi bàn giao</button>
          </div>
          <p class="field-hint" style="margin-top:8px">Ảnh được nén tự động dưới 180KB mỗi ảnh. Sau khi gửi, nội dung bàn giao sẽ hiện cho người mua kiểm tra. Nếu quá 24 giờ chưa bàn giao, người mua có thể yêu cầu admin can thiệp — hệ thống không tự động hoàn tiền.</p>
        </div>`);
      } else {
        const overdue = isPast(room.deliveryDueAt);
        cards.push(`<div class="card action-card action-card-primary">
          <div class="card-head">
            <div><h3>Chờ người bán bàn giao</h3><p>GDTG đang giữ ${esc(formatVnd(room.total))}. Khi người bán gửi bàn giao, bạn sẽ kiểm tra và xác nhận hoặc mở khiếu nại.</p></div>
            ${deadlineChip("delivery", room.deliveryDueAt, "Hạn bàn giao 24h")}
          </div>
          ${room.interventionRequestedAt
            ? banner("is-info", "i", `<strong>Đã gửi yêu cầu admin can thiệp lúc ${esc(formatDateTime(room.interventionRequestedAt))}.</strong> Quản trị viên sẽ xem xét thủ công; chưa có khoản tiền nào được tự động hoàn hay chuyển.`)
            : `<p class="field-hint">${overdue ? "Đã quá 24 giờ kể từ khi GDTG giữ tiền mà chưa có bàn giao. Bạn có thể yêu cầu admin can thiệp." : "Nút yêu cầu admin can thiệp sẽ mở khi quá 24 giờ bàn giao. Hết hạn không tự động hoàn tiền hay tự động hủy."}</p>
               <div class="btn-row">
                 <button class="btn btn-secondary" type="button" data-room-action="request_intervention" ${overdue ? "" : "disabled"}>Yêu cầu admin can thiệp</button>
               </div>`}
          <div class="btn-row">
            <button class="btn btn-secondary" type="button" data-room-action="request_cancel">Đề nghị hủy đơn</button>
          </div>
        </div>`);
      }
    } else if (status === "delivered") {
      cards.push(deliveryCardHtml(room));
      if (role === "buyer") {
        const hold = room.hold && room.hold.status === "agreed" ? room.hold : null;
        cards.push(`<div class="card action-card action-card-primary">
          <div class="card-head">
            <div><h3>Kiểm tra &amp; xác nhận</h3><p>Chỉ xác nhận khi bạn đã nhận đúng thứ đã thỏa thuận. Xác nhận sẽ chuyển giao dịch sang bước GDTG tất toán cho người bán.</p></div>
            ${deadlineChip("inspection", room.inspectionDueAt, "Hạn kiểm tra 24h")}
          </div>
          ${hold ? `<div class="hold-calc-box">
            <span>Giam account: <strong>${esc(String(hold.days))} ngày</strong></span>
            <span>Phí giam trừ người bán: <strong>${esc(formatVnd(hold.fee))}</strong></span>
            <span>Kết thúc dự kiến: <strong>${esc(formatDateTime(hold.endAt))}</strong></span>
          </div>
          <p class="field-hint" style="margin-top:8px">Bạn có thể xác nhận sớm; phí giam account ${esc(formatVnd(hold.fee))} vẫn được khấu trừ vào tiền người bán theo điều khoản đã thỏa thuận. Nếu quá thời hạn giam, người bán có thể gửi yêu cầu GDTG xét — hệ thống không tự động tất toán.</p>
          <div class="btn-row">${deadlineChip("holdEnd", hold.endAt, "Hết hạn giam")}</div>` : `<p class="field-hint">Nếu quá 24 giờ kiểm tra mà bạn chưa xác nhận, người bán có thể gửi yêu cầu GDTG xét. Hệ thống không tự động chuyển tiền cho người bán.</p>`}
          <div class="btn-row">
            <button class="btn btn-primary btn-lg" type="button" data-room-action="confirm">Xác nhận đã nhận hàng</button>
            <button class="btn btn-secondary" type="button" data-room-action="request_cancel">Đề nghị hủy đơn</button>
          </div>
        </div>`);
      } else {
        const hold = room.hold && room.hold.status === "agreed" && room.hold.startAt ? room.hold : null;
        const allowedAt = hold ? hold.endAt : room.inspectionDueAt;
        const canRelease = allowedAt && isPast(allowedAt);
        cards.push(`<div class="card action-card action-card-primary">
          <div class="card-head">
            <div><h3>Chờ người mua kiểm tra</h3><p>Người mua đang kiểm tra hàng bàn giao. Bạn có thể mở khiếu nại hoặc hoàn tiền trong lúc chờ.</p></div>
            ${deadlineChip(hold ? "holdEnd" : "inspection", allowedAt, hold ? "Hết hạn giam" : "Hạn kiểm tra 24h")}
          </div>
          ${room.releaseRequestedAt
            ? banner("is-info", "i", `<strong>Đã gửi yêu cầu GDTG xét lúc ${esc(formatDateTime(room.releaseRequestedAt))}.</strong> Quản trị viên sẽ đối soát thủ công; hệ thống không tự động chuyển tiền.`)
            : `<p class="field-hint">${hold
                ? `Thời gian giam account ${esc(String(hold.days))} ngày bắt đầu từ ${esc(formatDateTime(hold.startAt))}. Sau khi hết hạn (${esc(formatDateTime(hold.endAt))}), bạn có thể yêu cầu GDTG xét để tất toán ${esc(formatVnd((room.amount || 0) - hold.fee))}.`
                : "Sau khi quá 24 giờ kiểm tra, bạn có thể gửi yêu cầu GDTG xét. Hệ thống không tự động tất toán."}</p>
              <div class="btn-row">
                <button class="btn btn-secondary" type="button" data-room-action="request_release" ${canRelease ? "" : "disabled"}>Yêu cầu GDTG xét</button>
              </div>`}
        </div>`);
      }
    } else if (status === "completed") {
      const resolution = room.resolution && room.resolution.type === "split" ? room.resolution : null;
      const payout = room.payout || {};
      const refund = room.refund || null;
      if (resolution) {
        const payoutAmount = payout.amount != null ? payout.amount : resolution.sellerPayout;
        const refundAmount = refund && refund.amount != null ? refund.amount : resolution.buyerRefund;
        const payoutState = payout.status === "paid" ? "Đã chuyển" : payout.status === "pending" ? "Chờ chuyển" : "Chưa gửi thông tin nhận tiền";
        const refundState = refund ? (refund.status === "paid" ? "Đã hoàn" : "Chờ hoàn") : "Không có khoản hoàn";
        cards.push(`<div class="card action-card action-card-primary">
          <div class="card-head">
            <div><h3>Giao dịch đã phân xử</h3><p>Quản trị viên quyết định chia tiền lúc ${esc(formatDateTime(resolution.decidedAt))}.</p></div>
            <span class="pill pill-positive">Đã phân xử</span>
          </div>
          <div class="ledger">
            <div class="ledger-row"><dt>Người mua đã trả</dt><i class="leader"></i><dd class="num">${esc(formatVnd(room.total))}</dd></div>
            <div class="ledger-row"><dt>Hoàn cho người mua</dt><i class="leader"></i><dd class="num">${esc(formatVnd(resolution.buyerRefund))}</dd></div>
            <div class="ledger-row"><dt>Tất toán người bán</dt><i class="leader"></i><dd class="num">${esc(formatVnd(resolution.sellerPayout))}</dd></div>
            <div class="ledger-row is-total"><dt>GDTG giữ lại</dt><i class="leader"></i><dd class="num">${esc(formatVnd(resolution.platformRetained))}</dd></div>
          </div>
          ${resolution.note ? `<p class="field-hint" style="margin-top:10px">Lý do phân xử: ${esc(resolution.note)}</p>` : ""}
          <p class="field-hint" style="margin-top:10px">Hoàn tiền người mua: <strong>${esc(refundState)}</strong>${refund && refund.paidAt ? ` lúc ${esc(formatDateTime(refund.paidAt))}` : ""} · Tất toán người bán: <strong>${esc(payoutState)}</strong>${payout.paidAt ? ` lúc ${esc(formatDateTime(payout.paidAt))}` : ""}.</p>
          ${role === "buyer" && refund && refund.bank && refund.bank.accountNumber ? bankSummaryHtml({ ...refund.bank, bankName: refund.bank.bankName || refund.bank.bankBin, status: refund.status }) : ""}
          ${role === "seller" && payout.accountNumber ? bankSummaryHtml({ ...payout, bankName: payout.bankName || payout.bankBin, status: payout.status }) : ""}
          ${role === "buyer" && refund && refund.status === "pending" ? `<p class="field-hint" style="margin-top:10px">Gửi hoặc cập nhật thông tin nhận hoàn tiền bên dưới để GDTG chuyển khoản thủ công.</p>` : ""}
          ${role === "seller" && payoutAmount > 0 && payout.status !== "paid" ? `<p class="field-hint" style="margin-top:10px">Gửi hoặc cập nhật thông tin ngân hàng bên dưới để GDTG chuyển khoản thủ công.</p>` : ""}
        </div>`);
        if (role === "buyer" && refund && refund.status === "pending" && refundAmount > 0) cards.push(bankFormHtml("refund", room, role));
        if (role === "seller" && payoutAmount > 0 && payout.status !== "paid") cards.push(bankFormHtml("payout", room, role));
      } else {
        const payoutAmount = room.payout && room.payout.amount != null ? room.payout.amount : room.payoutAmount;
        cards.push(`<div class="card action-card action-card-primary">
          <div class="card-head">
            <div><h3>Giao dịch hoàn tất</h3><p>Người mua đã xác nhận lúc ${esc(formatDateTime(room.completedAt))}.</p></div>
            <span class="pill pill-positive">Hoàn tất</span>
          </div>
          <div class="ledger">
            <div class="ledger-row"><dt>Người mua đã trả</dt><i class="leader"></i><dd class="num">${esc(formatVnd(room.total))}</dd></div>
            ${room.hold && room.hold.status === "agreed" ? `<div class="ledger-row"><dt>Phí giam account (trừ người bán)</dt><i class="leader"></i><dd class="num">−${esc(formatVnd(room.hold.fee))}</dd></div>` : ""}
            <div class="ledger-row is-total"><dt>Người bán nhận</dt><i class="leader"></i><dd class="num">${esc(formatVnd(payoutAmount))}</dd></div>
          </div>
          <p class="field-hint" style="margin-top:10px">GDTG tất toán thủ công cho người bán. Trạng thái tất toán: <strong>${esc(payout.status === "paid" ? "Đã chuyển" : payout.status === "pending" ? "Chờ chuyển" : "Chưa gửi thông tin nhận tiền")}</strong>${payout.paidAt ? ` lúc ${esc(formatDateTime(payout.paidAt))}` : ""}.</p>
          ${role === "seller" && payout.accountNumber ? bankSummaryHtml({ ...payout, bankName: payout.bankName || payout.bankBin, status: payout.status }) : ""}
          ${role === "buyer" && payout.paidAt ? `<p class="field-hint" style="margin-top:6px">GDTG đã xác nhận chuyển tiền cho người bán lúc ${esc(formatDateTime(payout.paidAt))}.</p>` : ""}
          ${role === "seller" && payout.status !== "paid" ? `<p class="field-hint" style="margin-top:10px">Gửi hoặc cập nhật thông tin ngân hàng bên dưới để GDTG chuyển khoản thủ công.</p>` : ""}
        </div>`);
        if (role === "seller" && payout.status !== "paid") cards.push(bankFormHtml("payout", room, role));
      }
    } else if (status === "disputed") {
      const d = room.dispute || {};
      cards.push(`<div class="card action-card action-card-danger">
        <div class="card-head"><div><h3>Giao dịch đang khiếu nại</h3><p>Mở bởi ${esc(roleLabel(d.by))} lúc ${esc(formatDateTime(d.at))}</p></div><span class="pill pill-danger">Đang khiếu nại</span></div>
        <div class="delivery-text">${esc(d.reason || "Không ghi lý do")}</div>
        ${disputeEvidenceListHtml(d)}
        <p class="field-hint" style="margin-top:10px">Giao dịch tạm đóng băng để quản trị viên xem xét biên bản, ảnh bàn giao, bằng chứng và lịch sử trò chuyện. Quản trị viên có thể hoàn tiền, tất toán hoặc chia tiền thủ công; hệ thống không tự động xử lý.</p>
      </div>`);
      cards.push(`<div class="card action-card">${disputeEvidenceFormHtml()}</div>`);
    } else if (status === "cancel_requested") {
      const req = room.cancelRequest || {};
      if (role === "seller") {
        cards.push(`<div class="card action-card action-card-warn">
          <div class="card-head"><div><h3>Người mua đề nghị hủy</h3><p>Gửi lúc ${esc(formatDateTime(req.at))}</p></div><span class="pill pill-warning">Chờ bạn phản hồi</span></div>
          <div class="delivery-text">${esc(req.reason || "Không ghi lý do")}</div>
          <p class="field-hint" style="margin-top:10px">Nếu bạn đồng ý hủy, giao dịch chuyển sang hoàn tiền: người mua được hoàn toàn bộ ${esc(formatVnd(room.total))}, phí giam account không bị thu. Nếu từ chối, giao dịch tiếp tục ở trạng thái trước đó.</p>
          <div class="btn-row">
            <button class="btn btn-danger-soft" type="button" data-room-action="approve_cancel">Đồng ý hủy &amp; hoàn tiền</button>
            <button class="btn btn-secondary" type="button" data-room-action="reject_cancel">Từ chối hủy</button>
          </div>
        </div>`);
      } else {
        cards.push(`<div class="card action-card action-card-warn">
          <div class="card-head"><div><h3>Đã gửi đề nghị hủy</h3><p>Gửi lúc ${esc(formatDateTime(req.at))}</p></div><span class="pill pill-warning">Chờ người bán</span></div>
          <div class="delivery-text">${esc(req.reason || "Không ghi lý do")}</div>
          <p class="field-hint" style="margin-top:10px">Người bán có thể đồng ý hủy (GDTG hoàn toàn bộ ${esc(formatVnd(room.total))}) hoặc từ chối để giao dịch tiếp tục.</p>
        </div>`);
      }
    } else if (status === "cancelled") {
      const refund = room.refund;
      cards.push(`<div class="card action-card">
        <div class="card-head"><div><h3>Giao dịch đã hủy</h3><p>Hủy lúc ${esc(formatDateTime(room.cancelledAt))}</p></div><span class="pill pill-danger">Đã hủy</span></div>
        <div class="delivery-text">${esc(room.cancelReason || "Không ghi lý do")}</div>
        ${refund ? `<div class="ledger" style="margin-top:12px">
          <div class="ledger-row"><dt>Số tiền hoàn người mua</dt><i class="leader"></i><dd class="num">${esc(formatVnd(refund.amount))}</dd></div>
          <div class="ledger-row"><dt>Trạng thái hoàn tiền</dt><i class="leader"></i><dd class="num">${esc(refund.status === "paid" ? "Đã hoàn" : "Chờ hoàn")}</dd></div>
          ${refund.paidAt ? `<div class="ledger-row"><dt>Đã hoàn lúc</dt><i class="leader"></i><dd class="num">${esc(formatDateTime(refund.paidAt))}</dd></div>` : ""}
        </div>` : `<p class="field-hint" style="margin-top:10px">Chưa có khoản thanh toán nào được xác nhận nên không phát sinh hoàn tiền.</p>`}
        ${refund && refund.status === "paid" ? `<p class="field-hint" style="margin-top:10px">GDTG đã xác nhận hoàn tiền${refund.adminNote ? `: ${esc(refund.adminNote)}` : "."}</p>` : ""}
        ${refund && role === "buyer" && refund.status === "pending" && refund.bank ? bankSummaryHtml({ ...refund.bank, bankName: refund.bank.bankName || refund.bank.bankBin, status: refund.bank.status || "pending" }) + `<p class="field-hint" style="margin-top:8px">Bạn có thể cập nhật thông tin nhận hoàn tiền bên dưới cho đến khi GDTG xác nhận đã chuyển.</p>` : ""}
      </div>`);
      if (refund && role === "buyer" && refund.status === "pending") cards.push(bankFormHtml("refund", room, role));
    }
    if (room.status !== "held" && room.hold && room.hold.status === "agreed") {
      // Thẻ giao dịch đã hiển thị thông tin giam; không cần lặp lại.
    }
    return cards.join("");
  }

  function holdCardHtml(room, role) {
    const panel = holdPanelHtml(room, role);
    if (!panel) return "";
    const title = room.hold ? "Thỏa thuận giam account" : "Giam account có thời hạn";
    return `<div class="card action-card">
      <div class="card-head"><div><h3>${title}</h3><p>Tùy chọn — hai bên tự nguyện thỏa thuận trước khi thanh toán</p></div></div>
      ${panel}
    </div>`;
  }

  function ledgerCardHtml(room, role) {
    const hold = room.hold && room.hold.status === "agreed" ? room.hold : null;
    const net = room.amount != null ? Math.max(0, room.amount - (hold ? hold.fee : 0)) : null;
    const payConfirmed = room.payment && room.payment.confirmedAt;
    const payLabel = room.payment
      ? `${room.payment.mode === "real" ? "Thật" : "Demo"} · ${payConfirmed ? "đã xác nhận" : "chờ đối soát"}`
      : "Chưa thanh toán";
    return `<div class="card ledger-card">
      <div class="card-head">
        <div><p class="card-kicker">Tài chính</p><h3>Sổ giao dịch</h3></div>
        ${room.amountLocked ? `<span class="pill pill-positive">Số tiền đã khóa</span>` : room.amount ? `<span class="pill pill-warning">Chưa khóa</span>` : ""}
      </div>
      ${room.amount != null ? `<dl class="ledger">
        <div class="ledger-row"><dt>Giá trị giao dịch</dt><i class="leader"></i><dd class="num">${esc(formatVnd(room.amount))}</dd></div>
        <div class="ledger-row"><dt>Phí dịch vụ</dt><i class="leader"></i><dd class="num">${esc(formatVnd(room.fee))}</dd></div>
        <div class="ledger-row is-total"><dt>Người mua thanh toán</dt><i class="leader"></i><dd class="num">${esc(formatVnd(room.total))}</dd></div>
        ${hold ? `<div class="ledger-row is-muted"><dt>Phí giam (trừ người bán)</dt><i class="leader"></i><dd class="num">−${esc(formatVnd(hold.fee))}</dd></div>
        <div class="ledger-row"><dt>Người bán nhận dự kiến</dt><i class="leader"></i><dd class="num">${esc(formatVnd(net))}</dd></div>` : ""}
      </dl>` : `<p class="field-hint">Người bán chưa nhập số tiền. Phí dịch vụ và tổng thanh toán sẽ hiển thị sau khi có số tiền.</p>`}
      <div class="summary-bank">
        <div><span class="meta-label">Thanh toán</span> <strong>${esc(payLabel)}</strong></div>
        ${room.payout && room.payout.status ? `<div><span class="meta-label">Tất toán người bán</span> <strong>${esc(room.payout.status === "paid" ? "Đã chuyển" : room.payout.status === "pending" ? "Chờ chuyển" : "Chưa gửi thông tin")}</strong></div>` : ""}
        ${room.refund ? `<div><span class="meta-label">Hoàn tiền</span> <strong>${esc(room.refund.status === "paid" ? "Đã hoàn" : "Chờ hoàn")} · ${esc(formatVnd(room.refund.amount))}</strong></div>` : ""}
        ${room.heldAt ? `<div><span class="meta-label">Bắt đầu giữ tiền</span> <strong>${esc(formatDateTime(room.heldAt))}</strong></div>` : ""}
        ${room.deliveryDueAt && room.status === "held" ? `<div><span class="meta-label">Hạn bàn giao</span> <strong>${esc(formatDateTime(room.deliveryDueAt))}</strong></div>` : ""}
        ${room.deliveredAt ? `<div><span class="meta-label">Bàn giao lúc</span> <strong>${esc(formatDateTime(room.deliveredAt))}</strong></div>` : ""}
        ${room.hold && room.hold.status === "agreed" && room.hold.startAt ? `<div><span class="meta-label">Giam account</span> <strong>${esc(formatDateTime(room.hold.startAt))} → ${esc(formatDateTime(room.hold.endAt))}</strong></div>` : ""}
      </div>
    </div>`;
  }
  function peopleCardHtml(room, role) {
    const buyer = room.participants ? room.participants.buyer : null;
    const seller = room.participants ? room.participants.seller : null;
    const rows = ["buyer", "seller"].map((r) => {
      const p = r === "buyer" ? buyer : seller;
      const info = participantText(p, r === role);
      const initial = String(info.name || "?").trim().charAt(0).toUpperCase() || "?";
      return `<div class="summary-person">
        <div class="who">
          <span class="person-avatar" aria-hidden="true">${esc(initial)}</span>
          <div><div class="person-name">${esc(info.name)}</div><div class="person-role">${esc(roleLabel(r))}${r === role ? " · vai trò của bạn" : ""}</div></div>
        </div>
        <span class="person-state ${info.cls}">${esc(info.state)}</span>
      </div>`;
    }).join("");
    const partnerRole = role === "buyer" ? "seller" : "buyer";
    const partner = room.participants ? room.participants[partnerRole] : null;
    let absentNote = "";
    if (!partner) absentNote = "Đối tác vắng — chưa vào phòng. Gửi mã hoặc link mời để họ vào.";
    else if (partner.left) absentNote = "Đối tác đã rời phòng. Bạn vẫn giữ vai trò của mình; họ có thể vào lại bằng mã phòng hoặc tài khoản.";
    else if (!partner.online) absentNote = "Đối tác vắng — hiện không online. Tin nhắn và thao tác vẫn được lưu lại.";
    return `<div class="card timeline-card">
      <div class="card-head"><div><p class="card-kicker">Thành viên</p><h3>Hai bên giao dịch</h3></div></div>
      <div class="summary-people">${rows}</div>
      ${absentNote ? `<p class="field-hint" style="margin-top:12px">${esc(absentNote)}</p>` : ""}
      <div class="summary-bank" style="margin-top:14px">
        <div><span class="meta-label">Vai trò của bạn</span> <strong>${esc(roleLabel(role))}</strong></div>
        <div><span class="meta-label">Mã phòng</span> <strong style="font-family:var(--font-mono);letter-spacing:.05em">${esc(room.code)}</strong></div>
        <div><span class="meta-label">Tạo lúc</span> <strong>${esc(formatDateTime(room.createdAt))}</strong></div>
      </div>
    </div>`;
  }
  function timelineCardHtml(room) {
    const events = Array.isArray(room.events) ? room.events : [];
    return `<div class="card timeline-card">
      <div class="card-head">
        <div><p class="card-kicker">Nhật ký</p><h3>Diễn biến giao dịch</h3></div>
        <button class="btn btn-secondary btn-sm" type="button" data-open-transcript>Biên bản</button>
      </div>
      ${events.length ? `<ul class="timeline">
        ${events.map((e) => {
          const admin = e.actorRole === "admin";
          const sys = !e.actorRole;
          const actor = admin ? "Quản trị viên" : e.actorRole ? roleLabel(e.actorRole) : "";
          return `<li class="${admin ? "is-admin" : sys ? "is-system" : ""}">
            <time datetime="${esc(e.at)}">${esc(formatShort(e.at))}</time>
            ${actor ? `<span class="tl-actor">${esc(actor)}:</span> ` : ""}${esc(e.text)}
          </li>`;
        }).join("")}
      </ul>` : `<p class="timeline-empty">Chưa có diễn biến nào.</p>`}
      <p class="field-hint" style="margin-top:12px">Mọi thao tác quan trọng đều được ghi vào nhật ký và biên bản có mã kiểm tra SHA-256.</p>
    </div>`;
  }

  function chatEventHtml(e) {
    const admin = e.actorRole === "admin";
    return `<div class="chat-event${admin ? " is-admin" : ""}">
      <time datetime="${esc(e.at)}">${esc(formatShort(e.at))}</time>
      <span>${admin ? `<strong>Quản trị viên:</strong> ` : ""}${esc(e.text)}</span>
    </div>`;
  }
  function chatMessageHtml(m, role) {
    const mine = m.role === role;
    const src = m.image ? safeImageSrc(m.image.data) : "";
    const hasImage = Boolean(src);
    const roleName = roleLabel(m.role);
    const metaName = m.name ? `${roleName} · ${m.name}` : roleName;
    return `<div class="chat-msg${mine ? " is-mine" : ""}" data-msg-id="${esc(m.id)}">
      <div class="chat-meta"><strong>${esc(mine ? "Bạn" : metaName)}</strong><time datetime="${esc(m.at)}">${esc(formatTime(m.at))}</time></div>
      <div class="chat-bubble${hasImage ? " has-image" : ""}">
        ${hasImage ? `<img src="${src}" alt="Ảnh trong trò chuyện" data-lightbox="${src}" loading="lazy">` : ""}
        ${m.text ? `<p>${esc(m.text)}</p>` : ""}
      </div>
    </div>`;
  }
  function chatTimelineItems(room) {
    const items = [];
    (Array.isArray(room.events) ? room.events : []).forEach((e, i) => {
      items.push({ kind: "event", at: String(e.at || ""), order: i, data: e });
    });
    (Array.isArray(room.messages) ? room.messages : []).forEach((m, i) => {
      items.push({ kind: "message", at: String(m.at || ""), order: 10000 + i, data: m });
    });
    items.sort((a, b) => {
      const ta = Date.parse(a.at) || 0;
      const tb = Date.parse(b.at) || 0;
      return ta - tb || a.order - b.order;
    });
    return items;
  }
  function chatEntriesHtml(room, role) {
    const items = chatTimelineItems(room);
    if (!items.length) return `<p class="chat-empty">Chưa có tin nhắn hay diễn biến nào. Hãy gửi lời chào để bắt đầu trao đổi.</p>`;
    return items.map((it) => it.kind === "event" ? chatEventHtml(it.data) : chatMessageHtml(it.data, role)).join("");
  }
  function chatViewHtml(room, role) {
    const closed = room.status === "cancelled";
    const imgPreview = chatImage
      ? `<div class="attach-item">
          <img src="${safeImageSrc(chatImage.dataUrl)}" alt="Ảnh xem trước">
          <button class="attach-remove" type="button" data-remove-chat-image aria-label="Xóa ảnh">×</button>
          <span class="attach-meta">${Math.max(1, Math.round(chatImage.bytes / 1024))}KB</span>
        </div>`
      : "";
    return `<div class="card chat-card">
      <div class="chat-head">
        <div><h2>Trò chuyện trong phòng</h2><p class="muted">Tin nhắn và ảnh được lưu cùng biên bản giao dịch. Không trao đổi thông tin nhạy cảm ngoài nền tảng.</p></div>
        <span class="pill pill-soft">${esc(room.messages ? room.messages.length : 0)} tin nhắn</span>
      </div>
      <div class="chat-stream" id="chat-stream" aria-live="polite">${chatEntriesHtml(room, role)}</div>
      <div class="chat-composer">
        ${chatImage ? `<div class="attach-preview" id="chat-attach-preview">${imgPreview}</div>` : `<div class="attach-preview" id="chat-attach-preview" hidden></div>`}
        <div class="chat-input-row">
          <label class="icon-btn attach-btn" aria-label="Đính kèm 1 ảnh" title="Đính kèm 1 ảnh">
            <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m21 12-8.5 8.5a5 5 0 0 1-7-7L14 5a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3L15 8"/></svg>
            <input type="file" accept="image/png,image/jpeg,image/webp" data-chat-file ${closed || imageBusy ? "disabled" : ""}>
          </label>
          <input id="chat-input" type="text" maxlength="500" autocomplete="off" data-draft="chat-text" value="${esc(draftVal("chat-text"))}" placeholder="${closed ? "Phòng đã hủy — không thể gửi tin nhắn" : "Nhập tin nhắn..."}" ${closed ? "disabled" : ""}>
          <button class="btn btn-primary" type="button" data-room-action="send_chat" ${closed || imageBusy ? "disabled" : ""}>Gửi</button>
        </div>
        <p class="field-hint">${closed ? "Phòng đã hủy: bạn vẫn xem được lịch sử và tải biên bản." : "Tối đa 500 ký tự và 1 ảnh mỗi tin nhắn (ảnh tự nén dưới 180KB)."} Enter để gửi nhanh.</p>
      </div>
    </div>`;
  }

  function renderRoom() {
    const room = currentRoom;
    if (!room || !myRole) return;
    syncServerClock(room);
    const role = myRole;
    const app = $("#room-app");
    if (!app) return;
    const headerCode = $("#room-header-code");
    if (headerCode) headerCode.textContent = `Phòng ${room.code}`;
    const headerStatus = $("#room-header-status");
    if (headerStatus) {
      headerStatus.hidden = false;
      headerStatus.dataset.tone = statusTone(room.status) || "";
      const txt = $(".status-text", headerStatus);
      if (txt) txt.textContent = statusLabel(room.status);
    }
    const leaveBtn = $("#room-leave-btn");
    if (leaveBtn) leaveBtn.hidden = false;
    document.title = `Phòng ${room.code} — ${statusLabel(room.status)} — GDTG`;

    const active = document.activeElement;
    const activeDraft = active && active.dataset ? active.dataset.draft || "" : "";
    let caret = null;
    if (activeDraft && typeof active.selectionStart === "number") {
      try { caret = [active.selectionStart, active.selectionEnd]; } catch { caret = null; }
    }
    const oldStream = $("#chat-stream");
    const oldChatScroll = oldStream ? { top: oldStream.scrollTop, height: oldStream.scrollHeight, client: oldStream.clientHeight } : null;

    const flash = roomFlash
      ? `<div class="room-banner is-danger room-flash" role="alert"><span class="room-banner-icon" aria-hidden="true">!</span><div>${esc(roomFlash)}</div></div>`
      : "";
    const hero = `<section class="card room-hero">
      <div class="room-hero-top">
        <div>
          <div class="room-code-row">
            <span class="room-code-big">${esc(room.code)}</span>
            <button class="btn btn-secondary btn-sm" type="button" data-copy="${esc(room.code)}">Sao chép mã</button>
            <button class="btn btn-secondary btn-sm" type="button" data-copy-link="${esc(room.code)}">Sao chép link mời</button>
          </div>
          ${room.desc ? `<p class="room-desc">${esc(room.desc)}</p>` : `<p class="room-desc">Phòng giao dịch trung gian GDTG · ${esc(room.paymentMode === "real" ? "Thanh toán thật" : "Chế độ demo")}</p>`}
        </div>
        <div class="room-hero-meta">
          <span class="status status-lg" data-tone="${esc(statusTone(room.status) || "")}"><span class="status-dot" aria-hidden="true"></span><span class="status-text">${esc(statusLabel(room.status))}</span></span>
          <span class="pill pill-blue">Bạn là ${esc(roleLabel(role))}</span>
          ${room.amount != null ? `<span class="pill pill-dark">${esc(formatVnd(room.total))}</span>` : ""}
        </div>
      </div>
      <div class="room-hero-actions">
        <button class="btn btn-ghost btn-sm" type="button" data-open-transcript>Xem biên bản</button>
        <span class="spacer"></span>
        <span class="field-hint">${room.paymentMode === "real" ? "Thanh toán thật · GDTG đối soát thủ công" : "Chế độ demo · không phát sinh tiền thật"}</span>
      </div>
      ${progressHtml(room)}
    </section>`;

    const holdCard = ["amount_review", "awaiting_payment"].includes(room.status) ? holdCardHtml(room, role) : "";
    const transaction = `<div class="room-layout">
      <div class="room-primary">
        ${flash}
        ${actionCardsHtml(room, role)}
        ${holdCard}
      </div>
      <aside class="room-side">
        ${ledgerCardHtml(room, role)}
        ${peopleCardHtml(room, role)}
        ${timelineCardHtml(room)}
        ${optionsCardHtml(room, role)}
      </aside>
    </div>`;
    const chat = chatViewHtml(room, role);
    const tabs = `<div class="room-tabs" role="tablist" aria-label="Nội dung phòng">
      <button class="room-tab${roomTab === "transaction" ? " is-active" : ""}" type="button" role="tab" aria-selected="${roomTab === "transaction"}" data-room-tab="transaction">Giao dịch</button>
      <button class="room-tab${roomTab === "chat" ? " is-active" : ""}" type="button" role="tab" aria-selected="${roomTab === "chat"}" data-room-tab="chat">
        Trò chuyện <span class="tab-badge" id="tab-badge-chat" ${unreadChat > 0 ? "" : "hidden"}>${unreadChat > 99 ? "99+" : unreadChat}</span>
      </button>
    </div>`;
    app.innerHTML = `${hero}${tabs}
      <div id="room-tab-transaction" ${roomTab === "transaction" ? "" : "hidden"}>${transaction}</div>
      <div id="room-tab-chat" ${roomTab === "chat" ? "" : "hidden"}>${chat}</div>`;
    drawRoomQrs(room);
    // Khôi phục vị trí cuộn chat hợp lý.
    const stream = $("#chat-stream");
    if (stream) {
      const nearBottom = !oldChatScroll || (oldChatScroll.height - oldChatScroll.top - oldChatScroll.client <= 120);
      if (room.scroll || nearBottom) stream.scrollTop = stream.scrollHeight;
      else stream.scrollTop = oldChatScroll.top;
    }
    if (room.scroll) room.scroll = false;
    // Khôi phục focus khi bạn đang gõ dở.
    if (activeDraft) {
      const target = Array.from(app.querySelectorAll("[data-draft]")).find((el) => el.dataset.draft === activeDraft);
      if (target && !target.disabled && typeof target.focus === "function") {
        try {
          target.focus({ preventScroll: true });
          if (caret && typeof target.setSelectionRange === "function") target.setSelectionRange(caret[0], caret[1]);
        } catch { /* ignore */ }
      }
    }
  }

  function updateRoomTabBadge() {
    const badge = $("#tab-badge-chat");
    if (!badge) return;
    if (unreadChat > 0) {
      badge.hidden = false;
      badge.textContent = unreadChat > 99 ? "99+" : String(unreadChat);
    } else {
      badge.hidden = true;
      badge.textContent = "0";
    }
  }
  function appendChatNode(message) {
    const stream = $("#chat-stream");
    if (!stream || !message) return;
    if (message.id && stream.querySelector(`[data-msg-id="${String(message.id).replace(/"/g, "")}"]`)) return;
    const empty = $(".chat-empty", stream);
    if (empty) empty.remove();
    const maybeMine = message.role === myRole;
    alreadyRenderedChatIds.add(String(message.id || ""));
    stream.insertAdjacentHTML("beforeend", chatMessageHtml(message, myRole));
    if (maybeMine || (currentRoute && currentRoute.name === "room" && roomTab === "chat")) {
      const view = $("#room-tab-chat");
      if (view && !view.hidden) stream.scrollTop = stream.scrollHeight;
    }
    if (myRole) updateRoomTabBadge();
  }
  const alreadyRenderedChatIds = new Set();
  function switchRoomTab(tab) {
    roomTab = tab === "chat" ? "chat" : "transaction";
    if (roomTab === "chat") unreadChat = 0;
    $$("[data-room-tab]").forEach((btn) => {
      const active = btn.dataset.roomTab === roomTab;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", String(active));
    });
    const tx = $("#room-tab-transaction");
    const chat = $("#room-tab-chat");
    if (tx) tx.hidden = roomTab !== "transaction";
    if (chat) chat.hidden = roomTab !== "chat";
    updateRoomTabBadge();
    if (roomTab === "chat") {
      const stream = $("#chat-stream");
      if (stream && currentRoom && myRole) {
        stream.innerHTML = chatEntriesHtml(currentRoom, myRole);
        stream.scrollTop = stream.scrollHeight;
      }
      const input = $("#chat-input");
      if (input && !input.disabled) window.setTimeout(() => { try { input.focus({ preventScroll: true }); } catch { /* ignore */ } }, 30);
    }
  }

  function transcriptMetaHtml(t) {
    const r = t.room || {};
    const hold = t.hold;
    const kv = (label, value) => `<div class="kv"><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`;
    return `<div class="transcript-meta">
      ${kv("Mã phòng", r.code || "—")}
      ${kv("Trạng thái", r.statusLabel || r.status || "—")}
      ${kv("Giá trị giao dịch", r.amount != null ? formatVnd(r.amount) : "—")}
      ${kv("Phí dịch vụ", r.fee != null ? formatVnd(r.fee) : "—")}
      ${kv("Người mua thanh toán", r.total != null ? formatVnd(r.total) : "—")}
      ${kv("Thanh toán", t.payment ? `${t.payment.mode === "real" ? "Thật" : "Demo"} · ${t.payment.confirmedAt ? "đã xác nhận" : "chờ đối soát"}` : "Chưa thanh toán")}
      ${kv("Người mua", t.participants && t.participants.buyer ? (t.participants.buyer.name || "Khách") : "Chưa vào")}
      ${kv("Người bán", t.participants && t.participants.seller ? (t.participants.seller.name || "Khách") : "Chưa vào")}
      ${hold ? kv("Giam account", `${hold.days} ngày · phí ${formatVnd(hold.fee)} · ${hold.status === "agreed" ? "đã thỏa thuận" : "đề xuất"}`) : ""}
      ${hold && hold.confirmations ? kv("Xác nhận điều khoản giam", `Người mua: ${hold.confirmations.buyer ? formatDateTime(hold.confirmations.buyer) : "—"} · Người bán: ${hold.confirmations.seller ? formatDateTime(hold.confirmations.seller) : "—"}`) : ""}
      ${hold && hold.startAt ? kv("Thời gian giam", `Bắt đầu ${formatDateTime(hold.startAt)} · Kết thúc ${hold.endAt ? formatDateTime(hold.endAt) : "—"}`) : ""}
      ${t.delivery ? kv("Bàn giao", `${formatDateTime(t.delivery.at)} · ${(t.delivery.images || []).length} ảnh`) : ""}
      ${t.dispute ? kv("Khiếu nại", `${roleLabel(t.dispute.by)} · ${formatDateTime(t.dispute.at)}`) : ""}
      ${t.dispute && Array.isArray(t.dispute.evidence) ? kv("Bằng chứng khiếu nại", `${t.dispute.evidence.length} lượt gửi`) : ""}
      ${t.resolution ? kv("Phân xử", `Hoàn người mua ${formatVnd(t.resolution.buyerRefund)} · Tất toán người bán ${formatVnd(t.resolution.sellerPayout)} · GDTG giữ ${formatVnd(t.resolution.platformRetained)}`) : ""}
      ${t.resolution && t.resolution.note ? kv("Lý do phân xử", t.resolution.note) : ""}
      ${t.refund ? kv("Hoàn tiền", `${formatVnd(t.refund.amount)} · ${t.refund.status === "paid" ? "đã hoàn" : "chờ hoàn"}`) : ""}
      ${t.payout ? kv("Tất toán người bán", `${formatVnd(t.payout.amount)} · ${t.payout.status === "paid" ? "đã chuyển" : t.payout.status === "pending" ? "chờ chuyển" : "chưa gửi thông tin"}`) : ""}
      ${kv("Tạo lúc", formatDateTime(r.createdAt))}
      ${kv("Cập nhật", formatDateTime(r.updatedAt))}
    </div>
    <div class="checksum-box"><span>Mã kiểm tra SHA-256 của biên bản</span><code>${esc(t.checksum && t.checksum.value ? t.checksum.value : "—")}</code></div>`;
  }
  function transcriptTimelineText(t) {
    return (Array.isArray(t.timeline) ? t.timeline : []).map((e) => {
      const actor = e.actorRole === "admin" ? "Quản trị viên" : e.actorRole ? roleLabel(e.actorRole) : "";
      return `[${formatShort(e.at)}]${actor ? ` (${actor})` : ""} ${e.text}`;
    }).join("\n") || "Chưa có diễn biến.";
  }
  function transcriptMessagesText(t) {
    return (Array.isArray(t.messages) ? t.messages : []).map((m) => {
      const who = m.role === "buyer" ? "Người mua" : "Người bán";
      return `[${formatShort(m.at)}] ${who}${m.name ? ` (${m.name})` : ""}: ${m.text || ""}${m.image ? " [có ảnh]" : ""}`;
    }).join("\n") || "Chưa có tin nhắn.";
  }
  function transcriptEvidenceText(t) {
    const evidence = t.dispute && Array.isArray(t.dispute.evidence) ? t.dispute.evidence : [];
    if (!evidence.length) return "Không có bằng chứng nào được gửi.";
    return evidence.map((ev, idx) => {
      const images = Array.isArray(ev.images) ? ev.images : [];
      const lines = [`[${idx + 1}] ${formatShort(ev.at)} · ${roleLabel(ev.by)}: ${ev.text || "(không có nội dung chữ)"}`];
      for (const img of images) {
        lines.push(`    Ảnh ${img.mime || "image"} · ${Math.max(1, Math.round((img.bytes || 0) / 1024))}KB · SHA-256: ${img.sha256 || "—"}`);
      }
      return lines.join("\n");
    }).join("\n");
  }
  function transcriptResolutionText(t) {
    const rs = t.resolution;
    if (!rs) return "";
    if (rs.type === "split") {
      return `Chia tiền theo quyết định của quản trị viên lúc ${formatDateTime(rs.decidedAt)}${rs.decidedBy ? ` (${rs.decidedBy})` : ""}:\n` +
        `- Hoàn cho người mua: ${formatVnd(rs.buyerRefund)}\n` +
        `- Tất toán cho người bán: ${formatVnd(rs.sellerPayout)}\n` +
        `- GDTG giữ lại: ${formatVnd(rs.platformRetained)}\n` +
        `- Lý do: ${rs.note || "—"}`;
    }
    return `Quyết định phân xử: ${rs.type || "—"}${rs.note ? ` — ${rs.note}` : ""}`;
  }
  function transcriptBodyHtml(t) {
    const disputeEvidence = t.dispute && Array.isArray(t.dispute.evidence) && t.dispute.evidence.length
      ? `<div class="transcript-section"><h3>Bằng chứng khiếu nại</h3><pre>${esc(transcriptEvidenceText(t))}</pre></div>`
      : "";
    const resolution = t.resolution
      ? `<div class="transcript-section"><h3>Quyết định phân xử</h3><pre>${esc(transcriptResolutionText(t))}</pre></div>`
      : "";
    return `${transcriptMetaHtml(t)}
      ${resolution}
      ${disputeEvidence}
      <div class="transcript-section"><h3>Nhật ký hệ thống</h3><pre>${esc(transcriptTimelineText(t))}</pre></div>
      <div class="transcript-section"><h3>Trao đổi trong phòng</h3><pre>${esc(transcriptMessagesText(t))}</pre></div>
      <p class="field-hint" style="margin-top:12px">Mã SHA-256 được máy chủ tính trên nội dung biên bản. Tải bản .json để đối chiếu đầy đủ ảnh, mã băm từng ảnh và dữ liệu gốc.</p>`;
  }
  async function openTranscriptDialog() {
    const dialog = $("#dialog-transcript");
    const body = $("#transcript-body");
    if (!dialog || !body) return;
    if (!currentRoom || !myRole || !myToken) {
      toast("Chưa có phiên phòng để xem biên bản.", "error");
      return;
    }
    const code = currentRoom.code;
    body.innerHTML = `<p class="muted">Đang tải biên bản...</p>`;
    transcriptContext = { code, role: myRole, token: myToken, admin: false };
    openDialog(dialog);
    try {
      const data = await apiFetch(`/rooms/${code}/transcript?format=json&role=${encodeURIComponent(myRole)}&token=${encodeURIComponent(myToken)}`, { token: "" });
      transcriptContext.data = data;
      body.innerHTML = transcriptBodyHtml(data);
    } catch (error) {
      body.innerHTML = `<p class="field-error">${esc(error && error.message ? error.message : "Không tải được biên bản.")}</p>`;
    }
  }
  async function downloadTranscript(format) {
    if (!transcriptContext) return;
    const fmt = format === "txt" ? "txt" : "json";
    const ctx = transcriptContext;
    let url = `${API_BASE}/rooms/${encodeURIComponent(ctx.code)}/transcript?format=${fmt}`;
    const headers = {};
    if (ctx.admin) {
      headers.Authorization = `Bearer ${ctx.token || getAdminToken()}`;
    } else if (ctx.role && ctx.token) {
      url += `&role=${encodeURIComponent(ctx.role)}&token=${encodeURIComponent(ctx.token)}`;
    } else if (authToken) {
      headers.Authorization = `Bearer ${authToken}`;
    }
    try {
      const res = await fetch(url, { headers });
      if (!res.ok) {
        let msg = `Không tải được biên bản (${res.status}).`;
        try { const data = await res.json(); if (data && data.error) msg = data.error; } catch { /* ignore */ }
        throw new Error(msg);
      }
      const blob = await res.blob();
      const link = document.createElement("a");
      const objUrl = URL.createObjectURL(blob);
      link.href = objUrl;
      link.download = `gdtg-${ctx.code}-bientoan.${fmt}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objUrl), 1500);
      toast(`Đã tải biên bản .${fmt}.`, "success");
    } catch (error) {
      toast(error && error.message ? error.message : "Không tải được biên bản.", "error");
    }
  }

  async function confirmDialog(title, body, okText = "Xác nhận", danger = false) {
    return askConfirm({ title, body, okText, cancelText: "Hủy", danger });
  }

  async function performRoomAction(action) {
    if (!currentRoom || !myRole) return;
    if (!socketReady) {
      toast("Mất kết nối máy chủ. Vui lòng chờ kết nối lại.", "error");
      return;
    }
    const now = Date.now();
    if (now - lastActionAt < 450) return;
    const room = currentRoom;
    const role = myRole;
    const payload = {};
    const cleanAfter = [];
    let confirm = null;

    if (action === "set_amount") {
      const amount = Number(draftVal("amount-value", "").replace(/\D/g, ""));
      const desc = draftVal("amount-desc", room.desc || "").trim();
      if (!Number.isSafeInteger(amount) || amount < 10000 || amount > 10000000) {
        toast("Số tiền cần từ 10.000đ đến 10.000.000đ.", "error");
        const el = $("#set-amount-value");
        if (el) el.focus();
        return;
      }
      payload.amount = amount;
      payload.desc = desc;
      cleanAfter.push("amount-value");
    } else if (action === "request_amount_change") {
      const reason = draftVal("amount-change-reason", "").trim();
      if (!reason) {
        toast("Nhập lý do cần chỉnh lại số tiền.", "error");
        const el = $('[data-draft="amount-change-reason"]');
        if (el) el.focus();
        return;
      }
      payload.reason = reason;
      cleanAfter.push("amount-change-reason");
    } else if (action === "confirm_amount") {
      confirm = ["Xác nhận số tiền?", `Bạn xác nhận giá trị giao dịch ${formatVnd(room.amount)} (tổng thanh toán ${formatVnd(room.total)}). Sau khi xác nhận, số tiền sẽ bị khóa và không thể tự chỉnh sửa.`, "Xác nhận số tiền"];
    } else if (action === "hold_propose") {
      const days = Number(draftVal("hold-days", ""));
      const check = holdFeePreview(room, days);
      if (!check.valid) {
        toast(check.reason, "error");
        return;
      }
      payload.days = days;
    } else if (action === "hold_accept") {
      confirm = ["Đồng ý điều khoản giam account?", `Bạn đồng ý giam account ${room.hold ? room.hold.days : "?"} ngày với phí ${formatVnd(room.hold ? room.hold.fee : 0)} trừ vào tiền người bán nhận khi tất toán. Thời gian bắt đầu tính từ lúc người bán bàn giao.`, "Đồng ý điều khoản"];
    } else if (action === "hold_decline") {
      confirm = ["Từ chối đề xuất giam account?", "Đề xuất giam account sẽ bị hủy. Hai bên vẫn có thể thỏa thuận lại trước khi thanh toán.", "Từ chối", true];
    } else if (action === "hold_withdraw") {
      confirm = ["Rút thỏa thuận giam account?", "Thỏa thuận hoặc đề xuất giam account sẽ bị hủy. Chỉ thực hiện được trước khi thanh toán được xác nhận.", "Rút giam account", true];
    } else if (action === "pay") {
      confirm = ["Xác nhận thanh toán demo?", `Bạn xác nhận thanh toán ${formatVnd(room.total)} ở chế độ demo để GDTG bắt đầu giữ tiền. Đây chỉ là mô phỏng, không phát sinh giao dịch tiền thật.`, "Xác nhận thanh toán"];
    } else if (action === "report_payment") {
      confirm = ["Báo đã chuyển khoản?", `Bạn xác nhận đã chuyển đúng ${formatVnd(room.total)} với nội dung ${room.code}. Sau khi báo, bạn không thể tự hủy; GDTG sẽ đối soát thủ công.`, "Tôi đã chuyển khoản"];
    } else if (action === "deliver") {
      const text = draftVal("deliver-text", "").trim();
      if (!text && !deliveryImages.length) {
        toast("Nhập nội dung bàn giao hoặc thêm ít nhất 1 ảnh.", "error");
        const el = $("#deliver-text");
        if (el) el.focus();
        return;
      }
      if (text.length > 2000) { toast("Nội dung bàn giao tối đa 2000 ký tự.", "error"); return; }
      if (deliveryImages.length > 4) { toast("Chỉ gửi tối đa 4 ảnh bàn giao.", "error"); return; }
      payload.text = text;
      payload.images = deliveryImages.map((img) => img.dataUrl);
      confirm = ["Gửi bàn giao?", "Sau khi gửi, người mua sẽ thấy nội dung và ảnh bàn giao để kiểm tra. Bạn không thể sửa lại nội dung bàn giao đã gửi.", "Gửi bàn giao"];
      cleanAfter.push("deliver-text");
    } else if (action === "confirm") {
      const hold = room.hold && room.hold.status === "agreed" ? room.hold : null;
      confirm = ["Xác nhận đã nhận hàng?", `${hold ? `Bạn xác nhận hoàn tất giao dịch. Phí giam account ${formatVnd(hold.fee)} sẽ được khấu trừ vào tiền người bán; GDTG sẽ tất toán ${formatVnd(Math.max(0, (room.amount || 0) - hold.fee))} thủ công.` : "Bạn xác nhận đã nhận đúng thứ đã thỏa thuận. Giao dịch sẽ chuyển sang chờ GDTG tất toán cho người bán."}`, "Xác nhận hoàn tất"];
    } else if (action === "request_intervention") {
      confirm = ["Yêu cầu admin can thiệp?", "Bạn báo chưa được bàn giao sau 24 giờ. Quản trị viên sẽ xem xét thủ công; hệ thống không tự động hoàn tiền.", "Gửi yêu cầu"];
    } else if (action === "request_release") {
      confirm = ["Yêu cầu GDTG xét tất toán?", "Bạn yêu cầu GDTG xem xét chuyển tiền cho người bán. Quản trị viên sẽ đối soát thủ công; hệ thống không tự động chuyển tiền.", "Gửi yêu cầu"];
    } else if (action === "dispute") {
      const reason = draftVal("dispute-reason", "").trim();
      if (!reason) { toast("Mô tả vấn đề khi mở khiếu nại.", "error"); const el = $('[data-draft="dispute-reason"]'); if (el) el.focus(); return; }
      payload.reason = reason;
      cleanAfter.push("dispute-reason");
      confirm = ["Mở khiếu nại?", "Giao dịch sẽ tạm đóng băng để quản trị viên xem xét. Hãy ghi rõ vấn đề và chuẩn bị minh chứng trong phòng.", "Mở khiếu nại", true];
    } else if (action === "submit_evidence") {
      const text = draftVal("evidence-text", "").trim();
      if (!text && !evidenceImages.length) {
        toast("Nhập nội dung hoặc thêm ít nhất 1 ảnh bằng chứng.", "error");
        const el = $("#evidence-text");
        if (el) el.focus();
        return;
      }
      if (text.length > 1000) { toast("Nội dung bằng chứng tối đa 1000 ký tự.", "error"); return; }
      if (evidenceImages.length > 4) { toast("Chỉ gửi tối đa 4 ảnh bằng chứng mỗi lần.", "error"); return; }
      payload.text = text;
      payload.images = evidenceImages.map((img) => img.dataUrl);
      confirm = ["Gửi bằng chứng?", "Bằng chứng đã gửi sẽ được lưu vào biên bản giao dịch và không thể sửa hoặc xóa. Quản trị viên và đối tác sẽ xem được nội dung này.", "Gửi bằng chứng"];
      cleanAfter.push("evidence-text");
    } else if (action === "cancel") {
      payload.reason = draftVal("cancel-reason", "").trim();
      cleanAfter.push("cancel-reason");
      confirm = ["Hủy giao dịch?", "Chỉ hủy được khi chưa có thanh toán được xác nhận. Nếu đã có số tiền, giao dịch sẽ không thể hủy theo cách này.", "Hủy giao dịch", true];
    } else if (action === "request_cancel") {
      payload.reason = draftVal("cancel-request-reason", "").trim();
      if (!payload.reason) { toast("Nhập lý do đề nghị hủy.", "error"); const el = $('[data-draft="cancel-request-reason"]'); if (el) el.focus(); return; }
      cleanAfter.push("cancel-request-reason");
      confirm = ["Đề nghị hủy đơn?", "Người bán sẽ nhận được đề nghị và có thể đồng ý hoặc từ chối. Nếu đồng ý, toàn bộ tổng tiền bạn đã trả sẽ được hoàn.", "Gửi đề nghị hủy", true];
    } else if (action === "approve_cancel") {
      confirm = ["Đồng ý hủy & hoàn tiền?", `Bạn đồng ý hủy theo đề nghị của người mua. GDTG sẽ hoàn toàn bộ ${formatVnd(room.total)} cho người mua; phí giam account không bị thu.`, "Đồng ý hủy", true];
    } else if (action === "reject_cancel") {
      confirm = ["Từ chối hủy?", "Giao dịch sẽ tiếp tục ở trạng thái trước khi người mua đề nghị hủy.", "Từ chối hủy"];
    } else if (action === "refund_cancel") {
      payload.reason = draftVal("refund-cancel-reason", "").trim();
      cleanAfter.push("refund-cancel-reason");
      confirm = ["Hoàn tiền & hủy giao dịch?", `Bạn chủ động hoàn toàn bộ ${formatVnd(room.total)} cho người mua và rút khỏi giao dịch. Phí giam account không bị thu.`, "Hoàn tiền & hủy", true];
    } else if (action === "payout_submit" || action === "refund_submit") {
      const prefix = action === "payout_submit" ? "payout" : "refund";
      const bankBin = draftVal(`${prefix}-bank-bin`, "");
      const accountNumber = draftVal(`${prefix}-account-number`, "").replace(/\D/g, "");
      const accountName = draftVal(`${prefix}-account-name`, "").trim().toUpperCase();
      if (!bankBin) { toast("Chọn ngân hàng.", "error"); return; }
      if (!/^\d{4,24}$/.test(accountNumber)) { toast("Số tài khoản cần từ 4 đến 24 chữ số.", "error"); return; }
      if (accountName.length < 2 || accountName.length > 80) { toast("Nhập tên chủ tài khoản (2–80 ký tự).", "error"); return; }
      payload.bankBin = bankBin;
      payload.accountNumber = accountNumber;
      payload.accountName = accountName;
      setDraft(`${prefix}-account-name`, accountName);
      confirm = [action === "payout_submit" ? "Gửi thông tin nhận tiền?" : "Gửi thông tin nhận hoàn tiền?", `Xác nhận ${bankBin} · ${accountNumber} · ${accountName}. GDTG sẽ chuyển khoản thủ công theo thông tin này.`, "Gửi thông tin"];
    } else {
      return;
    }

    if (confirm) {
      const ok = await confirmDialog(confirm[0], confirm[1], confirm[2], Boolean(confirm[3]));
      if (!ok) return;
    }
    lastActionAt = Date.now();
    roomFlash = "";
    const sent = sendWs({ type: "action", action, ...payload });
    if (!sent) {
      toast("Chưa gửi được thao tác. Kiểm tra kết nối và thử lại.", "error");
      return;
    }
    if (action === "deliver") {
      deliveryImages = [];
      clearDrafts(["deliver-text"]);
      renderRoom();
    } else if (action === "submit_evidence") {
      evidenceImages = [];
      clearDrafts(["evidence-text"]);
      renderRoom();
    } else if (action === "hold_propose" || action === "set_amount") {
      for (const key of cleanAfter) delete drafts[key];
      renderRoom();
    } else if (cleanAfter.length) {
      for (const key of cleanAfter) delete drafts[key];
      renderRoom();
    }
  }

  function sendChat() {
    if (!currentRoom || !myRole) return;
    if (!socketReady) { toast("Mất kết nối máy chủ. Vui lòng chờ kết nối lại.", "error"); return; }
    const input = $("#chat-input");
    const text = String(input ? input.value : draftVal("chat-text", "")).trim();
    if (!text && !chatImage) { toast("Nhập nội dung tin nhắn hoặc đính kèm ảnh.", "error"); if (input) input.focus(); return; }
    if (text.length > 500) { toast("Tin nhắn tối đa 500 ký tự.", "error"); return; }
    const payload = { type: "chat", text };
    if (chatImage) payload.images = [chatImage.dataUrl];
    if (!sendWs(payload)) { toast("Chưa gửi được tin nhắn. Kiểm tra kết nối và thử lại.", "error"); return; }
    delete drafts["chat-text"];
    chatImage = null;
    if (input) input.value = "";
    roomFlash = "";
    renderRoom();
    const nextInput = $("#chat-input");
    if (nextInput && !nextInput.disabled) { try { nextInput.focus({ preventScroll: true }); } catch { /* ignore */ } }
  }

  function dataUrlBytes(dataUrl) {
    const base64 = String(dataUrl || "").split(",")[1] || "";
    return Math.max(1, Math.floor(base64.length * 3 / 4));
  }
  async function addDeliveryImage(file) {
    if (!file || imageBusy) return;
    if (deliveryImages.length >= 4) { toast("Chỉ được gửi tối đa 4 ảnh bàn giao.", "error"); return; }
    if (!/^image\/(png|jpeg|webp)$/i.test(file.type || "")) { toast("Chỉ nhận ảnh PNG, JPEG hoặc WEBP.", "error"); return; }
    imageBusy = true;
    toast("Đang nén ảnh...");
    try {
      const dataUrl = await compressImageFile(file);
      if (!/^data:image\/(png|jpeg|webp);base64,/i.test(dataUrl)) throw new Error("Ảnh nén không hợp lệ.");
      deliveryImages.push({ dataUrl, bytes: dataUrlBytes(dataUrl), name: file.name || "image" });
      if (deliveryImages.length > 4) deliveryImages = deliveryImages.slice(0, 4);
    } catch (error) {
      toast(error && error.message ? error.message : "Không xử lý được ảnh.", "error");
    } finally {
      imageBusy = false;
      renderRoom();
    }
  }
  async function addChatImage(file) {
    if (!file || imageBusy) return;
    if (!/^image\/(png|jpeg|webp)$/i.test(file.type || "")) { toast("Chỉ nhận ảnh PNG, JPEG hoặc WEBP.", "error"); return; }
    imageBusy = true;
    toast("Đang nén ảnh...");
    try {
      const dataUrl = await compressImageFile(file);
      if (!/^data:image\/(png|jpeg|webp);base64,/i.test(dataUrl)) throw new Error("Ảnh nén không hợp lệ.");
      chatImage = { dataUrl, bytes: dataUrlBytes(dataUrl), name: file.name || "image" };
    } catch (error) {
      toast(error && error.message ? error.message : "Không xử lý được ảnh.", "error");
    } finally {
      imageBusy = false;
      renderRoom();
    }
  }
  async function addEvidenceImage(files) {
    const list = Array.from(files || []).filter(Boolean);
    if (!list.length || imageBusy) return;
    if (evidenceImages.length >= 4) { toast("Chỉ được gửi tối đa 4 ảnh bằng chứng mỗi lần.", "error"); return; }
    imageBusy = true;
    toast("Đang nén ảnh...");
    try {
      for (const file of list) {
        if (evidenceImages.length >= 4) { toast("Chỉ được gửi tối đa 4 ảnh bằng chứng mỗi lần.", "error"); break; }
        if (!/^image\/(png|jpeg|webp)$/i.test(file.type || "")) { toast("Chỉ nhận ảnh PNG, JPEG hoặc WEBP.", "error"); continue; }
        const dataUrl = await compressImageFile(file);
        if (!/^data:image\/(png|jpeg|webp);base64,/i.test(dataUrl)) throw new Error("Ảnh nén không hợp lệ.");
        evidenceImages.push({ dataUrl, bytes: dataUrlBytes(dataUrl), name: file.name || "image" });
      }
    } catch (error) {
      toast(error && error.message ? error.message : "Không xử lý được ảnh.", "error");
    } finally {
      imageBusy = false;
      renderRoom();
    }
  }
  function updateAmountHint() {
    if (!currentRoom) return;
    const hint = $("#set-amount-hint");
    if (!hint) return;
    const amount = Number(draftVal("amount-value", "").replace(/\D/g, ""));
    const prev = currentRoom.amount ? `Số tiền trước đó: ${formatVnd(currentRoom.amount)}. ` : "";
    if (!amount) {
      hint.textContent = `${prev}Phí dịch vụ được tính theo bảng phí và cộng vào số tiền người mua thanh toán.`;
      return;
    }
    if (amount < 10000 || amount > 10000000) {
      hint.textContent = `${prev}Số tiền cần từ 10.000đ đến 10.000.000đ.`;
      return;
    }
    const fee = feeForAmount(amount);
    hint.textContent = `${prev}Phí dịch vụ: ${formatVnd(fee)} · Người mua thanh toán: ${formatVnd(amount + fee)}.`;
  }
  function updateHoldPreview() {
    if (!currentRoom) return;
    const input = $("#hold-days");
    const daysRaw = input ? input.value : draftVal("hold-days", "");
    const days = Number(daysRaw);
    const preview = holdFeePreview(currentRoom, days);
    const box = $("#hold-calc-preview");
    if (box) {
      box.innerHTML = `<span>Công thức: <strong>ceil(${esc(Number.isInteger(days) ? String(days) : "…")} / 7) × 3.000đ</strong></span>
        <span>Phí: <strong>${preview.fee ? esc(formatVnd(preview.fee)) : "—"}</strong></span>
        <span>Người bán nhận dự kiến: <strong>${esc(formatVnd((currentRoom.amount || 0) - preview.fee))}</strong></span>`;
    }
    const note = $("#hold-calc-note");
    if (note) note.textContent = preview.valid ? "Phí giam trừ vào tiền người bán, không cộng vào số tiền người mua trả. Phí phải nhỏ hơn giá trị giao dịch." : preview.reason;
    const btn = $('[data-room-action="hold_propose"]');
    if (btn) {
      btn.disabled = !preview.valid;
      btn.textContent = preview.valid ? `Đề xuất giam ${days} ngày` : "Đề xuất giam account";
    }
  }
  function saveDraftInput(el) {
    const key = el && el.dataset ? el.dataset.draft : "";
    if (!key) return;
    if (el.dataset.money === "1") {
      const digits = digitsOnly(el.value).slice(0, 10);
      setDraft(key, digits);
      const formatted = digits ? numberFormat.format(Number(digits)) : "";
      if (el.value !== formatted) el.value = formatted;
      updateAmountHint();
      return;
    }
    setDraft(key, el.value);
    if (key === "hold-days") updateHoldPreview();
    if (key === "admin-split-refund" || key === "admin-split-payout") updateAdminSplitPreview();
  }
  function updateAdminSplitPreview() {
    const el = $("#admin-split-preview");
    if (!el || !adminDetailData || !adminDetailData.room) return;
    const room = adminDetailData.room;
    const total = Number(room.total || 0);
    const buyerRefund = Number(digitsOnly(draftVal("admin-split-refund", "")) || 0);
    const sellerPayout = Number(digitsOnly(draftVal("admin-split-payout", "")) || 0);
    const retained = total - buyerRefund - sellerPayout;
    el.innerHTML = `Tổng người mua đã trả: <strong>${esc(formatVnd(total))}</strong> · GDTG giữ lại dự kiến: <strong>${retained >= 0 ? esc(formatVnd(retained)) : "Vượt tổng"}</strong>. Tổng hoàn + tất toán không được vượt quá tổng đã trả; nhập lý do vào ghi chú quản trị.`;
  }
  function initRoomInteractions() {
    document.addEventListener("input", (event) => {
      const el = event.target.closest && event.target.closest("[data-draft]");
      if (el) saveDraftInput(el);
    });
    document.addEventListener("change", (event) => {
      const target = event.target;
      if (!target || !target.matches) return;
      if (target.matches("[data-delivery-file]")) {
        const file = target.files && target.files[0];
        target.value = "";
        if (file) addDeliveryImage(file);
        return;
      }
      if (target.matches("[data-chat-file]")) {
        const file = target.files && target.files[0];
        target.value = "";
        if (file) addChatImage(file);
        return;
      }
      if (target.matches("[data-evidence-file]")) {
        const files = Array.from(target.files || []);
        target.value = "";
        if (files.length) addEvidenceImage(files);
        return;
      }
      if (target.matches("[data-draft]")) saveDraftInput(target);
    });
    document.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      const t = event.target;
      if (t && t.id === "chat-input") {
        event.preventDefault();
        sendChat();
      }
    });
    document.addEventListener("click", async (event) => {
      const target = event.target;
      if (!target || !target.closest) return;
      const copyBtn = target.closest("[data-copy]");
      if (copyBtn) {
        event.preventDefault();
        copyText(copyBtn.dataset.copy, "Đã sao chép.");
        return;
      }
      const copyLink = target.closest("[data-copy-link]");
      if (copyLink) {
        event.preventDefault();
        const code = normalizeCode(copyLink.dataset.copyLink);
        copyText(inviteUrl(code), "Đã sao chép link mời.");
        return;
      }
      const tabBtn = target.closest("[data-room-tab]");
      if (tabBtn) {
        switchRoomTab(tabBtn.dataset.roomTab);
        return;
      }
      const transcriptBtn = target.closest("[data-open-transcript]");
      if (transcriptBtn) {
        event.preventDefault();
        openTranscriptDialog();
        return;
      }
      const lightboxTrigger = target.closest("[data-lightbox]");
      if (lightboxTrigger) {
        const src = safeImageSrc(lightboxTrigger.dataset.lightbox);
        if (src) {
          const img = $("#lightbox-img");
          if (img) img.src = src;
          openDialog($("#dialog-lightbox"));
        }
        return;
      }
      const removeDelivery = target.closest("[data-remove-delivery]");
      if (removeDelivery) {
        const idx = Number(removeDelivery.dataset.removeDelivery);
        if (Number.isInteger(idx)) deliveryImages.splice(idx, 1);
        renderRoom();
        return;
      }
      const removeEvidence = target.closest("[data-remove-evidence]");
      if (removeEvidence) {
        const idx = Number(removeEvidence.dataset.removeEvidence);
        if (Number.isInteger(idx)) evidenceImages.splice(idx, 1);
        renderRoom();
        return;
      }
      const removeChat = target.closest("[data-remove-chat-image]");
      if (removeChat) {
        chatImage = null;
        renderRoom();
        return;
      }
      const actionBtn = target.closest("[data-room-action]");
      if (actionBtn) {
        if (actionBtn.disabled) return;
        const action = actionBtn.dataset.roomAction || "";
        if (action === "send_chat") sendChat();
        else performRoomAction(action);
      }
    });
    const dlJson = $("#transcript-download-json");
    if (dlJson) dlJson.addEventListener("click", () => downloadTranscript("json"));
    const dlTxt = $("#transcript-download-txt");
    if (dlTxt) dlTxt.addEventListener("click", () => downloadTranscript("txt"));
    window.setInterval(tickCountdowns, 1000);
  }

  /* ============================================================
     Quản trị: OTP riêng, tổng quan, chi tiết phòng, thao tác
     ============================================================ */
  const ADMIN_STATS = [
    { key: "payment", label: "Chờ đối soát thanh toán", tone: "is-alert" },
    { key: "dispute", label: "Đang khiếu nại", tone: "is-danger" },
    { key: "intervention", label: "Yêu cầu can thiệp", tone: "is-danger" },
    { key: "review", label: "Chờ duyệt tất toán", tone: "is-alert" },
    { key: "refund", label: "Hoàn tiền chờ xử lý", tone: "is-alert" },
    { key: "payout", label: "Tất toán chờ chuyển", tone: "is-alert" }
  ];
  const FLAG_LABELS = {
    payment: "Đối soát TT",
    dispute: "Khiếu nại",
    intervention: "Can thiệp",
    review: "Duyệt tất toán",
    refund: "Hoàn tiền",
    payout: "Tất toán"
  };
  let adminToken = "";
  let adminEmail = "";
  let adminRooms = [];
  let adminPaymentMode = "demo";
  let adminSelectedCode = "";
  let adminDetailData = null;
  let adminFilter = "all";
  let adminSearch = "";
  let adminActionBusy = false;
  let adminOverviewSeq = 0;
  let adminRoomSeq = 0;

  function loadAdminState() {
    try {
      adminToken = window.localStorage.getItem(ADMIN_TOKEN_KEY) || "";
      adminEmail = window.localStorage.getItem(ADMIN_EMAIL_KEY) || "";
    } catch { adminToken = ""; adminEmail = ""; }
  }
  function getAdminToken() {
    if (adminToken) return adminToken;
    try { return window.localStorage.getItem(ADMIN_TOKEN_KEY) || ""; } catch { return ""; }
  }
  function saveAdminSession(token, email) {
    adminToken = String(token || "");
    adminEmail = String(email || adminEmail || "");
    try {
      if (adminToken) {
        window.localStorage.setItem(ADMIN_TOKEN_KEY, adminToken);
        if (adminEmail) window.localStorage.setItem(ADMIN_EMAIL_KEY, adminEmail);
      } else {
        window.localStorage.removeItem(ADMIN_TOKEN_KEY);
      }
    } catch { /* ignore */ }
    updateAdminHeader();
  }
  function clearAdminSession() {
    adminToken = "";
    adminSelectedCode = "";
    adminDetailData = null;
    adminRooms = [];
    try {
      window.localStorage.removeItem(ADMIN_TOKEN_KEY);
      window.localStorage.removeItem(ADMIN_EMAIL_KEY);
    } catch { /* ignore */ }
    updateAdminHeader();
  }
  function updateAdminHeader() {
    const who = $("#admin-header-email");
    const logoutBtn = $("#admin-logout-btn");
    if (who) { who.hidden = !adminToken; who.textContent = adminToken ? (adminEmail || "Quản trị viên") : ""; }
    if (logoutBtn) logoutBtn.hidden = !adminToken;
  }

  function flagChipsHtml(summary) {
    const flags = (summary && summary.flags) || {};
    const tones = { payment: "", dispute: "is-danger", intervention: "is-danger", review: "is-info", refund: "", payout: "is-positive" };
    return Object.keys(FLAG_LABELS).filter((k) => flags[k]).map((k) =>
      `<span class="flag-chip ${tones[k] || ""}">${esc(FLAG_LABELS[k])}</span>`
    ).join("");
  }
  function adminFlagCount(key) {
    return adminRooms.filter((r) => r.flags && r.flags[key]).length;
  }
  function renderAdminStats() {
    const root = $("#admin-stats");
    if (!root) return;
    root.innerHTML = ADMIN_STATS.map((item) => {
      const count = adminFlagCount(item.key);
      const active = adminFilter === item.key;
      return `<button class="stat-card ${count > 0 ? item.tone : ""}${active ? " is-active" : ""}" type="button" data-admin-stat="${esc(item.key)}" aria-pressed="${active}">
        <span class="stat-label">${esc(item.label)}</span>
        <span class="stat-value">${count}</span>
      </button>`;
    }).join("");
  }
  function adminRoomMatches(room) {
    if (adminFilter !== "all" && !(room.flags && room.flags[adminFilter])) return false;
    const q = adminSearch.trim().toLowerCase();
    if (!q) return true;
    const hay = [
      room.code, room.desc, room.statusLabel, room.status,
      room.buyer && room.buyer.name, room.seller && room.seller.name
    ].filter(Boolean).join(" ").toLowerCase();
    return hay.includes(q) || String(room.code || "").toLowerCase().includes(q);
  }
  function renderAdminList() {
    const list = $("#admin-room-list");
    const empty = $("#admin-empty");
    if (!list) return;
    const rooms = adminRooms.filter(adminRoomMatches);
    if (empty) empty.hidden = rooms.length > 0;
    list.innerHTML = rooms.map((room) => {
      const chips = flagChipsHtml(room);
      const buyerName = room.buyer && room.buyer.name ? room.buyer.name : "—";
      const sellerName = room.seller && room.seller.name ? room.seller.name : "—";
      const amountText = room.amount != null ? formatVnd(room.amount) : "Chưa có số tiền";
      return `<button class="admin-room-card${adminSelectedCode === room.code ? " is-active" : ""}" type="button" data-admin-room="${esc(room.code)}">
        <div class="arc-top">
          <span class="arc-code">${esc(room.code)}</span>
          <span class="arc-amount">${esc(amountText)}</span>
        </div>
        ${room.desc ? `<div class="arc-desc">${esc(room.desc)}</div>` : ""}
        <div class="arc-meta">
          <span class="status" data-tone="${esc(statusTone(room.status) || "")}"><span class="status-dot" aria-hidden="true"></span><span class="status-text">${esc(room.statusLabel || statusLabel(room.status))}</span></span>
          <span>${esc(formatShort(room.updatedAt))}</span>
        </div>
        <div class="arc-meta"><span>${esc(buyerName)} → ${esc(sellerName)}</span><span>${room.messageCount || 0} tin nhắn</span></div>
        ${chips ? `<div class="flag-chips">${chips}</div>` : ""}
      </button>`;
    }).join("");
  }
  function renderAdminBits() {
    renderAdminStats();
    renderAdminList();
  }
  function showAdminLogin(message = "") {
    const login = $("#admin-login");
    const dash = $("#admin-dashboard");
    if (login) login.hidden = false;
    if (dash) dash.hidden = true;
    updateAdminHeader();
    showAdminSuccess("");
    showAdminError(message);
    const otpBlock = $("#admin-otp-block");
    if (otpBlock) otpBlock.hidden = true;
    const otpInput = $("#admin-otp");
    if (otpInput) otpInput.value = "";
    const emailInput = $("#admin-email");
    if (emailInput && !emailInput.value) emailInput.value = adminEmail || "";
    loadAuthConfig().then((config) => ensureCaptchaWidget($("#admin-captcha"), config)).catch(() => {});
  }
  function showAdminDashboard() {
    const login = $("#admin-login");
    const dash = $("#admin-dashboard");
    if (login) login.hidden = true;
    if (dash) dash.hidden = false;
    showAdminError("");
    updateAdminHeader();
  }
  function renderAdminEmptyDetail() {
    const detail = $("#admin-room-detail");
    if (!detail) return;
    detail.innerHTML = `<div class="empty-detail">
      <h2>Chọn một phòng</h2>
      <p class="muted">Thông tin chi tiết, biên bản và các thao tác quản trị sẽ hiện ở đây.</p>
    </div>`;
  }

  async function refreshAdminOverview(silent = false) {
    if (!adminToken) { showAdminLogin(); return; }
    const seq = ++adminOverviewSeq;
    const meta = $("#admin-meta");
    if (meta && !silent) meta.textContent = "Đang tải danh sách phòng...";
    try {
      const data = await apiFetch("/admin/overview", { token: adminToken });
      if (seq !== adminOverviewSeq) return;
      if (data.admin && data.admin.email) {
        adminEmail = data.admin.email;
        try { window.localStorage.setItem(ADMIN_EMAIL_KEY, adminEmail); } catch { /* ignore */ }
      }
      adminRooms = Array.isArray(data.rooms) ? data.rooms : [];
      adminPaymentMode = data.config && data.config.paymentMode ? data.config.paymentMode : "demo";
      updateAdminHeader();
      const modeEl = $("#admin-mode");
      if (modeEl) modeEl.textContent = `Chế độ: ${adminPaymentMode}`;
      if (meta) {
        meta.textContent = `Cập nhật lúc ${formatTime(data.serverNow)} · ${adminRooms.length} phòng · Quản trị: ${adminEmail || "—"}${data.config && data.config.adminEmailsConfigured === 0 ? " · Chưa cấu hình ADMIN_EMAILS" : ""}`;
      }
      // Đồng bộ bộ lọc với lựa chọn hiện tại.
      const filterEl = $("#admin-filter");
      if (filterEl && filterEl.value !== adminFilter) filterEl.value = adminFilter;
      renderAdminBits();
      if (adminSelectedCode) {
        const stillExists = adminRooms.some((r) => r.code === adminSelectedCode);
        if (stillExists) {
          try { await openAdminRoom(adminSelectedCode, true); } catch { /* lỗi sẽ hiện ở chi tiết */ }
        } else {
          adminSelectedCode = "";
          adminDetailData = null;
          renderAdminEmptyDetail();
        }
      } else {
        renderAdminEmptyDetail();
      }
      checkAdminFlagsToast();
    } catch (error) {
      if (error && (error.status === 401 || error.status === 403)) {
        clearAdminSession();
        showAdminLogin("Phiên quản trị đã hết hạn hoặc không hợp lệ. Hãy đăng nhập lại bằng OTP.");
        return;
      }
      if (meta) meta.textContent = error && error.message ? error.message : "Không tải được danh sách phòng.";
      if (!silent) toast(error && error.message ? error.message : "Không tải được danh sách phòng.", "error");
    }
  }
  let adminAlertsSeen = "";
  function checkAdminFlagsToast() {
    const counts = ADMIN_STATS.map((s) => `${s.key}:${adminFlagCount(s.key)}`).join("|");
    if (adminAlertsSeen === counts) return;
    const isFirst = !adminAlertsSeen;
    adminAlertsSeen = counts;
    if (isFirst) return;
    const urgent = adminRooms.reduce((n, r) => n + (r.flags && (r.flags.payment || r.flags.dispute || r.flags.intervention || r.flags.refund || r.flags.review || r.flags.payout) ? 1 : 0), 0);
    if (urgent > 0) { /* giữ im lặng khi tự động làm mới để không spam */ }
  }

  function adminKv(label, value) {
    return `<div class="kv"><span>${esc(label)}</span><span class="kv-value">${value}</span></div>`;
  }
  function adminDetailHtml(data) {
    const room = data.room || {};
    const summary = data.summary || {};
    const transcript = data.transcript || {};
    const flags = summary.flags || {};
    const buyer = room.participants ? room.participants.buyer : null;
    const seller = room.participants ? room.participants.seller : null;
    const hold = room.hold;
    const delivery = room.delivery;
    const refund = room.refund;
    const payout = room.payout;
    const payment = room.payment;
    const status = room.status;
    const participantLabel = (p) => p ? `${p.name || "Khách"}${p.left ? " (đã rời)" : p.online ? " (online)" : " (vắng)"}` : "Chưa vào";
    const overview = `<div class="kv-grid">
      ${adminKv("Trạng thái", esc(summary.statusLabel || statusLabel(status)))}
      ${adminKv("Vai trò tạo phòng", esc(roleLabel(room.creatorRole)))}
      ${adminKv("Giá trị giao dịch", room.amount != null ? esc(formatVnd(room.amount)) : "—")}
      ${adminKv("Phí dịch vụ", room.fee != null ? esc(formatVnd(room.fee)) : "—")}
      ${adminKv("Tổng người mua trả", room.total != null ? esc(formatVnd(room.total)) : "—")}
      ${adminKv("Chế độ thanh toán", esc(room.paymentMode || adminPaymentMode))}
      ${adminKv("Người mua", esc(participantLabel(buyer)))}
      ${adminKv("Người bán", esc(participantLabel(seller)))}
      ${adminKv("Mô tả", esc(room.desc || "—"))}
      ${adminKv("Tạo / cập nhật", `${esc(formatDateTime(room.createdAt))} · ${esc(formatDateTime(room.updatedAt))}`)}
      ${adminKv("Thanh toán", payment ? `${esc(payment.mode === "real" ? "Thật" : "Demo")} · ${payment.confirmedAt ? `xác nhận ${esc(formatDateTime(payment.confirmedAt))}` : `báo lúc ${esc(formatDateTime(payment.reportedAt))}`}` : "Chưa thanh toán")}
      ${adminKv("Giữ tiền lúc", room.heldAt ? esc(formatDateTime(room.heldAt)) : "—")}
      ${adminKv("Hạn bàn giao", room.deliveryDueAt ? esc(formatDateTime(room.deliveryDueAt)) : "—")}
      ${adminKv("Bàn giao lúc", room.deliveredAt ? esc(formatDateTime(room.deliveredAt)) : "—")}
      ${adminKv("Hạn kiểm tra", room.inspectionDueAt ? esc(formatDateTime(room.inspectionDueAt)) : "—")}
      ${adminKv("Yêu cầu can thiệp", room.interventionRequestedAt ? esc(formatDateTime(room.interventionRequestedAt)) : "—")}
      ${adminKv("Yêu cầu tất toán", room.releaseRequestedAt ? esc(formatDateTime(room.releaseRequestedAt)) : "—")}
      ${adminKv("Hoàn tất / hủy", room.completedAt ? `Hoàn tất ${esc(formatDateTime(room.completedAt))}` : room.cancelledAt ? `Hủy ${esc(formatDateTime(room.cancelledAt))}` : "—")}
    </div>`;
    const holdSection = hold ? `<div class="detail-section"><h3>Giam account</h3><div class="kv-grid">
      ${adminKv("Trạng thái", esc(hold.status === "agreed" ? "Đã thỏa thuận" : "Đang đề xuất"))}
      ${adminKv("Số ngày", esc(String(hold.days || "—")))}
      ${adminKv("Phí (trừ người bán)", esc(formatVnd(hold.fee)))}
      ${adminKv("Đề xuất bởi", esc(roleLabel(hold.proposedBy)))}
      ${adminKv("Bắt đầu", hold.startAt ? esc(formatDateTime(hold.startAt)) : "Chưa bàn giao")}
      ${adminKv("Kết thúc dự kiến", hold.endAt ? esc(formatDateTime(hold.endAt)) : "—")}
      ${adminKv("Kết thúc thực tế", hold.endedAt ? `${esc(formatDateTime(hold.endedAt))} · ${esc(hold.endedReason || "")}` : "—")}
      ${adminKv("Xác nhận", esc(["buyer", "seller"].filter((r) => hold.confirmations && hold.confirmations[r]).map(roleLabel).join(", ") || "—"))}
    </div></div>` : "";
    const deliverySection = delivery ? `<div class="detail-section"><h3>Bàn giao</h3>
      <div class="kv-grid">${adminKv("Thời điểm", esc(formatDateTime(delivery.at)))}
      ${adminKv("Số ảnh", `${(delivery.images || []).length} ảnh (đã lưu riêng, có SHA-256)${summary.deliverySubmitted === false ? " · cờ chưa bàn giao" : ""}`)}</div>
      ${delivery.text ? `<div class="delivery-text" style="margin-top:8px">${esc(delivery.text)}</div>` : ""}
      ${(delivery.images || []).length ? `<div class="image-grid">
        ${delivery.images.map((img) => {
          const src = safeImageSrc(img.data);
          return src ? `<button class="image-thumb" type="button" data-lightbox="${src}" aria-label="Xem ảnh bàn giao"><img src="${src}" alt="Ảnh bàn giao" loading="lazy"></button>` : "";
        }).join("")}
      </div>` : ""}
    </div>` : "";
    const refundSection = refund ? `<div class="detail-section"><h3>Hoàn tiền người mua</h3><div class="kv-grid">
      ${adminKv("Số tiền", esc(formatVnd(refund.amount)))}
      ${adminKv("Trạng thái", esc(refund.status === "paid" ? "Đã hoàn" : "Chờ hoàn"))}
      ${adminKv("Lý do", esc(refund.reason || "—"))}
      ${adminKv("Đã hoàn lúc", refund.paidAt ? esc(formatDateTime(refund.paidAt)) : "—")}
      ${adminKv("Người xác nhận", esc(refund.paidBy || "—"))}
      ${adminKv("Ghi chú", esc(refund.adminNote || "—"))}
    </div>
    ${refund.bank ? `<div style="margin-top:8px">${bankSummaryHtml({ ...refund.bank, bankName: refund.bank.bankName || refund.bank.bankBin, status: refund.status })}</div>` : `<p class="field-hint" style="margin-top:8px">Người mua chưa gửi thông tin nhận hoàn tiền.</p>`}
    </div>` : "";
    const payoutSection = payout ? `<div class="detail-section"><h3>Tất toán người bán</h3><div class="kv-grid">
      ${adminKv("Số tiền", esc(formatVnd(payout.amount != null ? payout.amount : room.payoutAmount)))}
      ${adminKv("Trạng thái", esc(payout.status === "paid" ? "Đã chuyển" : payout.status === "pending" ? "Chờ chuyển" : "Chưa gửi thông tin"))}
      ${adminKv("Đã chuyển lúc", payout.paidAt ? esc(formatDateTime(payout.paidAt)) : "—")}
      ${adminKv("Người xác nhận", esc(payout.paidBy || "—"))}
      ${adminKv("Ghi chú", esc(payout.adminNote || "—"))}
    </div>
    ${payout.accountNumber ? `<div style="margin-top:8px">${bankSummaryHtml({ ...payout, bankName: payout.bankName || payout.bankBin, status: payout.status })}</div>` : `<p class="field-hint" style="margin-top:8px">Người bán chưa gửi thông tin nhận tiền.</p>`}
    </div>` : "";
    const disputeEvidence = room.dispute && Array.isArray(room.dispute.evidence) ? room.dispute.evidence : [];
    const disputeSection = room.dispute ? `<div class="detail-section"><h3>Khiếu nại</h3><div class="kv-grid">
      ${adminKv("Mở bởi", esc(roleLabel(room.dispute.by)))}
      ${adminKv("Thời điểm", esc(formatDateTime(room.dispute.at)))}
      ${adminKv("Lý do", esc(room.dispute.reason || "Không ghi lý do"))}
      ${adminKv("Bằng chứng", `${disputeEvidence.length} lượt gửi`)}
    </div>
    ${disputeEvidence.length ? `<div class="evidence-list">${disputeEvidence.map((ev) => {
      const images = Array.isArray(ev.images) ? ev.images : [];
      return `<div class="evidence-item">
        <div class="evidence-meta"><strong>${esc(roleLabel(ev.by))}</strong> <time datetime="${esc(ev.at)}">${esc(formatDateTime(ev.at))}</time></div>
        ${ev.text ? `<div class="delivery-text">${esc(ev.text)}</div>` : ""}
        ${images.length ? `<div class="image-grid">
          ${images.map((img) => {
            const src = safeImageSrc(img.data);
            return src ? `<button class="image-thumb" type="button" data-lightbox="${src}" aria-label="Xem ảnh bằng chứng"><img src="${src}" alt="Ảnh bằng chứng" loading="lazy"></button>` : "";
          }).join("")}
        </div>` : ""}
        ${images.length ? `<p class="field-hint">${images.map((img, i) => `Ảnh ${i + 1}: <code class="mono">${esc(String(img.sha256 || "").slice(0, 16))}…</code>`).join(" · ")}</p>` : ""}
      </div>`;
    }).join("")}</div>` : `<p class="field-hint" style="margin-top:8px">Chưa có bằng chứng nào được gửi.</p>`}
    </div>` : "";
    const resolution = room.resolution;
    const resolutionSection = resolution ? `<div class="detail-section"><h3>Quyết định phân xử</h3><div class="kv-grid">
      ${adminKv("Loại", resolution.type === "split" ? "Chia tiền" : esc(resolution.type || "—"))}
      ${adminKv("Hoàn người mua", esc(formatVnd(resolution.buyerRefund)))}
      ${adminKv("Tất toán người bán", esc(formatVnd(resolution.sellerPayout)))}
      ${adminKv("GDTG giữ lại", esc(formatVnd(resolution.platformRetained)))}
      ${adminKv("Người quyết định", esc(resolution.decidedBy || "—"))}
      ${adminKv("Thời điểm", resolution.decidedAt ? esc(formatDateTime(resolution.decidedAt)) : "—")}
      ${adminKv("Lý do", esc(resolution.note || "—"))}
    </div></div>` : "";
    const cancelSection = (room.cancelRequest || room.cancelReason) ? `<div class="detail-section"><h3>Đề nghị hủy / lý do hủy</h3><div class="kv-grid">
      ${room.cancelRequest ? adminKv("Đề nghị hủy", `${esc(roleLabel(room.cancelRequest.by))} · ${esc(formatDateTime(room.cancelRequest.at))} · ${esc(room.cancelRequest.reason || "không ghi lý do")}`) : ""}
      ${room.cancelReason ? adminKv("Lý do hủy", esc(room.cancelReason)) : ""}
    </div></div>` : "";

    const canConfirm = status === "payment_reported";
    const canRelease = status === "disputed" || (status === "delivered" && Boolean(room.releaseRequestedAt));
    const canSplit = status === "disputed" && !resolution;
    const canRefund = ["payment_reported", "held", "delivered", "disputed", "cancel_requested"].includes(status);
    const canMarkRefund = Boolean(refund && refund.status === "pending" && refund.bank && refund.bank.accountNumber);
    const canMarkPayout = Boolean(status === "completed" && payout && payout.status !== "paid" && payout.accountNumber);
    const canDismiss = Boolean(room.interventionRequestedAt || room.releaseRequestedAt);
    const noteVal = draftVal("admin-note", "");
    const splitRefundVal = draftVal("admin-split-refund", "");
    const splitPayoutVal = draftVal("admin-split-payout", "");
    const splitRefundNum = splitRefundVal ? Number(splitRefundVal) : 0;
    const splitPayoutNum = splitPayoutVal ? Number(splitPayoutVal) : 0;
    const splitRetained = room.total != null ? Math.max(0, Number(room.total) - (Number.isFinite(splitRefundNum) ? splitRefundNum : 0) - (Number.isFinite(splitPayoutNum) ? splitPayoutNum : 0)) : 0;
    const actionsHtml = `<div class="detail-section"><h3>Thao tác quản trị</h3>
      <div class="admin-actions">
        <div class="admin-action-group">
          <label class="admin-note-label" for="admin-note">Ghi chú quản trị (lưu vào nhật ký phòng, tối đa 500 ký tự)</label>
          <textarea id="admin-note" rows="2" maxlength="500" data-draft="admin-note" placeholder="Ghi chú hoặc lý do xử lý...">${esc(noteVal)}</textarea>
          <p class="field-hint" style="margin-top:6px">Ghi chú được dùng làm lý do khi hoàn tiền và đính kèm vào nhật ký biên bản. Bắt buộc với “Thêm ghi chú”.</p>
        </div>
        <div class="admin-action-group">
          <h4>Đối soát thanh toán</h4>
          <div class="btn-row">
            <button class="btn btn-primary btn-sm" type="button" data-admin-action="confirm_payment" ${canConfirm ? "" : "disabled"}>Xác nhận đã nhận tiền</button>
            <button class="btn btn-secondary btn-sm" type="button" data-admin-action="reject_payment" ${canConfirm ? "" : "disabled"}>Chưa thấy thanh toán — trả về chờ trả</button>
          </div>
          <p class="field-hint" style="margin-top:8px">${canConfirm ? "Phòng đang chờ đối soát. Xác nhận sẽ chuyển phòng sang trạng thái GDTG giữ tiền và mở hạn bàn giao 24 giờ." : "Chỉ mở khi phòng ở trạng thái “Đang đối soát thanh toán” (chế độ thật)."}</p>
        </div>
        <div class="admin-action-group">
          <h4>Tất toán người bán</h4>
          <div class="btn-row">
            <button class="btn btn-primary btn-sm" type="button" data-admin-action="release_funds" ${canRelease ? "" : "disabled"}>Tất toán cho người bán</button>
            <button class="btn btn-secondary btn-sm" type="button" data-admin-action="mark_payout_paid" ${canMarkPayout ? "" : "disabled"}>Xác nhận đã chuyển tiền</button>
          </div>
          <p class="field-hint" style="margin-top:8px">${canRelease ? "Được phép khi đã bàn giao và người bán gửi yêu cầu, hoặc đang khiếu nại. Phí giam account (nếu có) được khấu trừ." : "Tất toán thủ công: chỉ mở khi đã bàn giao + có yêu cầu của người bán, hoặc đang khiếu nại."} ${canMarkPayout ? "" : "Xác nhận chuyển tiền cần phòng hoàn tất và người bán đã gửi thông tin tài khoản."}</p>
        </div>
        <div class="admin-action-group">
          <h4>Chia tiền khiếu nại</h4>
          <div class="field-row">
            <div class="field">
              <label for="admin-split-refund">Hoàn cho người mua (đ)</label>
              <input id="admin-split-refund" type="text" inputmode="numeric" autocomplete="off" data-draft="admin-split-refund" value="${esc(splitRefundVal)}" placeholder="0" ${canSplit ? "" : "disabled"}>
            </div>
            <div class="field">
              <label for="admin-split-payout">Tất toán người bán (đ)</label>
              <input id="admin-split-payout" type="text" inputmode="numeric" autocomplete="off" data-draft="admin-split-payout" value="${esc(splitPayoutVal)}" placeholder="0" ${canSplit ? "" : "disabled"}>
            </div>
          </div>
          <p class="field-hint" style="margin-top:6px" id="admin-split-preview">Tổng người mua đã trả: <strong>${room.total != null ? esc(formatVnd(room.total)) : "—"}</strong> · GDTG giữ lại dự kiến: <strong>${esc(formatVnd(splitRetained))}</strong>. Tổng hoàn + tất toán không được vượt quá tổng đã trả; nhập lý do vào ghi chú quản trị.</p>
          <div class="btn-row">
            <button class="btn btn-primary btn-sm" type="button" data-admin-action="split_dispute" ${canSplit ? "" : "disabled"}>Quyết định chia tiền</button>
          </div>
          <p class="field-hint" style="margin-top:8px">${canSplit ? "Chỉ áp dụng khi phòng đang khiếu nại. Hệ thống tạo khoản hoàn cho người mua và khoản tất toán cho người bán theo số đã nhập; cả hai được chuyển thủ công." : resolution ? "Phòng đã có quyết định phân xử." : "Chỉ mở khi phòng đang khiếu nại."}</p>
        </div>
        <div class="admin-action-group">
          <h4>Hoàn tiền người mua</h4>
          <div class="btn-row">
            <button class="btn btn-danger-soft btn-sm" type="button" data-admin-action="refund_buyer" ${canRefund ? "" : "disabled"}>Quyết định hoàn tiền</button>
            <button class="btn btn-secondary btn-sm" type="button" data-admin-action="mark_refund_paid" ${canMarkRefund ? "" : "disabled"}>Xác nhận đã hoàn tiền</button>
          </div>
          <p class="field-hint" style="margin-top:8px">${canRefund ? "Hoàn toàn bộ tổng người mua đã trả, không thu phí giam account. Ghi chú phía trên được dùng làm lý do hoàn tiền." : "Quyết định hoàn tiền mở khi giao dịch đã báo thanh toán, đang giữ tiền, đã bàn giao, khiếu nại hoặc chờ phản hồi hủy."} ${canMarkRefund ? "" : "Xác nhận đã hoàn tiền cần khoản hoàn đang chờ và người mua đã gửi thông tin ngân hàng."}</p>
        </div>
        <div class="admin-action-group">
          <h4>Yêu cầu &amp; ghi chú</h4>
          <div class="btn-row">
            <button class="btn btn-secondary btn-sm" type="button" data-admin-action="dismiss_flag" ${canDismiss ? "" : "disabled"}>Đã xem xét yêu cầu</button>
            <button class="btn btn-secondary btn-sm" type="button" data-admin-action="add_note">Thêm ghi chú</button>
          </div>
          <p class="field-hint" style="margin-top:8px">${canDismiss ? "Xóa cờ yêu cầu can thiệp / yêu cầu tất toán đang chờ và ghi nhận vào nhật ký." : "Chưa có yêu cầu can thiệp hoặc yêu cầu tất toán nào đang chờ."}</p>
        </div>
      </div>
    </div>`;

    const transcriptSection = `<div class="detail-section">
      <h3>Biên bản &amp; mã kiểm tra</h3>
      <div class="checksum-box"><span>SHA-256 biên bản</span><code>${esc(transcript.checksum && transcript.checksum.value ? transcript.checksum.value : "—")}</code></div>
      <pre class="admin-transcript-pre">${esc(transcriptTimelineText(transcript))}</pre>
      <div class="admin-transcript-actions">
        <button class="btn btn-secondary btn-sm" type="button" data-admin-transcript-open>Mở biên bản đầy đủ</button>
        <button class="btn btn-secondary btn-sm" type="button" data-admin-download-json>Tải .json</button>
        <button class="btn btn-secondary btn-sm" type="button" data-admin-download-txt>Tải .txt</button>
      </div>
    </div>`;
    const events = Array.isArray(room.events) ? room.events.slice().reverse() : [];
    const timelineSection = `<div class="detail-section"><h3>Nhật ký gần đây (${events.length})</h3>
      ${events.length ? `<ul class="admin-timeline">${events.map((e) =>
        `<li class="${e.actorRole === "admin" ? "is-admin" : ""}"><time>${esc(formatDateTime(e.at))}${e.actorRole ? ` · ${esc(e.actorRole === "admin" ? "Quản trị" : roleLabel(e.actorRole))}` : ""}</time>${esc(e.text)}</li>`
      ).join("")}</ul>` : `<p class="field-hint">Chưa có diễn biến.</p>`}
    </div>`;

    return `<div class="detail-head">
      <div>
        <h2>${esc(room.code)}</h2>
        <p>${esc(room.desc || "Không có mô tả")}</p>
        <div class="flag-chips" style="margin-top:8px">${flagChipsHtml(summary)}</div>
      </div>
      <div class="detail-head-right">
        <span class="status status-lg" data-tone="${esc(statusTone(status) || "")}"><span class="status-dot" aria-hidden="true"></span><span class="status-text">${esc(summary.statusLabel || statusLabel(status))}</span></span>
        ${room.amount != null ? `<strong>${esc(formatVnd(room.total))}</strong>` : ""}
        <span class="field-hint">${esc(formatShort(room.updatedAt))}</span>
      </div>
    </div>
    <div class="detail-section"><h3>Tổng quan</h3>${overview}</div>
    ${holdSection}${deliverySection}${disputeSection}${resolutionSection}${cancelSection}${refundSection}${payoutSection}
    ${actionsHtml}
    ${transcriptSection}
    ${timelineSection}`;
  }
  function renderAdminDetail(data) {
    const detail = $("#admin-room-detail");
    if (!detail) return;
    detail.innerHTML = adminDetailHtml(data);
  }

  async function openAdminRoom(codeRaw, silent = false) {
    const code = normalizeCode(codeRaw);
    if (code.length !== 8 || !adminToken) return;
    adminSelectedCode = code;
    const seq = ++adminRoomSeq;
    renderAdminList();
    const detail = $("#admin-room-detail");
    if (detail && !adminDetailData) {
      detail.innerHTML = `<div class="empty-detail"><div class="spinner" aria-hidden="true"></div><h2>Đang tải phòng ${esc(code)}</h2><p class="muted">Đang lấy chi tiết và biên bản...</p></div>`;
    }
    try {
      const data = await apiFetch(`/admin/room?code=${encodeURIComponent(code)}`, { token: adminToken });
      if (seq !== adminRoomSeq || adminSelectedCode !== code) return;
      adminDetailData = data;
      if (data.admin && data.admin.email) {
        adminEmail = data.admin.email;
        updateAdminHeader();
      }
      if (data.summary) {
        const idx = adminRooms.findIndex((r) => r.code === code);
        if (idx >= 0) adminRooms[idx] = data.summary;
        else adminRooms.unshift(data.summary);
        renderAdminBits();
      }
      renderAdminDetail(data);
    } catch (error) {
      if (error && (error.status === 401 || error.status === 403)) {
        clearAdminSession();
        showAdminLogin("Phiên quản trị đã hết hạn hoặc không hợp lệ. Hãy đăng nhập lại bằng OTP.");
        return;
      }
      if (seq !== adminRoomSeq) return;
      if (detail) {
        detail.innerHTML = `<div class="empty-detail"><h2>Không tải được phòng</h2><p class="muted">${esc(error && error.message ? error.message : "Lỗi không xác định.")}</p></div>`;
      }
      if (!silent) toast(error && error.message ? error.message : "Không tải được chi tiết phòng.", "error");
    }
  }

  async function runAdminAction(action) {
    if (!adminToken || !adminSelectedCode) return;
    if (adminActionBusy) return;
    if (Date.now() - lastActionAt < 450) return;
    const code = adminSelectedCode;
    const note = draftVal("admin-note", "").trim();
    if (action === "add_note" && !note) {
      showAdminError("Nhập nội dung ghi chú trước khi thêm.");
      const el = $("#admin-note");
      if (el) el.focus();
      toast("Nhập nội dung ghi chú.", "error");
      return;
    }
    showAdminError("");
    let extraBody = {};
    let handledConfirm = false;
    if (action === "split_dispute") {
      const room = adminDetailData && adminDetailData.room ? adminDetailData.room : null;
      if (!room) return;
      if (!note) {
        showAdminError("Nhập lý do phân xử vào ghi chú quản trị trước khi chia tiền.");
        const el = $("#admin-note");
        if (el) el.focus();
        toast("Nhập lý do phân xử vào ghi chú quản trị.", "error");
        return;
      }
      const buyerRefund = Number(digitsOnly(draftVal("admin-split-refund", "")));
      const sellerPayout = Number(digitsOnly(draftVal("admin-split-payout", "")));
      if (!Number.isSafeInteger(buyerRefund) || buyerRefund < 0 || buyerRefund > Number(room.total || 0)) {
        showAdminError(`Số tiền hoàn cho người mua phải từ 0 đến ${formatVnd(room.total || 0)}.`);
        toast("Số tiền hoàn cho người mua không hợp lệ.", "error");
        return;
      }
      if (!Number.isSafeInteger(sellerPayout) || sellerPayout < 0 || sellerPayout > Number(room.amount || 0)) {
        showAdminError(`Số tiền tất toán cho người bán phải từ 0 đến ${formatVnd(room.amount || 0)}.`);
        toast("Số tiền tất toán cho người bán không hợp lệ.", "error");
        return;
      }
      if (buyerRefund <= 0 && sellerPayout <= 0) {
        showAdminError("Cần chia ít nhất một khoản tiền cho một bên.");
        toast("Cần chia ít nhất một khoản tiền cho một bên.", "error");
        return;
      }
      if (buyerRefund + sellerPayout > Number(room.total || 0)) {
        showAdminError("Tổng tiền hoàn người mua và tất toán người bán không được vượt quá tổng người mua đã trả.");
        toast("Tổng chia vượt quá tổng người mua đã trả.", "error");
        return;
      }
      const platformRetained = Number(room.total || 0) - buyerRefund - sellerPayout;
      const ok = await confirmDialog(
        "Quyết định chia tiền?",
        `Hoàn ${formatVnd(buyerRefund)} cho người mua, tất toán ${formatVnd(sellerPayout)} cho người bán, GDTG giữ lại ${formatVnd(platformRetained)}. Hệ thống tạo các khoản chờ chuyển thủ công và đóng giao dịch.`,
        "Chia tiền",
        true
      );
      if (!ok) return;
      extraBody = { buyerRefund, sellerPayout };
      handledConfirm = true;
    }
    const confirmations = {
      confirm_payment: ["Xác nhận đã nhận thanh toán?", `Xác nhận GDTG đã nhận đủ thanh toán cho phòng ${code}. Phòng sẽ chuyển sang trạng thái giữ tiền và bắt đầu hạn bàn giao 24 giờ.`, "Xác nhận thanh toán"],
      reject_payment: ["Chưa thấy thanh toán?", `Trả phòng ${code} về trạng thái chờ thanh toán để người mua kiểm tra lại.`, "Trả về chờ thanh toán", true],
      release_funds: ["Tất toán cho người bán?", `Xác nhận quyết định tất toán cho người bán phòng ${code}. Nếu có thỏa thuận giam account, phí giam sẽ được khấu trừ. Sau đó cần chuyển khoản thủ công và xác nhận đã chuyển.`, "Tất toán"],
      refund_buyer: ["Quyết định hoàn tiền?", `Hoàn toàn bộ tổng tiền cho người mua phòng ${code}. Giao dịch chuyển sang đã hủy và chờ người mua gửi thông tin nhận hoàn tiền.`, "Hoàn tiền", true],
      mark_refund_paid: ["Xác nhận đã hoàn tiền?", `Xác nhận GDTG đã chuyển khoản hoàn tiền cho người mua phòng ${code}.`, "Đã hoàn tiền"],
      mark_payout_paid: ["Xác nhận đã chuyển tiền?", `Xác nhận GDTG đã chuyển khoản tất toán cho người bán phòng ${code}.`, "Đã chuyển tiền"],
      dismiss_flag: ["Đánh dấu đã xem xét yêu cầu?", `Xóa yêu cầu can thiệp / yêu cầu tất toán đang chờ của phòng ${code} và ghi chú vào nhật ký.`, "Đã xem xét"],
      add_note: null
    };
    if (!handledConfirm && Object.prototype.hasOwnProperty.call(confirmations, action)) {
      const cfg = confirmations[action];
      if (cfg) {
        const ok = await confirmDialog(cfg[0], cfg[1], cfg[2], Boolean(cfg[3]));
        if (!ok) return;
      }
    }
    adminActionBusy = true;
    lastActionAt = Date.now();
    const buttons = $$("[data-admin-action]");
    buttons.forEach((b) => { b.disabled = true; });
    try {
      const data = await apiFetch("/admin/action", {
        method: "POST", token: adminToken,
        body: { action, code, note: note || undefined, ...extraBody }
      });
      adminDetailData = data;
      delete drafts["admin-note"];
      if (action === "split_dispute") {
        delete drafts["admin-split-refund"];
        delete drafts["admin-split-payout"];
      }
      if (data.summary) {
        const idx = adminRooms.findIndex((r) => r.code === code);
        if (idx >= 0) adminRooms[idx] = data.summary;
        else adminRooms.unshift(data.summary);
      }
      adminActionBusy = false;
      renderAdminBits();
      renderAdminDetail(data);
      toast("Đã thực hiện thao tác quản trị và ghi vào nhật ký phòng.", "success");
    } catch (error) {
      adminActionBusy = false;
      if (error && (error.status === 401 || error.status === 403)) {
        clearAdminSession();
        showAdminLogin("Phiên quản trị đã hết hạn hoặc không hợp lệ. Hãy đăng nhập lại bằng OTP.");
        return;
      }
      toast(error && error.message ? error.message : "Thao tác quản trị thất bại.", "error");
      if (adminDetailData) renderAdminDetail(adminDetailData);
    }
  }

  function openAdminTranscriptDialog() {
    if (!adminDetailData || !adminDetailData.transcript) { toast("Chưa có biên bản để xem.", "error"); return; }
    const dialog = $("#dialog-transcript");
    const body = $("#transcript-body");
    if (!dialog || !body) return;
    const code = adminDetailData.room ? adminDetailData.room.code : adminSelectedCode;
    transcriptContext = { code, admin: true, token: adminToken, data: adminDetailData.transcript };
    body.innerHTML = transcriptBodyHtml(adminDetailData.transcript);
    openDialog(dialog);
  }

  async function adminSendOtp() {
    const emailInput = $("#admin-email");
    const email = (emailInput ? emailInput.value : "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      showAdminError("Nhập email quản trị hợp lệ trước khi gửi mã.");
      if (emailInput) emailInput.focus();
      return;
    }
    const btn = $("#admin-send-otp");
    const previous = btn ? btn.textContent : "";
    if (btn) { btn.disabled = true; btn.textContent = "Đang gửi mã..."; }
    showAdminError("");
    showAdminSuccess("");
    try {
      const config = await loadAuthConfig();
      await ensureCaptchaWidget($("#admin-captcha"), config);
      const data = await apiFetch("/auth/otp/request", {
        method: "POST", token: "",
        body: { email, purpose: "admin", turnstileToken: getCaptchaToken($("#admin-captcha")) || undefined }
      });
      adminEmail = email;
      try { window.localStorage.setItem(ADMIN_EMAIL_KEY, email); } catch { /* ignore */ }
      showAdminSuccess(data.message || "Đã gửi mã xác minh 6 số tới Gmail quản trị.");
      const block = $("#admin-otp-block");
      if (block) block.hidden = false;
      const otpInput = $("#admin-otp");
      if (otpInput) { otpInput.value = ""; window.setTimeout(() => { try { otpInput.focus(); } catch { /* ignore */ } }, 30); }
    } catch (error) {
      showAdminError(error && error.message ? error.message : "Không gửi được mã xác minh.");
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = previous || "Gửi mã OTP tới Gmail"; }
      resetCaptcha($("#admin-captcha"));
    }
  }
  async function adminVerifyOtp(event) {
    if (event) event.preventDefault();
    showAdminError("");
    showAdminSuccess("");
    const email = ($("#admin-email") ? $("#admin-email").value : "").trim().toLowerCase();
    const code = digitsOnly($("#admin-otp") ? $("#admin-otp").value : "").slice(0, 6);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      showAdminError("Email quản trị không hợp lệ.");
      return;
    }
    if (!/^\d{6}$/.test(code)) {
      showAdminError("Nhập mã xác minh 6 số đã gửi tới Gmail quản trị.");
      const otp = $("#admin-otp");
      if (otp) otp.focus();
      return;
    }
    const btn = $("#admin-verify-btn");
    const previous = btn ? btn.textContent : "";
    if (btn) { btn.disabled = true; btn.textContent = "Đang xác minh..."; }
    try {
      const data = await apiFetch("/auth/otp/verify", {
        method: "POST", token: "",
        body: { email, purpose: "admin", code }
      });
      if (!data || !data.admin || !data.adminToken) throw new Error("Mã xác minh không hợp lệ cho quyền quản trị.");
      saveAdminSession(data.adminToken, data.email || email);
      if ($("#admin-otp")) $("#admin-otp").value = "";
      delete drafts["admin-note"];
      adminSelectedCode = "";
      adminDetailData = null;
      adminAlertsSeen = "";
      showAdminDashboard();
      toast("Đăng nhập quản trị thành công. Phiên quản trị kéo dài khoảng 8 giờ.", "success");
      if (currentRoute && currentRoute.name === "admin") await refreshAdminOverview(true);
      else navigate("/admin");
    } catch (error) {
      showAdminError(error && error.message ? error.message : "Xác minh thất bại. Hãy thử lại.");
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = previous || "Xác minh & vào quản trị"; }
    }
  }
  function adminLogout() {
    clearAdminSession();
    adminAlertsSeen = "";
    if (currentRoute && currentRoute.name === "admin") {
      showAdminLogin("");
      toast("Đã đăng xuất quản trị trên thiết bị này.");
    } else {
      toast("Đã đăng xuất quản trị.");
    }
  }
  function showAdminRoute() {
    if (adminToken) {
      adminAlertsSeen = "";
      showAdminDashboard();
      updateAdminHeader();
      refreshAdminOverview(true);
    } else {
      showAdminLogin();
    }
  }

  function initAdminInteractions() {
    const form = $("#admin-login-form");
    if (form) form.addEventListener("submit", adminVerifyOtp);
    const sendBtn = $("#admin-send-otp");
    if (sendBtn) sendBtn.addEventListener("click", adminSendOtp);
    const logoutBtn = $("#admin-logout-btn");
    if (logoutBtn) logoutBtn.addEventListener("click", adminLogout);
    const refreshBtn = $("#admin-refresh");
    if (refreshBtn) refreshBtn.addEventListener("click", () => {
      if (!adminToken) { showAdminLogin(); return; }
      refreshAdminOverview(false);
    });
    const search = $("#admin-search");
    if (search) search.addEventListener("input", () => {
      adminSearch = search.value || "";
      renderAdminList();
    });
    const filter = $("#admin-filter");
    if (filter) filter.addEventListener("change", () => {
      adminFilter = ["all", "payment", "dispute", "intervention", "review", "refund", "payout"].includes(filter.value) ? filter.value : "all";
      renderAdminStats();
      renderAdminList();
    });
    const otp = $("#admin-otp");
    if (otp) otp.addEventListener("input", () => { otp.value = digitsOnly(otp.value).slice(0, 6); });
    const authOtp = $("#auth-otp");
    if (authOtp) authOtp.addEventListener("input", () => { authOtp.value = digitsOnly(authOtp.value).slice(0, 6); });
    document.addEventListener("click", (event) => {
      const target = event.target;
      if (!target || !target.closest) return;
      const roomBtn = target.closest("[data-admin-room]");
      if (roomBtn) {
        openAdminRoom(roomBtn.dataset.adminRoom, false);
        return;
      }
      const statBtn = target.closest("[data-admin-stat]");
      if (statBtn) {
        const key = statBtn.dataset.adminStat;
        adminFilter = adminFilter === key ? "all" : key;
        const filterEl = $("#admin-filter");
        if (filterEl) filterEl.value = adminFilter;
        renderAdminBits();
        return;
      }
      const actionBtn = target.closest("[data-admin-action]");
      if (actionBtn) {
        if (actionBtn.disabled) return;
        runAdminAction(actionBtn.dataset.adminAction);
        return;
      }
      if (target.closest("[data-admin-transcript-open]")) {
        openAdminTranscriptDialog();
        return;
      }
      if (target.closest("[data-admin-download-json]")) {
        if (!adminDetailData || !adminDetailData.room) return;
        transcriptContext = { code: adminDetailData.room.code, admin: true, token: adminToken };
        downloadTranscript("json");
        return;
      }
      if (target.closest("[data-admin-download-txt]")) {
        if (!adminDetailData || !adminDetailData.room) return;
        transcriptContext = { code: adminDetailData.room.code, admin: true, token: adminToken };
        downloadTranscript("txt");
        return;
      }
    });
  }

  /* ---------- Khởi động, khôi phục phiên, OAuth hash ---------- */
  async function processAuthHash() {
    const raw = String(window.location.hash || "").replace(/^#/, "");
    if (!raw || (!raw.includes("auth_token") && !raw.includes("auth_error"))) return;
    let params;
    try { params = new URLSearchParams(raw); } catch { return; }
    const token = params.get("auth_token") || "";
    const errorMessage = params.get("auth_error") || "";
    try {
      window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
    } catch { /* ignore */ }
    if (errorMessage) {
      toast(`Đăng nhập thất bại: ${errorMessage}`, "error");
      return;
    }
    if (!token) return;
    try {
      const data = await apiFetch("/auth/me", { token });
      if (!data || !data.user) throw new Error("Không lấy được thông tin tài khoản.");
      saveAuthState(token, data.user);
      updateAuthUI();
      if (socketReady) sendAuthToSocket();
      toast("Đăng nhập thành công.", "success");
      if (currentRoute && currentRoute.name === "room" && !attached) tryAutoResume().catch(() => {});
      if (currentRoute && currentRoute.name === "admin") refreshAdminOverview(true);
    } catch (error) {
      toast(error && error.message ? error.message : "Đăng nhập thất bại.", "error");
    }
  }
  async function restoreSessionFromServer() {
    if (!authToken) return;
    try {
      const data = await apiFetch("/auth/me", { token: authToken });
      if (data && data.user) {
        authUser = data.user;
        try { window.localStorage.setItem(AUTH_USER_KEY, JSON.stringify(authUser)); } catch { /* ignore */ }
        updateAuthUI();
      }
    } catch (error) {
      if (error && error.status === 401) {
        saveAuthState("", null);
        updateAuthUI();
        if (socketReady) sendWs({ type: "deauth" });
      }
    }
  }
  function normalizeLegacyRoomQuery() {
    try {
      const params = new URLSearchParams(window.location.search);
      const legacy = params.get("room");
      if (!legacy) return;
      const code = normalizeCode(legacy);
      params.delete("room");
      const qs = params.toString();
      if (code.length === 8) {
        window.history.replaceState(null, "", `/room/${code}${qs ? `?${qs}` : ""}`);
      }
    } catch { /* ignore */ }
  }

  function init() {
    loadAuthState();
    loadAdminState();
    updateAuthUI();
    updateAdminHeader();
    normalizeLegacyRoomQuery();
    initLanding();
    initHeaderAndDialogs();
    initRoomInteractions();
    initAdminInteractions();
    window.addEventListener("popstate", handleRoute);
    handleRoute();
    processAuthHash();
    restoreSessionFromServer();
    loadAuthConfig().then((config) => {
      if (currentRoom && currentRoute && currentRoute.name === "room") renderRoom();
      if (currentRoute && currentRoute.name === "admin" && !adminToken) ensureCaptchaWidget($("#admin-captcha"), config);
    }).catch(() => {});
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init, { once: true });
  else init();
})();
