(() => {
  "use strict";

  const numberFormat = new Intl.NumberFormat("vi-VN");
  const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* Scroll reveal — one-time, IntersectionObserver, transform/opacity only */

  const revealItems = Array.from(document.querySelectorAll("[data-reveal]"));
  if (revealItems.length) {
    revealItems.forEach((item) => {
      const parent = item.parentElement;
      if (!parent) return;
      const group = Array.from(parent.children).filter((child) => child.hasAttribute("data-reveal"));
      const index = group.indexOf(item);
      if (index > 0) item.style.setProperty("--reveal-delay", `${Math.min(index * 70, 280)}ms`);
    });

    if ("IntersectionObserver" in window && !reduceMotion) {
      document.documentElement.classList.add("reveal-ready");
      const revealObserver = new IntersectionObserver((entries, observer) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          entry.target.classList.add("in-view");
          observer.unobserve(entry.target);
        });
      }, { rootMargin: "0px 0px -8% 0px", threshold: 0.12 });
      revealItems.forEach((item) => revealObserver.observe(item));
    } else {
      revealItems.forEach((item) => item.classList.add("in-view"));
    }
  }

  /* Header scroll state and top progress bar */

  const siteHeader = document.querySelector(".site-header");
  const progressBar = document.querySelector(".scroll-progress");
  let scrollMax = 1;
  let scrollRaf = 0;

  const measureScroll = () => {
    scrollMax = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
  };

  const updateScrollUi = () => {
    scrollRaf = 0;
    const y = window.scrollY || window.pageYOffset || 0;
    if (siteHeader) siteHeader.classList.toggle("is-scrolled", y > 8);
    if (progressBar) {
      const ratio = Math.min(1, Math.max(0, y / scrollMax));
      progressBar.style.transform = `scaleX(${ratio.toFixed(4)})`;
    }
  };

  const requestScrollUi = () => {
    if (!scrollRaf) scrollRaf = requestAnimationFrame(updateScrollUi);
  };

  measureScroll();
  updateScrollUi();
  window.addEventListener("scroll", requestScrollUi, { passive: true });
  window.addEventListener("resize", () => {
    measureScroll();
    requestScrollUi();
  }, { passive: true });
  window.addEventListener("load", () => {
    measureScroll();
    requestScrollUi();
  });
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => {
      measureScroll();
      requestScrollUi();
    });
  }

  /* Subtle pointer tilt on the room preview card */

  const heroVisual = document.querySelector(".hero-visual");
  const roomCard = heroVisual ? heroVisual.querySelector(".room-card") : null;

  if (heroVisual && roomCard && !reduceMotion && window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
    let tiltRaf = 0;
    let tiltX = 0;
    let tiltY = 0;
    let bounds = null;

    const applyTilt = () => {
      tiltRaf = 0;
      roomCard.classList.add("is-tilting");
      roomCard.style.transform = `perspective(1200px) rotateX(${tiltY.toFixed(2)}deg) rotateY(${tiltX.toFixed(2)}deg)`;
    };

    heroVisual.addEventListener("pointerenter", () => {
      bounds = heroVisual.getBoundingClientRect();
    });

    heroVisual.addEventListener("pointermove", (event) => {
      if (event.pointerType === "touch") return;
      if (!bounds) bounds = heroVisual.getBoundingClientRect();
      tiltX = ((event.clientX - bounds.left) / bounds.width - 0.5) * 4;
      tiltY = ((event.clientY - bounds.top) / bounds.height - 0.5) * -4;
      if (!tiltRaf) tiltRaf = requestAnimationFrame(applyTilt);
    });

    const resetTilt = () => {
      bounds = null;
      if (tiltRaf) {
        cancelAnimationFrame(tiltRaf);
        tiltRaf = 0;
      }
      roomCard.classList.remove("is-tilting");
      roomCard.style.transform = "";
    };

    heroVisual.addEventListener("pointerleave", resetTilt);
    heroVisual.addEventListener("pointercancel", resetTilt);
    window.addEventListener("scroll", () => {
      bounds = null;
    }, { passive: true });
  }

  /* One-time hero amount count-up */

  const heroAmount = document.querySelector(".room-amount .amount");
  const amountNode = heroAmount && heroAmount.firstChild;
  if (amountNode && amountNode.nodeType === 3 && !reduceMotion) {
    const targetAmount = Number(heroAmount.textContent.replace(/\D/g, "")) || 0;
    if (targetAmount > 0) {
      const countDelay = 180;
      const countDuration = 760;
      const startAt = performance.now() + countDelay;
      let countRaf = 0;
      let countDone = false;

      const finishAmount = () => {
        if (countDone) return;
        countDone = true;
        if (countRaf) cancelAnimationFrame(countRaf);
        amountNode.nodeValue = numberFormat.format(targetAmount);
      };

      const paintAmount = (now) => {
        if (countDone) return;
        const progress = Math.min(1, Math.max(0, (now - startAt) / countDuration));
        const eased = 1 - Math.pow(1 - progress, 3);
        amountNode.nodeValue = numberFormat.format(Math.round(targetAmount * eased));
        if (progress < 1) {
          countRaf = requestAnimationFrame(paintAmount);
        } else {
          finishAmount();
        }
      };

      amountNode.nodeValue = "0";
      countRaf = requestAnimationFrame(paintAmount);
      /* Safety net if requestAnimationFrame is throttled or paused */
      window.setTimeout(finishAmount, countDelay + countDuration + 400);
      document.addEventListener("visibilitychange", () => {
        if (document.hidden) finishAmount();
      });
    }
  }

  /* Pause looping pulse effects when the preview card leaves the viewport */

  if (roomCard && "IntersectionObserver" in window) {
    const cardObserver = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        roomCard.classList.toggle("is-offscreen", !entry.isIntersecting);
      });
    }, { threshold: 0.01 });
    cardObserver.observe(roomCard);
  }

  const formatVnd = (value) => `${numberFormat.format(Math.round(value))}đ`;
  const onlyDigits = (value) => value.replace(/\D/g, "");
  const parseVnd = (value) => {
    const digits = onlyDigits(value);
    return digits ? Number(digits) : 0;
  };
  const formatInput = (value) => {
    const raw = onlyDigits(value).replace(/^0+(?=\d)/, "");
    return raw ? numberFormat.format(Number(raw)).replace(/\D/g, ".") : "";
  };

  function calcFee(amount) {
    if (!Number.isFinite(amount) || amount <= 0) return 0;
    if (amount < 20000) return 0;
    if (amount <= 100000) return 3000;
    if (amount <= 500000) return 5000;
    if (amount <= 1000000) return 10000;
    return Math.round(amount * 0.01);
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (error) {
      /* fall through to the legacy path */
    }
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch (error) {
      ok = false;
    }
    area.remove();
    return ok;
  }

  /* Money inputs */

  document.querySelectorAll(".input-money input").forEach((input) => {
    const initial = input.value ? parseVnd(input.value) : null;
    if (initial !== null) input.value = formatInput(String(initial));
    input.addEventListener("input", () => {
      input.value = formatInput(input.value);
      const field = input.closest(".field");
      if (field) {
        field.classList.remove("has-error");
        const error = field.querySelector(".field-error");
        if (error) error.hidden = true;
      }
    });
  });

  /* Fee calculator */

  const calcAmount = document.getElementById("calc-amount");
  const calcFeeEl = document.getElementById("calc-fee");
  const calcTotalEl = document.getElementById("calc-total");
  const calcNetEl = document.getElementById("calc-net");

  const pulseValue = (el) => {
    if (reduceMotion || !el || typeof el.animate !== "function") return;
    el.animate(
      [
        { opacity: 0.45, transform: "translateY(2px)" },
        { opacity: 1, transform: "translateY(0)" }
      ],
      { duration: 200, easing: "cubic-bezier(0.2, 0, 0, 1)" }
    );
  };

  let lastCalc = null;

  function updateCalculator() {
    if (!calcAmount) return;
    const amount = parseVnd(calcAmount.value);
    const fee = calcFee(amount);
    const next = {
      fee: formatVnd(fee),
      total: formatVnd(amount + fee),
      net: formatVnd(amount)
    };
    if (lastCalc) {
      if (lastCalc.fee !== next.fee) pulseValue(calcFeeEl);
      if (lastCalc.total !== next.total) pulseValue(calcTotalEl);
      if (lastCalc.net !== next.net) pulseValue(calcNetEl);
    }
    calcFeeEl.textContent = next.fee;
    calcTotalEl.textContent = next.total;
    calcNetEl.textContent = next.net;
    lastCalc = next;
  }

  if (calcAmount) {
    calcAmount.addEventListener("input", updateCalculator);
    updateCalculator();
  }

  /* Hero copy button */

  const copyIcon = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>';
  const checkIcon = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';

  document.querySelectorAll("[data-copy]").forEach((button) => {
    const originalLabel = button.getAttribute("aria-label") || "Sao chép";
    let timer = null;
    button.addEventListener("click", async () => {
      const ok = await copyText(button.dataset.copy || "");
      if (!ok) return;
      button.classList.add("is-copied");
      button.innerHTML = checkIcon;
      button.setAttribute("aria-label", "Đã sao chép mã phòng");
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        button.classList.remove("is-copied");
        button.innerHTML = copyIcon;
        button.setAttribute("aria-label", originalLabel);
      }, 1600);
    });
  });

  /* Dialogs */

  const createDialog = document.getElementById("dialog-create");
  const joinDialog = document.getElementById("dialog-join");
  const infoDialog = document.getElementById("dialog-info");

  function openDialog(dialog) {
    if (!dialog || dialog.open) return;
    if (typeof dialog.showModal === "function") {
      dialog.showModal();
    } else {
      dialog.setAttribute("open", "");
    }
  }

  function closeDialog(dialog) {
    if (!dialog) return;
    if (typeof dialog.close === "function") {
      dialog.close();
    } else {
      dialog.removeAttribute("open");
    }
  }

  document.querySelectorAll(".dialog").forEach((dialog) => {
    dialog.querySelectorAll(".dialog-close").forEach((button) => {
      button.addEventListener("click", () => closeDialog(dialog));
    });
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) closeDialog(dialog);
    });
  });

  /* Create and join rooms — live WebSocket when a server is available, preview fallback otherwise */

  const SESSION_KEY = "gdtg-live-room";
  const MY_ROOMS_KEY = "gdtg-my-rooms-v1";
  const STATUS_LABELS = {
    waiting_peer: "Chờ đối tác vào phòng",
    awaiting_payment: "Chờ người mua thanh toán",
    held: "Đang giữ tiền",
    delivered: "Đã bàn giao — chờ người mua xác nhận",
    completed: "Đã tất toán cho người bán",
    disputed: "Đang tranh chấp",
    cancelled: "Phòng đã huỷ"
  };
  const ROLE_LABELS = { buyer: "Người mua", seller: "Người bán" };

  function resolveWsUrl() {
    let fromQuery = "";
    try {
      fromQuery = new URLSearchParams(window.location.search).get("ws") || "";
    } catch {
      fromQuery = "";
    }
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
      window.location.protocol === "file:" ||
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host === "[::1]" ||
      host === "0.0.0.0" ||
      host.endsWith(".local") ||
      /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host);
    if (!isPrivateHost) return "";
    if (window.location.protocol === "file:") return "ws://127.0.0.1:3000/ws";

    const scheme = window.location.protocol === "https:" ? "wss:" : "ws:";
    return `${scheme}//${window.location.host}/ws`;
  }

  const WS_URL = resolveWsUrl();
  const liveEnabled = Boolean(WS_URL && "WebSocket" in window);

  const createForm = document.getElementById("create-form");
  const createResult = document.getElementById("create-result");
  const createAmount = document.getElementById("create-amount");
  const createDesc = document.getElementById("create-desc");
  const createNet = document.getElementById("create-net");
  const createFee = document.getElementById("create-fee");
  const createTotal = document.getElementById("create-total");
  const createdCode = document.getElementById("created-code");
  const createdSummary = document.getElementById("created-summary");
  const copyCreated = document.getElementById("copy-created");
  const copyInvite = document.getElementById("copy-invite");
  const createAgain = document.getElementById("create-again");
  const leaveCreated = document.getElementById("leave-created");
  const createSubmit = document.getElementById("create-submit");
  const createFormError = document.getElementById("create-form-error");
  const createConn = document.getElementById("create-conn");
  const createResultNote = document.getElementById("create-result-note");
  const createLive = document.getElementById("create-live");
  const createLiveStatus = document.getElementById("create-live-status");
  const createLivePeople = document.getElementById("create-live-people");
  const createLiveActions = document.getElementById("create-live-actions");
  const createPayQr = document.getElementById("create-pay-qr");
  const createPayQrNote = document.getElementById("create-pay-qr-note");
  const createQrCake = document.getElementById("create-qr-cake");
  const createQrVab = document.getElementById("create-qr-vab");
  const createChatList = document.getElementById("create-chat-list");
  const createChatEmpty = document.getElementById("create-chat-empty");
  const createChatForm = document.getElementById("create-chat-form");
  const createChatInput = document.getElementById("create-chat-input");
  const createChatSend = document.getElementById("create-chat-send");
  const createLiveEvents = document.getElementById("create-live-events");

  const joinForm = document.getElementById("join-form");
  const joinResult = document.getElementById("join-result");
  const joinCode = document.getElementById("join-code");
  const joinCodeLabel = document.getElementById("join-code-label");
  const joinSubmit = document.getElementById("join-submit");
  const joinConn = document.getElementById("join-conn");
  const joinResultNote = document.getElementById("join-result-note");
  const joinStatusLabel = document.getElementById("join-status-label");
  const joinAmount = document.getElementById("join-amount");
  const joinDescRow = document.getElementById("join-desc-row");
  const joinDesc = document.getElementById("join-desc");
  const joinBuyer = document.getElementById("join-buyer");
  const joinSeller = document.getElementById("join-seller");
  const joinState = document.getElementById("join-state");
  const joinAgain = document.getElementById("join-again");
  const joinLive = document.getElementById("join-live");
  const joinLiveStatus = document.getElementById("join-live-status");
  const joinLivePeople = document.getElementById("join-live-people");
  const joinLiveActions = document.getElementById("join-live-actions");
  const joinPayQr = document.getElementById("join-pay-qr");
  const joinPayQrNote = document.getElementById("join-pay-qr-note");
  const joinQrCake = document.getElementById("join-qr-cake");
  const joinQrVab = document.getElementById("join-qr-vab");
  const joinChatList = document.getElementById("join-chat-list");
  const joinChatEmpty = document.getElementById("join-chat-empty");
  const joinChatForm = document.getElementById("join-chat-form");
  const joinChatInput = document.getElementById("join-chat-input");
  const joinChatSend = document.getElementById("join-chat-send");
  const joinLiveEvents = document.getElementById("join-live-events");

  const liveBar = document.getElementById("live-bar");
  const liveBarText = document.getElementById("live-bar-text");
  const liveBarOpen = document.getElementById("live-bar-open");
  const liveBarClose = document.getElementById("live-bar-close");

  [createSubmit, joinSubmit].forEach((button) => {
    if (button) button.dataset.label = button.textContent;
  });
  if (leaveCreated) leaveCreated.hidden = true;
  if (copyInvite) copyInvite.hidden = true;

  let socket = null;
  let socketReady = false;
  let socketPromise = null;
  let socketResolve = null;
  let socketReject = null;
  let reconnectTimer = 0;
  let reconnectDelay = 1000;

  let currentRoom = null;
  let myRole = null;
  let myToken = null;
  let roomOrigin = null;
  let attached = false;
  let liveErrorMessage = "";
  let barDismissed = false;
  let unreadChat = 0;
  let openDialogOnResume = false;

  let pendingKind = null;
  let pendingPayload = null;
  let pendingTimer = 0;
  let resumeWaiters = [];
  let sessionReplaced = false;

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (char) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    }[char]));
  }

  function statusLabel(status) {
    return STATUS_LABELS[status] || "—";
  }

  function formatRoomTime(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    return new Intl.DateTimeFormat("vi-VN", { hour: "2-digit", minute: "2-digit" }).format(date);
  }

  function loadSavedRoom() {
    // Ưu tiên sessionStorage (mở lại đúng thẻ), rồi localStorage (đóng tab/mở thẻ mới vẫn quay lại được).
    const storages = [];
    try { storages.push(window.sessionStorage); } catch { /* ignore */ }
    try { storages.push(window.localStorage); } catch { /* ignore */ }
    for (const storage of storages) {
      try {
        const raw = storage.getItem(SESSION_KEY);
        if (!raw) continue;
        const saved = JSON.parse(raw);
        if (!saved || typeof saved.code !== "string" || typeof saved.token !== "string") continue;
        if (saved.role !== "buyer" && saved.role !== "seller") continue;
        return saved;
      } catch {
        /* thử storage tiếp theo */
      }
    }
    return null;
  }

  function loadMyRooms() {
    try {
      const parsed = JSON.parse(window.localStorage.getItem(MY_ROOMS_KEY) || "[]");
      if (!Array.isArray(parsed)) return [];
      return parsed.filter((item) => item && typeof item.code === "string").slice(0, 10);
    } catch {
      return [];
    }
  }

  function forgetMyRoom(code) {
    if (!code) return;
    try {
      const list = loadMyRooms().filter((item) => item.code !== code);
      window.localStorage.setItem(MY_ROOMS_KEY, JSON.stringify(list));
    } catch {
      /* ignore */
    }
  }

  function rememberRoom() {
    if (!currentRoom || !myRole) return;
    if (currentRoom.status === "cancelled") {
      forgetMyRoom(currentRoom.code);
      return;
    }
    const list = loadMyRooms().filter((item) => item.code !== currentRoom.code);
    list.unshift({
      code: currentRoom.code,
      role: myRole,
      token: myToken || undefined,
      amount: currentRoom.amount,
      desc: currentRoom.desc || "",
      status: currentRoom.status,
      creatorRole: currentRoom.creatorRole,
      origin: roomOrigin === "create" ? "create" : "join",
      updatedAt: Date.now()
    });
    try {
      window.localStorage.setItem(MY_ROOMS_KEY, JSON.stringify(list.slice(0, 10)));
    } catch {
      /* ignore */
    }
  }

  function saveSavedRoom() {
    if (!currentRoom || !myRole || !myToken) return;
    if (currentRoom.status === "cancelled") {
      clearSavedRoom();
      return;
    }
    const payload = JSON.stringify({
      code: currentRoom.code,
      role: myRole,
      token: myToken,
      origin: roomOrigin === "create" ? "create" : "join"
    });
    try { window.sessionStorage.setItem(SESSION_KEY, payload); } catch { /* ignore */ }
    try { window.localStorage.setItem(SESSION_KEY, payload); } catch { /* ignore */ }
    rememberRoom();
  }

  function clearSavedRoom() {
    try { window.sessionStorage.removeItem(SESSION_KEY); } catch { /* ignore */ }
    try { window.localStorage.removeItem(SESSION_KEY); } catch { /* ignore */ }
  }

  function setConnStatus(state) {
    const text =
      state === "online" ? "WebSocket: đã kết nối máy chủ" :
      state === "connecting" ? "WebSocket: đang kết nối…" :
      state === "offline" ? "WebSocket: mất kết nối máy chủ" :
      liveEnabled ? "WebSocket: chưa kết nối" :
      "Chế độ xem trước (không có máy chủ WebSocket)";
    [createConn, joinConn].forEach((el) => {
      if (!el) return;
      el.textContent = text;
      if (state === "online" || state === "connecting" || state === "offline") {
        el.dataset.state = state;
      } else {
        delete el.dataset.state;
      }
    });
    renderLiveBar();
  }

  function setSubmitBusy(kind, busy) {
    const button = kind === "create" ? createSubmit : joinSubmit;
    if (!button) return;
    button.disabled = busy;
    button.textContent = busy ? "Đang xử lý…" : (button.dataset.label || button.textContent);
  }

  function showCreateFormError(message) {
    if (!createFormError) return;
    createFormError.textContent = message;
    createFormError.hidden = false;
  }

  function hideCreateFormError() {
    if (!createFormError) return;
    createFormError.textContent = "";
    createFormError.hidden = true;
  }

  function showJoinCodeError(message) {
    const error = document.getElementById("join-code-error");
    if (!error) return;
    error.textContent = message;
    error.hidden = false;
    const field = joinCode.closest(".field");
    if (field) field.classList.add("has-error");
  }

  function clearPending() {
    if (pendingTimer) {
      window.clearTimeout(pendingTimer);
      pendingTimer = 0;
    }
    const kind = pendingKind;
    pendingKind = null;
    pendingPayload = null;
    if (kind === "resume" && resumeWaiters.length) {
      const waiters = resumeWaiters;
      resumeWaiters = [];
      waiters.forEach((resolve) => resolve());
    }
    return kind;
  }

  function waitForResumeIdle() {
    if (pendingKind !== "resume") return Promise.resolve();
    return new Promise((resolve) => resumeWaiters.push(resolve));
  }

  function sendWs(payload) {
    if (!socket || !socketReady || socket.readyState !== WebSocket.OPEN) return false;
    socket.send(JSON.stringify(payload));
    return true;
  }

  function scheduleReconnect() {
    if (reconnectTimer || !liveEnabled) return;
    if (!currentRoom && !loadSavedRoom()) return;
    reconnectTimer = window.setTimeout(() => {
      reconnectTimer = 0;
      ensureSocket().catch(() => {
        reconnectDelay = Math.min(reconnectDelay * 2, 10000);
        scheduleReconnect();
      });
    }, reconnectDelay);
  }

  function maybeResume() {
    if (!socketReady || attached) return;
    const saved = loadSavedRoom();
    if (!saved) return;
    roomOrigin = saved.origin === "create" ? "create" : "join";
    pendingKind = "resume";
    pendingPayload = saved;
    if (!sendWs({ type: "resume", code: saved.code, role: saved.role, token: saved.token })) {
      clearPending();
      return;
    }
    pendingTimer = window.setTimeout(() => {
      if (pendingKind !== "resume") return;
      clearPending();
      liveErrorMessage = "Không nhận được phản hồi từ máy chủ khi khôi phục phòng.";
      renderLiveAll();
    }, 8000);
  }

  function ensureSocket() {
    if (!liveEnabled) return Promise.reject(new Error("live-disabled"));
    if (socket && socketReady && socket.readyState === WebSocket.OPEN) return Promise.resolve(socket);
    if (socketPromise) return socketPromise;

    setConnStatus("connecting");
    socketPromise = new Promise((resolve, reject) => {
      let ws;
      try {
        ws = new WebSocket(WS_URL);
      } catch (error) {
        socketPromise = null;
        setConnStatus("offline");
        reject(error);
        return;
      }
      socket = ws;
      socketResolve = resolve;
      socketReject = reject;

      ws.addEventListener("open", () => {
        if (socket !== ws) return;
        socketReady = true;
        reconnectDelay = 1000;
        sessionReplaced = false;
        setConnStatus("online");
        const resolveOpen = socketResolve;
        socketPromise = null;
        socketResolve = null;
        socketReject = null;
        if (resolveOpen) resolveOpen(ws);
        sendAuthOnOpen();
        maybeResume();
      }, { once: true });

      ws.addEventListener("error", () => {
        if (socket !== ws || socketReady) return;
        const rejectOpen = socketReject;
        if (!rejectOpen) return;
        socketPromise = null;
        socketResolve = null;
        socketReject = null;
        rejectOpen(new Error("ws-error"));
      }, { once: true });

      ws.addEventListener("close", (event) => {
        if (socket !== ws) return;
        if (event.code === 4000) sessionReplaced = true;
        const wasReplaced = sessionReplaced;
        socket = null;
        socketReady = false;
        attached = false;

        const rejectOpen = socketReject;
        socketPromise = null;
        socketResolve = null;
        socketReject = null;
        if (rejectOpen) rejectOpen(new Error("ws-closed"));

        if (pendingKind === "create" && pendingPayload) {
          const payload = pendingPayload;
          clearPending();
          setSubmitBusy("create", false);
          showDemoCreateResult(payload.amount, payload.role, payload.desc);
        } else if (pendingKind === "join" && pendingPayload) {
          const payload = pendingPayload;
          clearPending();
          setSubmitBusy("join", false);
          showDemoJoinResult(payload.code);
        } else if (pendingKind === "resume") {
          clearPending();
        }

        setConnStatus(liveEnabled ? "offline" : "idle");
        if (!wasReplaced && hasLiveRoom()) scheduleReconnect();
        renderLiveAll();
      });

      ws.addEventListener("message", onWsMessage);
    });

    return socketPromise;
  }

  function buildInviteUrl(code) {
    const cleanCode = String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
    if (!cleanCode) return "";
    const base = window.location.protocol === "file:"
      ? window.location.href.split("?")[0].split("#")[0]
      : `${window.location.origin}${window.location.pathname}`;
    const params = new URLSearchParams();
    params.set("room", cleanCode);
    try {
      const wsParam = new URLSearchParams(window.location.search).get("ws");
      if (wsParam && wsParam.trim()) params.set("ws", wsParam.trim());
    } catch {
      /* ignore */
    }
    return `${base}?${params.toString()}`;
  }

  function getInviteRoomCode() {
    try {
      const raw = new URLSearchParams(window.location.search).get("room") || "";
      const code = raw.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
      return /^[A-Z0-9]{8}$/.test(code) ? code : "";
    } catch {
      return "";
    }
  }

  function clearInviteQueryParam() {
    try {
      const url = new URL(window.location.href);
      if (!url.searchParams.has("room")) return;
      url.searchParams.delete("room");
      const next = `${url.pathname}${url.search}${url.hash}`;
      window.history.replaceState(null, "", next);
    } catch {
      /* ignore */
    }
  }

  function isRoomDialogOpen() {
    return Boolean((createDialog && createDialog.open) || (joinDialog && joinDialog.open));
  }

  function onWsMessage(event) {
    let msg;
    try {
      msg = JSON.parse(event.data);
    } catch {
      return;
    }
    if (!msg || typeof msg !== "object") return;

    if (msg.type === "joined" && msg.room) {
      const kind = clearPending();
      setSubmitBusy("create", false);
      setSubmitBusy("join", false);
      currentRoom = msg.room;
      if (!Array.isArray(currentRoom.messages)) currentRoom.messages = [];
      myRole = msg.role || myRole;
      myToken = msg.token || myToken;
      attached = true;
      liveErrorMessage = "";
      barDismissed = false;
      unreadChat = 0;
      roomOrigin = kind === "create" || kind === "join" ? kind : kind === "resumeUser" ? (msg.role === currentRoom.creatorRole ? "create" : "join") : (roomOrigin || (loadSavedRoom() || {}).origin || "join");
      saveSavedRoom();
      clearInviteQueryParam();

      if (kind === "resumeUser") {
        if (roomsDialog) closeDialog(roomsDialog);
        if (roomOrigin === "create" && createDialog) {
          showCreateLiveResult();
          openRoomDialog(createDialog);
        } else if (joinDialog) {
          showJoinLiveResult();
          openRoomDialog(joinDialog);
        }
      } else if (kind === "create") {
        showCreateLiveResult();
      } else if (kind === "join") {
        showJoinLiveResult();
      } else if (openDialogOnResume) {
        openDialogOnResume = false;
        if (roomOrigin === "create" && createDialog) {
          showCreateLiveResult();
          openRoomDialog(createDialog);
        } else if (joinDialog) {
          showJoinLiveResult();
          openRoomDialog(joinDialog);
        }
      } else {
        renderLiveAll();
      }
      return;
    }

    if (msg.type === "room" && msg.room) {
      const previousStatus = currentRoom ? currentRoom.status : "";
      currentRoom = msg.room;
      if (!Array.isArray(currentRoom.messages)) currentRoom.messages = [];
      if (msg.role) myRole = msg.role;
      attached = true;
      liveErrorMessage = "";
      if (previousStatus && previousStatus !== msg.room.status) barDismissed = false;
      if (msg.room.status === "cancelled") clearSavedRoom();
      renderLiveAll();
      return;
    }

    if (msg.type === "chat" && msg.message && currentRoom) {
      if (msg.code && msg.code !== currentRoom.code) return;
      if (!Array.isArray(currentRoom.messages)) currentRoom.messages = [];
      if (!currentRoom.messages.some((item) => item.id === msg.message.id)) {
        currentRoom.messages.push(msg.message);
        if (currentRoom.messages.length > 100) currentRoom.messages.splice(0, currentRoom.messages.length - 100);
      }
      liveErrorMessage = "";
      if (!isRoomDialogOpen() && msg.message.role !== myRole) {
        unreadChat += 1;
        barDismissed = false;
      }
      renderChatAll();
      renderLiveBar();
      return;
    }

    if (msg.type === "auth_ok") {
      handleAuthOk(msg);
      return;
    }

    if (msg.type === "auth_error") {
      handleAuthError(msg);
      return;
    }

    if (msg.type === "error") {
      handleWsError(msg);
      return;
    }

    if (msg.type === "left") {
      attached = false;
      clearRoomLocal();
      return;
    }

    if (msg.type === "replaced") {
      socketReady = false;
      attached = false;
      sessionReplaced = true;
      liveErrorMessage = "";
      setConnStatus("offline");
      renderLiveAll();
    }
  }

  function handleWsError(msg) {
    const message = msg.message || "Máy chủ trả về lỗi. Hãy thử lại.";
    const kind = clearPending();

    if (kind === "create") {
      setSubmitBusy("create", false);
      showCreateFormError(message);
    } else if (kind === "join") {
      setSubmitBusy("join", false);
      showJoinCodeError(message);
      joinCode.focus();
    } else if (kind === "resumeUser") {
      liveErrorMessage = message;
      showRoomsError(message);
      renderLiveAll();
    } else if (kind === "resume") {
      clearRoomLocal();
      if (createDialog && createDialog.open) resetCreateDialog();
      if (joinDialog && joinDialog.open) resetJoinDialog();
    } else {
      liveErrorMessage = message;
      renderLiveAll();
    }
  }

  function hasLiveRoom() {
    return Boolean(currentRoom && myRole && roomOrigin !== "demo-create" && roomOrigin !== "demo-join");
  }

  function clearRoomLocal() {
    if (pendingKind === "resume") clearPending();
    currentRoom = null;
    myRole = null;
    myToken = null;
    roomOrigin = null;
    attached = false;
    liveErrorMessage = "";
    barDismissed = false;
    unreadChat = 0;
    openDialogOnResume = false;
    sessionReplaced = false;
    clearSavedRoom();
    renderLiveAll();
  }

  function leaveRoom() {
    const code = currentRoom ? currentRoom.code : null;
    if (socketReady && currentRoom) sendWs({ type: "leave" });
    clearRoomLocal();
    forgetMyRoom(code);
  }

  function peopleText(room) {
    const stateOf = (participant, role) => {
      if (!participant) return "chưa vào phòng";
      const who =
        participant.name && myRole === role
          ? `${participant.name} (bạn)`
          : participant.name
            ? participant.name
            : null;
      const state = participant.online ? "đang kết nối" : "đã vào phòng, đang ngoại tuyến";
      return who ? `${who} — ${state}` : state;
    };
    const mine = myRole ? `Bạn là ${ROLE_LABELS[myRole].toLowerCase()}. ` : "";
    const desc = room.desc ? ` Mô tả: ${room.desc}` : "";
    return `${mine}Người mua: ${stateOf(room.participants.buyer, "buyer")}. Người bán: ${stateOf(room.participants.seller, "seller")}.${desc}`;
  }

  function actionsForRoom(room, role) {
    if (!room || !role) return [];
    const actions = [];
    if (room.status === "waiting_peer" || room.status === "awaiting_payment") {
      actions.push({ action: "cancel", label: "Huỷ phòng" });
    }
    if (room.status === "awaiting_payment" && role === "buyer") {
      actions.unshift({ action: "pay", label: "Tôi đã thanh toán VietQR", primary: true });
    }
    if (room.status === "held") {
      if (role === "seller") actions.unshift({ action: "deliver", label: "Đánh dấu đã bàn giao", primary: true });
      actions.push({ action: "dispute", label: "Mở tranh chấp" });
    }
    if (room.status === "delivered") {
      if (role === "buyer") actions.unshift({ action: "confirm", label: "Xác nhận hoàn tất — tất toán", primary: true });
      actions.push({ action: "dispute", label: "Mở tranh chấp" });
    }
    return actions;
  }

  function renderActions(container, room) {
    if (!container) return;
    container.innerHTML = "";
    for (const def of actionsForRoom(room, myRole)) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = def.primary ? "btn btn-primary" : "btn btn-secondary";
      button.dataset.action = def.action;
      button.textContent = def.label;
      button.disabled = !socketReady;
      container.appendChild(button);
    }
  }

  function renderEvents(container, events) {
    if (!container) return;
    container.innerHTML = "";
    for (const item of (events || []).slice(-8)) {
      const li = document.createElement("li");
      const time = document.createElement("time");
      time.textContent = formatRoomTime(item.at);
      const text = document.createElement("span");
      text.textContent = item.text;
      li.append(time, text);
      container.appendChild(li);
    }
  }

  const chatPanels = [
    {
      list: createChatList,
      empty: createChatEmpty,
      form: createChatForm,
      input: createChatInput,
      send: createChatSend
    },
    {
      list: joinChatList,
      empty: joinChatEmpty,
      form: joinChatForm,
      input: joinChatInput,
      send: joinChatSend
    }
  ];

  function renderChatPanel(panel, room) {
    if (!panel.list) return;
    const messages = room && Array.isArray(room.messages) ? room.messages : [];
    if (panel.empty) panel.empty.hidden = messages.length > 0;
    panel.list.innerHTML = "";
    for (const item of messages) {
      const li = document.createElement("li");
      const mine = Boolean(myRole && item.role === myRole);
      li.className = mine ? "live-chat-msg is-mine" : "live-chat-msg";

      const meta = document.createElement("div");
      meta.className = "live-chat-meta";
      const author = document.createElement("span");
      author.className = "live-chat-author";
      const roleName = ROLE_LABELS[item.role] || "Thành viên";
      author.textContent = mine
        ? item.name
          ? `Bạn (${item.name})`
          : `Bạn (${roleName})`
        : item.name
          ? `${item.name} (${roleName})`
          : roleName;
      const time = document.createElement("time");
      time.textContent = formatRoomTime(item.at);
      meta.append(author, time);

      const text = document.createElement("div");
      text.className = "live-chat-text";
      text.textContent = item.text;

      li.append(meta, text);
      panel.list.appendChild(li);
    }
    panel.list.scrollTop = panel.list.scrollHeight;

    const disabled = !socketReady || !room || room.status === "cancelled";
    if (panel.input) panel.input.disabled = disabled;
    if (panel.send) panel.send.disabled = disabled;
  }

  function renderChatAll() {
    const room = hasLiveRoom() ? currentRoom : null;
    for (const panel of chatPanels) renderChatPanel(panel, room);
  }

  function summaryRowsHtml(roomLike) {
    const rows = [
      ["Người bán nhận", formatVnd(roomLike.amount), false, false],
      ["Phí dịch vụ", formatVnd(roomLike.fee), false, false],
      ["Người mua thanh toán", formatVnd(roomLike.total), true, false]
    ];
    if (roomLike.desc) rows.push(["Mô tả", roomLike.desc, false, true]);
    return rows.map(([label, value, isTotal, isText]) =>
      `<div class="ledger-row${isTotal ? " is-total" : ""}"><dt>${escapeHtml(label)}</dt><i class="leader" aria-hidden="true"></i><dd class="${isText ? "" : "num"}">${escapeHtml(value)}</dd></div>`
    ).join("");
  }

  function renderCodeCells(code) {
    if (!createdCode) return;
    const next = String(code || "");
    if (createdCode.dataset.code === next && createdCode.children.length === next.length) return;
    createdCode.dataset.code = next;
    createdCode.setAttribute("aria-label", `Mã phòng ${next.split("").join(" ")}`);
    createdCode.innerHTML = "";
    for (const char of next) {
      const cell = document.createElement("span");
      cell.textContent = char;
      createdCode.appendChild(cell);
    }
  }

  function sideText(room, role) {
    const participant = room.participants[role];
    if (!participant) return "Chưa vào phòng";
    const who = myRole === role ? "Bạn" : ROLE_LABELS[role] + (participant.name ? ` (${participant.name})` : "");
    return `${who} — ${participant.online ? "đang kết nối" : "ngoại tuyến"}`;
  }

  function renderLiveBar() {
    if (!liveBar) return;
    const dialogOpen = isRoomDialogOpen();
    if (dialogOpen) unreadChat = 0;
    liveBar.hidden = !hasLiveRoom() || dialogOpen || barDismissed;
    if (!hasLiveRoom()) return;
    liveBar.dataset.connected = String(socketReady);
    if (liveBarText) {
      const unreadNote = unreadChat > 0 ? ` · ${unreadChat} tin mới` : "";
      const connNote = socketReady ? "" : " · mất kết nối";
      liveBarText.textContent = `${currentRoom.code} · ${statusLabel(currentRoom.status)}${unreadNote}${connNote}`;
    }
  }

  /* QR VietQR nhận tiền GDTG — hai tài khoản cố định, chọn 1 trong 2 */
  /* Mã ngân hàng (BIN): Cake by VPBank 546034 · VietABank 970427. Chuẩn EMVCo như vietnam-qr-pay (MIT). */

  const PAY_BANKS = [
    { key: "cake", label: "Cake", bin: "546034", account: "0798592173" },
    { key: "vab", label: "VietABank", bin: "970427", account: "01510729" }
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
    // Field 38 (VietQR): 00=A000000727 (GUID), 01={00:BIN, 01:số tài khoản}, 02=QRIBFTTA
    // (cấu trúc EMVCo — đã đối chiếu từng ký tự với thư viện vietnam-qr-pay).
    const consumer =
      vietqrField("00", String(bank.bin).padStart(6, "0")) +
      vietqrField("01", bank.account);
    const merchant =
      vietqrField("00", "A000000727") +
      vietqrField("01", consumer) +
      vietqrField("02", "QRIBFTTA");
    let payload =
      vietqrField("00", "01") +
      vietqrField("01", amount > 0 ? "12" : "11") +
      vietqrField("38", merchant) +
      vietqrField("53", "704");
    if (amount > 0) payload += vietqrField("54", String(Math.round(amount)));
    payload += vietqrField("58", "VN");
    const cleanPurpose = String(purpose || "").toUpperCase().replace(/[^A-Z0-9 ]/g, " ").replace(/\s+/g, " ").trim().slice(0, 25);
    if (cleanPurpose) payload += vietqrField("62", vietqrField("08", cleanPurpose));
    payload += "6304";
    return payload + crc16Ccitt(payload);
  }

  const payQrCache = new Map();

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
    } catch {
      return false;
    }
  }

  function renderPayQr() {
    const show = Boolean(
      hasLiveRoom() && myRole === "buyer" && currentRoom.status === "awaiting_payment"
    );
    [createPayQr, joinPayQr].forEach((box) => {
      if (box) box.hidden = !show;
    });
    if (!show) return;

    const amount = Number(currentRoom.total) || 0;
    const purpose = currentRoom.code;
    const cacheKey = `${currentRoom.code}:${amount}`;
    let payloads = payQrCache.get(cacheKey);
    if (!payloads) {
      payloads = {};
      for (const bank of PAY_BANKS) payloads[bank.key] = buildVietQr(bank, amount, purpose);
      payQrCache.set(cacheKey, payloads);
    }

    const okCake = drawQrInto(createQrCake, payloads.cake) && drawQrInto(joinQrCake, payloads.cake);
    const okVab = drawQrInto(createQrVab, payloads.vab) && drawQrInto(joinQrVab, payloads.vab);
    const note = `Số tiền ${formatVnd(amount)} · nội dung “${purpose}”. Quét bằng app ngân hàng bất kỳ, chuyển xong bấm “Tôi đã thanh toán VietQR”.`;
    [createPayQrNote, joinPayQrNote].forEach((el) => {
      if (el) el.textContent = note;
    });
    if (!okCake && !okVab) {
      [createPayQrNote, joinPayQrNote].forEach((el) => {
        if (el) el.textContent = `Không vẽ được QR trên trình duyệt này. Hãy chuyển khoản thủ công ${formatVnd(amount)} tới Cake 0798592173 hoặc VietABank 01510729, nội dung “${purpose}”.`;
      });
    }
  }

  function renderLiveAll() {
    const live = hasLiveRoom();
    if (createLive) createLive.hidden = !live;
    if (joinLive) joinLive.hidden = !live;
    if (leaveCreated) leaveCreated.hidden = !live;
    if (copyInvite) copyInvite.hidden = !live;

    if (!live) {
      renderChatAll();
      renderLiveBar();
      return;
    }

    rememberRoom();
    const label = statusLabel(currentRoom.status);
    const offlineNote = sessionReplaced
      ? "Phiên này đã được mở ở nơi khác. Tải lại trang để tiếp tục tại đây, hoặc bấm “Rời phòng” để rời khỏi phòng."
      : "Mất kết nối tới máy chủ WebSocket. Đang thử kết nối lại…";
    const people = peopleText(currentRoom) +
      (liveErrorMessage ? ` Lỗi: ${liveErrorMessage}` : "") +
      (socketReady || sessionReplaced ? "" : " Đang mất kết nối — sẽ thử kết nối lại.");

    [createLiveStatus, joinLiveStatus].forEach((el) => {
      if (!el) return;
      el.textContent = label;
      el.dataset.state = currentRoom.status;
    });
    [createLivePeople, joinLivePeople].forEach((el) => {
      if (el) el.textContent = people;
    });

    renderActions(createLiveActions, currentRoom);
    renderActions(joinLiveActions, currentRoom);
    renderPayQr();
    renderChatAll();
    renderEvents(createLiveEvents, currentRoom.events);
    renderEvents(joinLiveEvents, currentRoom.events);

    renderCodeCells(currentRoom.code);
    if (createdSummary) createdSummary.innerHTML = summaryRowsHtml(currentRoom);
    if (copyCreated) copyCreated.dataset.code = currentRoom.code;
    if (copyInvite) copyInvite.dataset.code = currentRoom.code;
    if (createResultNote) {
      createResultNote.textContent = socketReady
        ? "Kết nối trực tiếp bằng WebSocket — đối tác sẽ thấy thay đổi ngay khi bạn thao tác."
        : offlineNote;
    }

    if (joinCodeLabel) joinCodeLabel.textContent = currentRoom.code;
    if (joinStatusLabel) joinStatusLabel.textContent = label;
    if (joinAmount) joinAmount.textContent = formatVnd(currentRoom.amount);
    if (joinDescRow) joinDescRow.hidden = !currentRoom.desc;
    if (joinDesc) joinDesc.textContent = currentRoom.desc || "";
    if (joinBuyer) joinBuyer.textContent = sideText(currentRoom, "buyer");
    if (joinSeller) joinSeller.textContent = sideText(currentRoom, "seller");
    if (joinState) joinState.textContent = label;
    if (joinResultNote) {
      joinResultNote.textContent = socketReady
        ? "Phòng trực tiếp qua WebSocket. Thao tác của đối tác sẽ cập nhật ngay tại đây."
        : offlineNote;
    }

    renderLiveBar();
  }

  function showCreateLiveResult() {
    createForm.hidden = true;
    createResult.hidden = false;
    renderLiveAll();
    if (copyCreated) copyCreated.focus({ preventScroll: true });
  }

  function showJoinLiveResult() {
    joinForm.hidden = true;
    joinResult.hidden = false;
    renderLiveAll();
    if (joinAgain) joinAgain.focus({ preventScroll: true });
  }

  function updateCreateSummary() {
    if (!createAmount) return;
    const amount = parseVnd(createAmount.value);
    const fee = calcFee(amount);
    createNet.textContent = formatVnd(amount);
    createFee.textContent = formatVnd(fee);
    createTotal.textContent = formatVnd(amount + fee);
  }

  function resetCreateDialog({ leave = true } = {}) {
    if (!createForm) return;
    if (leave && currentRoom) leaveRoom();
    createForm.reset();
    createAmount.value = "";
    createForm.hidden = false;
    createResult.hidden = true;
    if (createLive) createLive.hidden = true;
    if (leaveCreated) leaveCreated.hidden = true;
    if (copyInvite) {
      copyInvite.hidden = true;
      copyInvite.textContent = "Sao chép link mời";
      copyInvite.dataset.code = "";
    }
    if (copyCreated) {
      copyCreated.textContent = "Sao chép mã";
      copyCreated.dataset.code = "";
    }
    if (createChatInput) createChatInput.value = "";
    hideCreateFormError();
    setSubmitBusy("create", false);
    const field = createAmount.closest(".field");
    if (field) field.classList.remove("has-error");
    const error = document.getElementById("create-amount-error");
    if (error) error.hidden = true;
    updateCreateSummary();
    renderLiveBar();
  }

  function generateCode() {
    const values = [];
    const random = new Uint32Array(8);
    if (window.crypto && window.crypto.getRandomValues) {
      window.crypto.getRandomValues(random);
    } else {
      for (let i = 0; i < 8; i += 1) random[i] = Math.floor(Math.random() * 0xffffffff);
    }
    for (let i = 0; i < 8; i += 1) {
      values.push(CODE_ALPHABET[random[i] % CODE_ALPHABET.length]);
    }
    return values.join("");
  }

  function showDemoCreateResult(amount, role, desc) {
    currentRoom = null;
    myRole = role;
    myToken = null;
    roomOrigin = "demo-create";
    attached = false;
    clearSavedRoom();

    const fee = calcFee(amount);
    const code = generateCode();
    renderCodeCells(code);
    if (createdSummary) {
      createdSummary.innerHTML = summaryRowsHtml({ amount, fee, total: amount + fee, desc: desc || "" });
    }
    if (createLive) createLive.hidden = true;
    if (leaveCreated) leaveCreated.hidden = true;
    if (copyInvite) copyInvite.hidden = true;
    if (copyCreated) {
      copyCreated.textContent = "Sao chép mã";
      copyCreated.dataset.code = code;
    }
    if (createResultNote) {
      createResultNote.textContent = liveEnabled
        ? "Không kết nối được máy chủ WebSocket, đang dùng chế độ xem trước. Hãy chạy npm start rồi mở lại trang để test phòng thật."
        : "Bản xem trước: mã phòng chỉ hiển thị trên trình duyệt này và chưa được lưu trên máy chủ.";
    }

    createForm.hidden = true;
    createResult.hidden = false;
    setConnStatus(liveEnabled ? "offline" : "idle");
    if (copyCreated) copyCreated.focus({ preventScroll: true });
  }

  function showDemoJoinResult(code) {
    currentRoom = null;
    myRole = null;
    myToken = null;
    roomOrigin = "demo-join";
    attached = false;
    clearSavedRoom();

    if (joinCodeLabel) joinCodeLabel.textContent = code;
    if (joinStatusLabel) joinStatusLabel.textContent = "Đang giữ tiền";
    if (joinAmount) joinAmount.textContent = "2.500.000đ";
    if (joinDescRow) joinDescRow.hidden = true;
    if (joinDesc) joinDesc.textContent = "";
    if (joinBuyer) joinBuyer.textContent = "Minh Anh";
    if (joinSeller) joinSeller.textContent = "Hoàng Nam";
    if (joinState) joinState.textContent = "Đang giao hàng";
    if (joinLive) joinLive.hidden = true;
    if (joinResultNote) {
      joinResultNote.textContent = liveEnabled
        ? "Không kết nối được máy chủ WebSocket, đang hiển thị phòng mẫu. Hãy chạy npm start rồi mở lại trang để test phòng thật."
        : "Bản xem trước: phòng mẫu hiển thị dữ liệu minh hoạ, chưa tải dữ liệu từ máy chủ.";
    }

    joinForm.hidden = true;
    joinResult.hidden = false;
    setConnStatus(liveEnabled ? "offline" : "idle");
    if (joinAgain) joinAgain.focus({ preventScroll: true });
  }

  if (createForm) {
    createAmount.addEventListener("input", updateCreateSummary);

    createForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      hideCreateFormError();
      const amount = parseVnd(createAmount.value);
      if (amount <= 0) {
        const field = createAmount.closest(".field");
        field.classList.add("has-error");
        document.getElementById("create-amount-error").hidden = false;
        createAmount.focus();
        return;
      }

      const checked = createForm.querySelector('input[name="role"]:checked');
      const role = checked && checked.value === "seller" ? "seller" : "buyer";
      const desc = createDesc ? createDesc.value.trim().slice(0, 200) : "";

      if (!liveEnabled) {
        showDemoCreateResult(amount, role, desc);
        return;
      }

      setSubmitBusy("create", true);
      try {
        await ensureSocket();
        await waitForResumeIdle();
        pendingKind = "create";
        pendingPayload = { amount, role, desc };
        if (!sendWs({ type: "create", role, amount, desc })) throw new Error("ws-send-failed");
        pendingTimer = window.setTimeout(() => {
          if (pendingKind !== "create") return;
          clearPending();
          setSubmitBusy("create", false);
          showCreateFormError("Không nhận được phản hồi từ máy chủ. Hãy thử lại.");
        }, 8000);
      } catch {
        clearPending();
        setSubmitBusy("create", false);
        showDemoCreateResult(amount, role, desc);
      }
    });
  }

  function bindCopyButton(button, getValue, defaultLabel, copiedLabel) {
    if (!button) return;
    let copyTimer = null;
    button.addEventListener("click", async () => {
      const text = getValue();
      if (!text) return;
      const ok = await copyText(text);
      if (!ok) return;
      button.textContent = copiedLabel;
      window.clearTimeout(copyTimer);
      copyTimer = window.setTimeout(() => {
        button.textContent = defaultLabel;
      }, 1600);
    });
  }

  bindCopyButton(copyCreated, () => (copyCreated ? copyCreated.dataset.code || "" : ""), "Sao chép mã", "Đã sao chép");
  bindCopyButton(copyInvite, () => buildInviteUrl(copyInvite ? copyInvite.dataset.code || "" : ""), "Sao chép link mời", "Đã sao chép link");

  if (leaveCreated) {
    leaveCreated.addEventListener("click", () => {
      resetCreateDialog();
      createAmount.focus();
    });
  }

  if (createAgain) {
    createAgain.addEventListener("click", () => {
      resetCreateDialog();
      createAmount.focus();
    });
  }

  function resetJoinDialog({ leave = true } = {}) {
    if (!joinForm) return;
    if (leave && currentRoom) leaveRoom();
    joinForm.reset();
    joinCode.value = "";
    joinForm.hidden = false;
    joinResult.hidden = true;
    if (joinLive) joinLive.hidden = true;
    if (joinChatInput) joinChatInput.value = "";
    const error = document.getElementById("join-code-error");
    if (error) {
      error.textContent = "Mã phòng cần đủ 8 ký tự chữ và số.";
      error.hidden = true;
    }
    const field = joinCode.closest(".field");
    if (field) field.classList.remove("has-error");
    setSubmitBusy("join", false);
    renderLiveBar();
  }

  async function submitJoinCode(rawCode) {
    const code = String(rawCode || "").trim().toUpperCase();
    if (!/^[A-Z0-9]{8}$/.test(code)) {
      const field = joinCode.closest(".field");
      field.classList.add("has-error");
      document.getElementById("join-code-error").hidden = false;
      joinCode.focus();
      return;
    }

    if (!liveEnabled) {
      showDemoJoinResult(code);
      return;
    }

    setSubmitBusy("join", true);
    try {
      await ensureSocket();
      await waitForResumeIdle();
      pendingKind = "join";
      pendingPayload = { code };
      const joinMsg = { type: "join", code };
      // Vào lại bằng mã khi slot cũ vẫn là của mình (đã lưu token): nối lại đúng vai
      // thay vì bị báo phòng đã đủ hai người.
      const savedForJoin = loadSavedRoom();
      if (savedForJoin && savedForJoin.code === code && savedForJoin.token) joinMsg.token = savedForJoin.token;
      if (!sendWs(joinMsg)) throw new Error("ws-send-failed");
      pendingTimer = window.setTimeout(() => {
        if (pendingKind !== "join") return;
        clearPending();
        setSubmitBusy("join", false);
        showJoinCodeError("Không nhận được phản hồi từ máy chủ. Hãy thử lại.");
      }, 8000);
    } catch {
      clearPending();
      setSubmitBusy("join", false);
      showDemoJoinResult(code);
    }
  }

  if (joinCode) {
    joinCode.addEventListener("input", () => {
      joinCode.value = joinCode.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
      const field = joinCode.closest(".field");
      if (field) field.classList.remove("has-error");
      const error = document.getElementById("join-code-error");
      if (error) error.hidden = true;
    });

    joinForm.addEventListener("submit", (event) => {
      event.preventDefault();
      submitJoinCode(joinCode.value);
    });
  }

  if (joinAgain) {
    joinAgain.addEventListener("click", () => {
      resetJoinDialog();
      joinCode.focus();
    });
  }

  [createLiveActions, joinLiveActions].forEach((container) => {
    if (!container) return;
    container.addEventListener("click", (event) => {
      const button = event.target.closest("[data-action]");
      if (!button || button.disabled) return;
      const action = button.dataset.action;
      document.querySelectorAll("[data-action]").forEach((el) => {
        el.disabled = true;
      });
      if (!sendWs({ type: "action", action })) {
        liveErrorMessage = "Mất kết nối tới máy chủ nên chưa gửi được thao tác.";
        renderLiveAll();
        ensureSocket().then(() => maybeResume()).catch(() => {});
      }
    });
  });

  chatPanels.forEach((panel) => {
    if (!panel.form || !panel.input) return;
    panel.input.addEventListener("input", () => {
      if (liveErrorMessage) {
        liveErrorMessage = "";
        renderLiveAll();
      }
    });
    panel.form.addEventListener("submit", (event) => {
      event.preventDefault();
      const text = panel.input.value.trim().slice(0, 300);
      if (!text) return;
      if (!sendWs({ type: "chat", text })) {
        liveErrorMessage = "Mất kết nối tới máy chủ nên chưa gửi được tin nhắn.";
        renderLiveAll();
        ensureSocket().then(() => maybeResume()).catch(() => {});
        return;
      }
      panel.input.value = "";
      panel.input.focus();
    });
  });

  function openRoomDialog(dialog) {
    if (!dialog) return;
    unreadChat = 0;
    barDismissed = false;
    openDialog(dialog);
    renderLiveBar();
  }

  if (liveBarOpen) {
    liveBarOpen.addEventListener("click", () => {
      barDismissed = false;
      if (roomOrigin === "create" && createDialog) {
        createForm.hidden = true;
        createResult.hidden = false;
        renderLiveAll();
        openRoomDialog(createDialog);
        if (copyCreated) copyCreated.focus({ preventScroll: true });
      } else if (roomOrigin === "join" && joinDialog) {
        joinForm.hidden = true;
        joinResult.hidden = false;
        renderLiveAll();
        openRoomDialog(joinDialog);
        if (joinAgain) joinAgain.focus({ preventScroll: true });
      }
    });
  }

  if (liveBarClose) {
    liveBarClose.addEventListener("click", () => {
      barDismissed = true;
      if (liveBar) liveBar.hidden = true;
    });
  }

  [createDialog, joinDialog].forEach((dialog) => {
    if (dialog) dialog.addEventListener("close", () => renderLiveBar());
  });

  updateCreateSummary();
  setConnStatus(liveEnabled ? "idle" : "demo");
  const initialInviteCode = getInviteRoomCode();
  const initialSavedRoom = loadSavedRoom();

  if (liveEnabled && initialSavedRoom) {
    if (initialInviteCode && initialInviteCode === initialSavedRoom.code) {
      openDialogOnResume = true;
    } else if (initialInviteCode && joinDialog && joinCode) {
      resetJoinDialog({ leave: false });
      joinCode.value = initialInviteCode;
      openRoomDialog(joinDialog);
    }
    ensureSocket().catch(() => scheduleReconnect());
  } else if (initialInviteCode && joinDialog && joinCode) {
    resetJoinDialog({ leave: false });
    joinCode.value = initialInviteCode;
    openRoomDialog(joinDialog);
    if (liveEnabled) {
      submitJoinCode(initialInviteCode);
    } else {
      joinCode.focus();
    }
  }


  /* Auth (email/password + OAuth qua Worker) and "Phòng của tôi" */

  const AUTH_TOKEN_KEY = "gdtg-auth-token";
  const AUTH_USER_KEY = "gdtg-auth-user";
  const API_BASE = (() => {
    if (!liveEnabled) return "";
    try {
      const parsed = new URL(WS_URL);
      parsed.protocol = parsed.protocol === "wss:" ? "https:" : "http:";
      return parsed.origin;
    } catch {
      return "";
    }
  })();

  const authDialog = document.getElementById("dialog-auth");
  const authForm = document.getElementById("auth-form");
  const authTitle = document.getElementById("auth-title");
  const authSubmit = document.getElementById("auth-submit");
  const authNameField = document.getElementById("auth-name-field");
  const authName = document.getElementById("auth-name");
  const authEmail = document.getElementById("auth-email");
  const authPassword = document.getElementById("auth-password");
  const authErrorEl = document.getElementById("auth-error");
  const authSuccessEl = document.getElementById("auth-success");
  const authCaptcha = document.getElementById("auth-captcha");
  const authOauth = document.getElementById("auth-oauth");
  const authGoogle = document.getElementById("auth-google");
  const authFacebook = document.getElementById("auth-facebook");
  const authChip = document.getElementById("auth-chip");
  const roomsDialog = document.getElementById("dialog-rooms");
  const roomsList = document.getElementById("rooms-list");
  const roomsEmpty = document.getElementById("rooms-empty");
  const roomsErrorEl = document.getElementById("rooms-error");
  const roomsRefresh = document.getElementById("rooms-refresh");
  const roomsLogout = document.getElementById("rooms-logout");

  let authToken = "";
  let authUser = null;
  let authMode = "login";
  let authConfigPromise = null;
  let turnstileLoaded = false;
  let turnstilePromise = null;
  let turnstileWidgetId = null;

  function loadAuthState() {
    try {
      authToken = window.localStorage.getItem(AUTH_TOKEN_KEY) || "";
      const raw = window.localStorage.getItem(AUTH_USER_KEY);
      authUser = raw ? JSON.parse(raw) : null;
      if (!authToken || !authUser || typeof authUser.email !== "string") {
        authToken = "";
        authUser = null;
      }
    } catch {
      authToken = "";
      authUser = null;
    }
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
    } catch {
      /* local storage is optional */
    }
  }

  function updateAuthUI() {
    document.querySelectorAll(".auth-open-btn").forEach((button) => {
      button.hidden = Boolean(authUser);
    });
    if (authChip) {
      const hasLocalRooms = loadMyRooms().length > 0;
      authChip.hidden = !authUser && !hasLocalRooms;
      authChip.textContent = authUser ? authUser.name || authUser.email : "Phòng của tôi";
      authChip.title = authUser ? authUser.email : "";
    }
  }

  async function apiFetch(path, options = {}) {
    if (!API_BASE) throw new Error("Máy chủ chưa được cấu hình đăng nhập (cần bản Cloudflare Worker).");
    const token = options.token !== undefined ? options.token : authToken;
    const res = await fetch(API_BASE + path, {
      method: options.method || "GET",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      body: options.body ? JSON.stringify(options.body) : undefined
    });
    let data = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    if (!res.ok) throw new Error((data && data.error) || `Yêu cầu thất bại (${res.status}).`);
    return data;
  }

  function loadAuthConfig() {
    if (!authConfigPromise) {
      authConfigPromise = apiFetch("/auth/config", { token: "" }).catch((error) => {
        authConfigPromise = null;
        throw error;
      });
    }
    return authConfigPromise;
  }

  function showAuthError(message) {
    if (!authErrorEl) return;
    authErrorEl.textContent = message || "";
    authErrorEl.hidden = !message;
  }

  function showAuthSuccess(message) {
    if (!authSuccessEl) return;
    authSuccessEl.textContent = message || "";
    authSuccessEl.hidden = !message;
  }

  function showRoomsError(message) {
    if (!roomsErrorEl) return;
    roomsErrorEl.textContent = message || "";
    roomsErrorEl.hidden = !message;
  }

  function setAuthMode(mode) {
    authMode = mode === "register" ? "register" : "login";
    document.querySelectorAll("[data-auth-mode]").forEach((button) => {
      button.setAttribute("aria-selected", String(button.dataset.authMode === authMode));
    });
    if (authNameField) authNameField.hidden = authMode !== "register";
    if (authTitle) authTitle.textContent = authMode === "register" ? "Đăng ký tài khoản" : "Đăng nhập";
    if (authSubmit) authSubmit.textContent = authMode === "register" ? "Đăng ký" : "Đăng nhập";
    if (authPassword) authPassword.autocomplete = authMode === "register" ? "new-password" : "current-password";
    showAuthError("");
    showAuthSuccess("");
  }

  function loadTurnstileScript() {
    if (turnstileLoaded) return Promise.resolve(true);
    if (!turnstilePromise) {
      turnstilePromise = new Promise((resolve) => {
        const script = document.createElement("script");
        script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
        script.async = true;
        script.defer = true;
        script.onload = () => {
          turnstileLoaded = true;
          resolve(true);
        };
        script.onerror = () => resolve(false);
        document.head.appendChild(script);
      });
    }
    return turnstilePromise;
  }

  async function renderCaptcha(config) {
    if (!authCaptcha) return;
    if (!config || !config.captchaSiteKey) {
      authCaptcha.hidden = true;
      return;
    }
    authCaptcha.hidden = false;
    const loaded = await loadTurnstileScript();
    if (!loaded || !window.turnstile || turnstileWidgetId !== null) return;
    try {
      turnstileWidgetId = window.turnstile.render(authCaptcha, { sitekey: config.captchaSiteKey });
    } catch {
      turnstileWidgetId = null;
    }
  }

  function getCaptchaToken() {
    try {
      if (window.turnstile && turnstileWidgetId !== null) return window.turnstile.getResponse(turnstileWidgetId) || "";
    } catch {
      /* ignore */
    }
    return "";
  }

  function resetCaptcha() {
    try {
      if (window.turnstile && turnstileWidgetId !== null) window.turnstile.reset(turnstileWidgetId);
    } catch {
      /* ignore */
    }
  }

  async function openAuthDialog() {
    if (!authDialog) return;
    setAuthMode(authMode);
    openDialog(authDialog);
    try {
      const config = await loadAuthConfig();
      const providers = config && config.providers ? config.providers : {};
      const returnTo = encodeURIComponent(window.location.origin + window.location.pathname);
      if (authOauth) authOauth.hidden = !(providers.google || providers.facebook);
      if (authGoogle) {
        authGoogle.hidden = !providers.google;
        if (providers.google) authGoogle.href = `${API_BASE}/auth/google?returnTo=${returnTo}`;
      }
      if (authFacebook) {
        authFacebook.hidden = !providers.facebook;
        if (providers.facebook) authFacebook.href = `${API_BASE}/auth/facebook?returnTo=${returnTo}`;
      }
      await renderCaptcha(config);
      if (authEmail) authEmail.focus();
    } catch (error) {
      showAuthError(error && error.message ? error.message : "Không tải được cấu hình đăng nhập.");
    }
  }

  function sendAuthOnOpen() {
    if (authToken) sendWs({ type: "auth", token: authToken });
  }

  function handleAuthOk(msg) {
    if (msg.user) {
      authUser = msg.user;
      try {
        window.localStorage.setItem(AUTH_USER_KEY, JSON.stringify(authUser));
      } catch {
        /* ignore */
      }
    }
    updateAuthUI();
  }

  function handleAuthError() {
    saveAuthState("", null);
    updateAuthUI();
  }

  async function logout() {
    try {
      await apiFetch("/auth/logout", { method: "POST", body: {} });
    } catch {
      /* vẫn đăng xuất cục bộ */
    }
    saveAuthState("", null);
    updateAuthUI();
    if (socketReady) sendWs({ type: "deauth" });
    if (roomsDialog && roomsDialog.open) closeDialog(roomsDialog);
  }

  async function refreshRooms() {
    if (!roomsList) return;
    showRoomsError("");
    roomsList.innerHTML = "";
    if (roomsEmpty) roomsEmpty.hidden = true;

    // Gộp phòng lưu trên thiết bị này (khách hoặc đã đăng nhập) với phòng của tài khoản trên máy chủ.
    const merged = new Map();
    for (const item of loadMyRooms()) {
      merged.set(item.code, { ...item, source: "local" });
    }

    if (authUser) {
      try {
        const data = await apiFetch("/rooms/mine");
        if (data.user) {
          authUser = data.user;
          try {
            window.localStorage.setItem(AUTH_USER_KEY, JSON.stringify(authUser));
          } catch {
            /* ignore */
          }
          updateAuthUI();
        }
        for (const room of Array.isArray(data.rooms) ? data.rooms : []) {
          const local = merged.get(room.code);
          merged.set(room.code, { ...room, token: local ? local.token : undefined, source: "server" });
        }
      } catch (error) {
        showRoomsError(error && error.message ? error.message : "Không tải được danh sách phòng từ máy chủ.");
      }
    }

    const rooms = [...merged.values()].sort(
      (a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime()
    );
    if (roomsEmpty) roomsEmpty.hidden = rooms.length > 0;
    for (const room of rooms) {
      const li = document.createElement("li");
      li.className = "room-item";
      const main = document.createElement("div");
      main.className = "room-item-main";
      const codeEl = document.createElement("div");
      codeEl.className = "room-item-code";
      codeEl.textContent = room.code;
      const meta = document.createElement("p");
      meta.className = "room-item-meta";
      const roleLabel = ROLE_LABELS[room.role] ? ROLE_LABELS[room.role].toLowerCase() : room.role;
      meta.textContent = `${statusLabel(room.status)} · ${formatVnd(room.amount)} · Bạn là ${roleLabel}${room.desc ? ` · ${room.desc}` : ""}`;
      main.append(codeEl, meta);
      const button = document.createElement("button");
      button.type = "button";
      const cancelled = room.status === "cancelled";
      button.className = cancelled ? "btn btn-secondary" : "btn btn-primary btn-sm";
      button.textContent = cancelled ? "Đã huỷ" : "Vào phòng";
      button.disabled = cancelled;
      button.addEventListener("click", () => {
        if (authUser && room.source === "server") resumeRoom(room.code);
        else resumeStoredRoom(room);
      });
      li.append(main, button);
      roomsList.appendChild(li);
    }
    updateAuthUI();
  }

  async function openRoomsDialog() {
    if (!roomsDialog) return;
    openDialog(roomsDialog);
    await refreshRooms();
  }

  async function resumeRoom(code) {
    if (!authUser) {
      openAuthDialog();
      return;
    }
    showRoomsError("");
    try {
      await ensureSocket();
      await waitForResumeIdle();
      pendingKind = "resumeUser";
      pendingPayload = { code };
      if (!sendWs({ type: "resumeUser", code })) throw new Error("ws-send-failed");
      pendingTimer = window.setTimeout(() => {
        if (pendingKind !== "resumeUser") return;
        clearPending();
        showRoomsError("Không nhận được phản hồi từ máy chủ. Hãy thử lại.");
      }, 8000);
    } catch {
      clearPending();
      showRoomsError("Không kết nối được máy chủ. Hãy kiểm tra Worker rồi thử lại.");
    }
  }

  // Quay lại phòng bằng token đã lưu trên thiết bị này (khách, hoặc phòng tạo trước khi đăng nhập).
  async function resumeStoredRoom(item) {
    if (!item || !item.code || !item.token) {
      showRoomsError("Phòng này chưa lưu thông tin quay lại trên thiết bị này. Hãy đăng nhập rồi vào lại bằng tài khoản.");
      return;
    }
    showRoomsError("");
    if (roomsDialog) closeDialog(roomsDialog);
    roomOrigin = item.origin === "create" ? "create" : "join";
    openDialogOnResume = true;
    try {
      await ensureSocket();
      await waitForResumeIdle();
      pendingKind = "resume";
      pendingPayload = { code: item.code, role: item.role, token: item.token };
      if (!sendWs({ type: "resume", code: item.code, role: item.role, token: item.token })) throw new Error("ws-send-failed");
      pendingTimer = window.setTimeout(() => {
        if (pendingKind !== "resume") return;
        clearPending();
        openDialogOnResume = false;
      }, 8000);
    } catch {
      clearPending();
      openDialogOnResume = false;
      showRoomsError("Không kết nối được máy chủ. Hãy thử mở lại Phòng của tôi.");
      if (roomsDialog) openDialog(roomsDialog);
    }
  }

  document.querySelectorAll(".auth-open-btn").forEach((button) => {
    button.addEventListener("click", () => {
      closeMobileMenu();
      openAuthDialog();
    });
  });
  if (authChip) authChip.addEventListener("click", () => openRoomsDialog());
  document.querySelectorAll("[data-auth-mode]").forEach((button) => {
    button.addEventListener("click", () => setAuthMode(button.dataset.authMode));
  });
  if (roomsRefresh) roomsRefresh.addEventListener("click", () => refreshRooms());
  if (roomsLogout) roomsLogout.addEventListener("click", () => logout());

  if (authForm) {
    authForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      showAuthError("");
      showAuthSuccess("");
      const email = authEmail.value.trim().toLowerCase();
      const password = authPassword.value;
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        showAuthError("Email không hợp lệ.");
        authEmail.focus();
        return;
      }
      if (password.length < 8) {
        showAuthError("Mật khẩu cần tối thiểu 8 ký tự.");
        authPassword.focus();
        return;
      }
      const previousLabel = authSubmit.textContent;
      authSubmit.disabled = true;
      authSubmit.textContent = "Đang xử lý…";
      try {
        const body = { email, password, turnstileToken: getCaptchaToken() || undefined };
        if (authMode === "register") body.name = authName.value.trim();
        const data = await apiFetch(authMode === "register" ? "/auth/register" : "/auth/login", {
          method: "POST",
          body,
          token: ""
        });
        saveAuthState(data.token, data.user);
        updateAuthUI();
        if (socketReady) sendWs({ type: "auth", token: data.token });
        closeDialog(authDialog);
      } catch (error) {
        showAuthError(error && error.message ? error.message : "Đăng nhập thất bại. Hãy thử lại.");
      } finally {
        authSubmit.disabled = false;
        authSubmit.textContent = previousLabel;
        resetCaptcha();
      }
    });
  }

  loadAuthState();
  updateAuthUI();
  (async () => {
    try {
      const hash = window.location.hash || "";
      const tokenMatch = hash.match(/auth_token=([^&]+)/);
      const errorMatch = hash.match(/auth_error=([^&]+)/);
      if (tokenMatch) {
        const token = decodeURIComponent(tokenMatch[1]);
        const data = await apiFetch("/auth/me", { token });
        saveAuthState(token, data.user);
        updateAuthUI();
        if (socketReady) sendWs({ type: "auth", token });
      }
      if (tokenMatch || errorMatch) {
        window.history.replaceState(null, "", window.location.pathname + window.location.search);
        if (errorMatch) {
          openAuthDialog();
          showAuthError(decodeURIComponent(errorMatch[1]));
        }
      }
    } catch {
      /* giữ trạng thái khách nếu không khôi phục được phiên */
    }
  })();

  /* Legal info dialog */

  const legalCopy = {
    terms: {
      title: "Điều khoản sử dụng",
      body: "Nội dung điều khoản sử dụng đang được hoàn thiện cho bản giao diện xem trước của GDTG. Khi GDTG vận hành chính thức, quyền và nghĩa vụ của người mua, người bán và GDTG sẽ được công bố đầy đủ tại đây."
    },
    privacy: {
      title: "Chính sách bảo mật",
      body: "Chính sách bảo mật đang được hoàn thiện cho bản giao diện xem trước. Trang này nối tới Cloudflare Worker được cấu hình sẵn: khi bạn tạo hoặc vào phòng, mã phòng, giá trị giao dịch, mô tả, trạng thái phòng và tin nhắn chat sẽ được gửi qua Worker để đồng bộ hai bên; dữ liệu phòng lưu trong Durable Object storage của Worker. Nếu không kết nối được máy chủ, trang chỉ hiển thị dữ liệu mẫu trong trình duyệt và không gửi dữ liệu phòng đi đâu."
    },
    disputes: {
      title: "Tranh chấp & hoàn tiền",
      body: "Quy trình tiếp nhận, đối chiếu và phân xử tranh chấp đang được hoàn thiện. Bản xem trước chưa xử lý tranh chấp thật; nội dung chi tiết sẽ được công bố trước khi vận hành."
    },
    prohibited: {
      title: "Hàng hoá bị cấm",
      body: "Danh mục hàng hoá và dịch vụ bị cấm giao dịch qua GDTG đang được hoàn thiện cho bản giao diện xem trước."
    }
  };

  const infoTitle = document.getElementById("info-title");
  const infoBody = document.getElementById("info-body");

  document.querySelectorAll("[data-legal]").forEach((button) => {
    button.addEventListener("click", () => {
      const item = legalCopy[button.dataset.legal];
      if (!item || !infoDialog) return;
      infoTitle.textContent = item.title;
      infoBody.textContent = item.body;
      openDialog(infoDialog);
    });
  });

  /* Open dialog triggers */

  function closeMobileMenu() {
    const menu = document.getElementById("mobile-menu");
    const toggle = document.querySelector(".menu-toggle");
    if (!menu || !toggle) return;
    menu.hidden = true;
    toggle.setAttribute("aria-expanded", "false");
    toggle.setAttribute("aria-label", "Mở menu");
    document.body.classList.remove("menu-open");
  }

  document.querySelectorAll("[data-open]").forEach((button) => {
    button.addEventListener("click", () => {
      closeMobileMenu();
      // Đang trong phòng thì mọi nút Tạo/Vào phòng trên header đều mở lại phòng hiện tại,
      // tuyệt đối không reset/rời phòng cũ. Chỉ "Rời phòng" trong dialog mới rời hẳn.
      if (hasLiveRoom()) {
        if (roomOrigin === "create" && createDialog) {
          createForm.hidden = true;
          createResult.hidden = false;
          renderLiveAll();
          openRoomDialog(createDialog);
          if (copyCreated) copyCreated.focus({ preventScroll: true });
        } else if (joinDialog) {
          joinForm.hidden = true;
          joinResult.hidden = false;
          renderLiveAll();
          openRoomDialog(joinDialog);
          if (joinAgain) joinAgain.focus({ preventScroll: true });
        }
        return;
      }
      if (button.dataset.open === "create") {
        if (currentRoom && roomOrigin === "create") {
          createForm.hidden = true;
          createResult.hidden = false;
          renderLiveAll();
          openRoomDialog(createDialog);
          if (copyCreated) copyCreated.focus({ preventScroll: true });
        } else {
          resetCreateDialog({ leave: false });
          openRoomDialog(createDialog);
          createAmount.focus();
          if (liveEnabled && !socketReady) ensureSocket().catch(() => {});
        }
      } else if (button.dataset.open === "join") {
        if (currentRoom && roomOrigin === "join") {
          joinForm.hidden = true;
          joinResult.hidden = false;
          renderLiveAll();
          openRoomDialog(joinDialog);
          if (joinAgain) joinAgain.focus({ preventScroll: true });
        } else {
          resetJoinDialog({ leave: false });
          openRoomDialog(joinDialog);
          joinCode.focus();
          if (liveEnabled && !socketReady) ensureSocket().catch(() => {});
        }
      }
    });
  });

  /* Mobile menu */

  const menuToggle = document.querySelector(".menu-toggle");
  const mobileMenu = document.getElementById("mobile-menu");

  if (menuToggle && mobileMenu) {
    menuToggle.addEventListener("click", () => {
      const isOpen = !mobileMenu.hidden;
      if (isOpen) {
        closeMobileMenu();
      } else {
        mobileMenu.hidden = false;
        menuToggle.setAttribute("aria-expanded", "true");
        menuToggle.setAttribute("aria-label", "Đóng menu");
        document.body.classList.add("menu-open");
      }
    });

    mobileMenu.querySelectorAll("a").forEach((link) => {
      link.addEventListener("click", closeMobileMenu);
    });

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !mobileMenu.hidden) closeMobileMenu();
    });

    window.addEventListener("resize", () => {
      if (window.innerWidth > 920 && !mobileMenu.hidden) closeMobileMenu();
    });
  }
})();
