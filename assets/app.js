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
    if (!dialog) return;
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

  /* Create room */

  const createForm = document.getElementById("create-form");
  const createResult = document.getElementById("create-result");
  const createAmount = document.getElementById("create-amount");
  const createNet = document.getElementById("create-net");
  const createFee = document.getElementById("create-fee");
  const createTotal = document.getElementById("create-total");
  const createdCode = document.getElementById("created-code");
  const createdSummary = document.getElementById("created-summary");
  const copyCreated = document.getElementById("copy-created");
  const createAgain = document.getElementById("create-again");
  const createName = document.getElementById("create-name");
  const createDesc = document.getElementById("create-desc");
  const createSubmit = document.getElementById("create-submit");
  const createRoomError = document.getElementById("create-room-error");

  function setBusy(button, busy, busyLabel, idleLabel) {
    if (!button) return;
    if (!button.dataset.idleLabel) button.dataset.idleLabel = button.textContent;
    if (busy) {
      button.disabled = true;
      button.classList.add("is-busy");
      button.textContent = busyLabel || "Đang gửi…";
    } else {
      button.disabled = false;
      button.classList.remove("is-busy");
      button.textContent = idleLabel || button.dataset.idleLabel || "";
    }
  }

  function updateCreateSummary() {
    if (!createAmount) return;
    const amount = parseVnd(createAmount.value);
    const fee = calcFee(amount);
    createNet.textContent = formatVnd(amount);
    createFee.textContent = formatVnd(fee);
    createTotal.textContent = formatVnd(amount + fee);
  }

  function resetCreateDialog() {
    if (!createForm) return;
    createForm.reset();
    createAmount.value = "";
    createForm.hidden = false;
    createResult.hidden = true;
    setBusy(createSubmit, false);
    if (createRoomError) {
      createRoomError.hidden = true;
      createRoomError.textContent = "";
    }
    const field = createAmount.closest(".field");
    field.classList.remove("has-error");
    document.getElementById("create-amount-error").hidden = true;
    updateCreateSummary();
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

  if (createForm) {
    createAmount.addEventListener("input", updateCreateSummary);

    createForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const amount = parseVnd(createAmount.value);
      if (amount <= 0) {
        const field = createAmount.closest(".field");
        field.classList.add("has-error");
        document.getElementById("create-amount-error").hidden = false;
        createAmount.focus();
        return;
      }

      const rt = window.GDTGRealtime;
      if (rt && await rt.waitOnline(2500)) {
        if (createRoomError) createRoomError.hidden = true;
        setBusy(createSubmit, true, "Đang tạo phòng…");
        try {
          const role = (createForm.querySelector('input[name="role"]:checked') || createForm.querySelector('input[name="role"]')).value;
          const room = await rt.createRoom({
            role,
            amount,
            desc: createDesc ? createDesc.value.trim() : "",
            name: createName ? createName.value.trim() : "",
          });
          closeDialog(createDialog);
          openLiveRoom(room);
          return;
        } catch (err) {
          setBusy(createSubmit, false);
          if (createRoomError) {
            createRoomError.textContent = err.message || "Không tạo được phòng.";
            createRoomError.hidden = false;
          }
          return;
        }
      }

      const fee = calcFee(amount);
      const code = generateCode();
      createdCode.innerHTML = "";
      for (const char of code) {
        const cell = document.createElement("span");
        cell.textContent = char;
        createdCode.appendChild(cell);
      }
      createdSummary.innerHTML =
        `<div class="ledger-row"><dt>Người bán nhận</dt><i class="leader" aria-hidden="true"></i><dd class="num">${formatVnd(amount)}</dd></div>` +
        `<div class="ledger-row"><dt>Phí dịch vụ</dt><i class="leader" aria-hidden="true"></i><dd class="num">${formatVnd(fee)}</dd></div>` +
        `<div class="ledger-row is-total"><dt>Người mua thanh toán</dt><i class="leader" aria-hidden="true"></i><dd class="num">${formatVnd(amount + fee)}</dd></div>`;
      copyCreated.textContent = "Sao chép mã";
      copyCreated.dataset.code = code;
      createForm.hidden = true;
      createResult.hidden = false;
      copyCreated.focus();
    });
  }

  if (copyCreated) {
    let copyTimer = null;
    copyCreated.addEventListener("click", async () => {
      const ok = await copyText(copyCreated.dataset.code || "");
      if (!ok) return;
      copyCreated.textContent = "Đã sao chép";
      window.clearTimeout(copyTimer);
      copyTimer = window.setTimeout(() => {
        copyCreated.textContent = "Sao chép mã";
      }, 1600);
    });
  }

  if (createAgain) {
    createAgain.addEventListener("click", () => {
      resetCreateDialog();
      createAmount.focus();
    });
  }

  /* Join room */

  const joinForm = document.getElementById("join-form");
  const joinResult = document.getElementById("join-result");
  const joinCode = document.getElementById("join-code");
  const joinCodeLabel = document.getElementById("join-code-label");
  const joinAgain = document.getElementById("join-again");
  const joinName = document.getElementById("join-name");
  const joinSubmit = document.getElementById("join-submit");
  const joinRoomError = document.getElementById("join-room-error");

  function resetJoinDialog() {
    if (!joinForm) return;
    joinForm.reset();
    joinCode.value = "";
    joinForm.hidden = false;
    joinResult.hidden = true;
    setBusy(joinSubmit, false);
    if (joinRoomError) {
      joinRoomError.hidden = true;
      joinRoomError.textContent = "";
    }
    const field = joinCode.closest(".field");
    field.classList.remove("has-error");
    document.getElementById("join-code-error").hidden = true;
  }

  if (joinCode) {
    joinCode.addEventListener("input", () => {
      joinCode.value = joinCode.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
      const field = joinCode.closest(".field");
      field.classList.remove("has-error");
      document.getElementById("join-code-error").hidden = true;
    });

    joinForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const code = joinCode.value.trim().toUpperCase();
      if (!/^[A-Z0-9]{8}$/.test(code)) {
        const field = joinCode.closest(".field");
        field.classList.add("has-error");
        document.getElementById("join-code-error").hidden = false;
        joinCode.focus();
        return;
      }

      const rt = window.GDTGRealtime;
      if (rt && await rt.waitOnline(2500)) {
        if (joinRoomError) joinRoomError.hidden = true;
        setBusy(joinSubmit, true, "Đang vào phòng…");
        try {
          const room = await rt.joinRoom({
            code,
            name: joinName ? joinName.value.trim() : "",
          });
          closeDialog(joinDialog);
          openLiveRoom(room);
          return;
        } catch (err) {
          setBusy(joinSubmit, false);
          if (joinRoomError) {
            joinRoomError.textContent = err.message || "Không vào được phòng.";
            joinRoomError.hidden = false;
          }
          return;
        }
      }

      joinCodeLabel.textContent = code;
      joinForm.hidden = true;
      joinResult.hidden = false;
      joinAgain.focus();
    });
  }

  if (joinAgain) {
    joinAgain.addEventListener("click", () => {
      resetJoinDialog();
      joinCode.focus();
    });
  }

  /* Legal info dialog */

  const legalCopy = {
    terms: {
      title: "Điều khoản sử dụng",
      body: "Nội dung điều khoản sử dụng đang được hoàn thiện cho bản giao diện xem trước của GDTG. Khi GDTG vận hành chính thức, quyền và nghĩa vụ của người mua, người bán và GDTG sẽ được công bố đầy đủ tại đây."
    },
    privacy: {
      title: "Chính sách bảo mật",
      body: "Chính sách bảo mật đang được hoàn thiện cho bản giao diện xem trước. Trang này chưa thu thập hay gửi dữ liệu cá nhân lên máy chủ; thao tác tạo phòng, nhập mã và tính phí chỉ chạy trong trình duyệt của bạn."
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
      if (button.dataset.open === "create") {
        resetCreateDialog();
        openDialog(createDialog);
        createAmount.focus();
      } else if (button.dataset.open === "join") {
        resetJoinDialog();
        openDialog(joinDialog);
        joinCode.focus();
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

  /* Live room (WebSocket) */

  const wsPill = document.getElementById("ws-pill");
  const wsPillText = document.getElementById("ws-pill-text");
  const roomDialog = document.getElementById("dialog-room");
  const roomCodeEl = document.getElementById("room-code");
  const roomStatusEl = document.getElementById("room-status");
  const roomStatusText = document.getElementById("room-status-text");
  const roomNetEl = document.getElementById("room-net");
  const roomFeeEl = document.getElementById("room-fee");
  const roomTotalEl = document.getElementById("room-total");
  const roomPartiesEl = document.getElementById("room-parties");
  const roomDescEl = document.getElementById("room-desc");
  const roomActionsEl = document.getElementById("room-actions");
  const roomNoteEl = document.getElementById("room-live-note");
  const roomTimelineEl = document.getElementById("room-timeline");
  const roomCopyBtn = document.getElementById("room-copy-code");
  const roomLeaveBtn = document.getElementById("room-leave");

  const rt = window.GDTGRealtime || null;
  let currentRoom = null;
  let liveBusyAction = null;
  let liveActionError = "";
  let liveRoomShown = false;

  const STATUS_KEY = {
    awaiting_payment: "awaiting",
    paid: "paid",
    shipped: "shipped",
    completed: "completed",
    cancelled: "cancelled",
  };

  function escapeHtml(text) {
    return String(text).replace(/[&<>"']/g, (ch) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    }[ch]));
  }

  function initialsOf(name) {
    const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return "?";
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function partyJoined(room, role) {
    return (room.events || []).some((e) => e.type === "joined" && e.role === role);
  }

  function roleLabel(role) {
    return role === "buyer" ? "Người mua" : "Người bán";
  }

  function renderParty(role, party, joined) {
    const name = (party && party.name) || "";
    const online = !!(party && party.online);
    const you = !!(party && party.you);
    const displayName = name || (you ? "Bạn" : "—");
    const presence = online ? "Đang online" : joined ? "Đã rời" : "Chờ tham gia";
    const presenceClass = online ? "room-party-presence is-online" : "room-party-presence";
    const nameClass = name ? "room-party-name" : "room-party-name is-pending";
    const suffix = you ? " · bạn" : "";
    return `
      <div class="room-party">
        <span class="monogram" aria-hidden="true">${escapeHtml(initialsOf(name))}</span>
        <div>
          <span class="party-role">${roleLabel(role)}</span>
          <span class="room-party-meta">
            <span class="${nameClass}">${escapeHtml(displayName)}${escapeHtml(suffix)}</span>
          </span>
          <span class="${presenceClass}">${presence}</span>
        </div>
      </div>`;
  }

  function renderTimeline(room) {
    const events = (room.events || []).slice().sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, 20);
    if (!events.length) {
      roomTimelineEl.innerHTML = `<li class="tl-empty">Chưa có hoạt động</li>`;
      return;
    }
    roomTimelineEl.innerHTML = events.map((e) => {
      const time = (() => {
        try {
          return new Date(e.at).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
        } catch {
          return "";
        }
      })();
      return `<li class="tl-item"><span class="tl-time">${escapeHtml(time)}</span><span class="tl-text">${escapeHtml(e.text)}</span></li>`;
    }).join("");
  }

  function renderActions(room) {
    const you = room.you;
    const status = room.status;
    const hints = {
      awaiting_payment: you === "seller" ? "Đang chờ người mua thanh toán…" : "",
      paid: you === "buyer" ? "Đang chờ người bán bàn giao…" : "",
      shipped: you === "seller" ? "Đang chờ người mua xác nhận…" : "",
    };

    if (status === "completed") {
      roomActionsEl.innerHTML = `<span class="room-note-line">Phòng đã hoàn tất — tiền đã được chuyển cho người bán.</span>`;
      return;
    }
    if (status === "cancelled") {
      roomActionsEl.innerHTML = `<span class="room-note-line">Phòng đã bị huỷ.</span>`;
      return;
    }

    let html = "";
    const hint = hints[status] || "";
    if (you === "buyer" && status === "awaiting_payment") {
      html += `<button class="btn btn-primary" type="button" data-room-action="pay">${liveBusyAction === "pay" ? "Đang xử lý…" : "Xác nhận đã thanh toán"}</button>`;
    }
    if (you === "seller" && status === "paid") {
      html += `<button class="btn btn-primary" type="button" data-room-action="ship">${liveBusyAction === "ship" ? "Đang xử lý…" : "Xác nhận đã bàn giao"}</button>`;
    }
    if (you === "buyer" && status === "shipped") {
      html += `<button class="btn btn-primary" type="button" data-room-action="confirm">${liveBusyAction === "confirm" ? "Đang xử lý…" : "Xác nhận đã nhận & tất toán"}</button>`;
    }
    if ((you === "buyer" || you === "seller") && (status === "awaiting_payment" || status === "paid")) {
      html += `<button class="btn btn-ghost btn-sm" type="button" data-room-action="cancel">Huỷ phòng</button>`;
    }
    if (hint && !liveBusyAction) {
      html += `<span class="room-note-line">${escapeHtml(hint)}</span>`;
    }
    if (liveActionError) {
      html += `<span class="room-note-line" style="color:#b42318">${escapeHtml(liveActionError)}</span>`;
    }
    roomActionsEl.innerHTML = html || `<span class="room-note-line">Đang cập nhật…</span>`;

    roomActionsEl.querySelectorAll("[data-room-action]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const action = btn.dataset.roomAction;
        if (liveBusyAction) return;
        if (action === "cancel" && !window.confirm("Bạn có chắc muốn huỷ phòng này?")) return;
        liveBusyAction = action;
        liveActionError = "";
        renderActions(currentRoom);
        try {
          await rt.sendAction(action);
        } catch (err) {
          liveActionError = err.message || "Không thực hiện được thao tác.";
        } finally {
          liveBusyAction = null;
          renderActions(currentRoom);
        }
      });
    });
  }

  function renderRoom(room) {
    currentRoom = room;
    if (!room) return;
    const key = STATUS_KEY[room.status] || "awaiting";
    roomStatusEl.className = "status status-" + key;
    roomStatusText.textContent = room.statusLabel || "—";
    roomCodeEl.textContent = room.code || "";

    roomNetEl.textContent = formatVnd(room.amount || 0);
    roomFeeEl.textContent = formatVnd(room.fee || 0);
    roomTotalEl.textContent = formatVnd(room.total || 0);

    roomPartiesEl.innerHTML =
      renderParty("buyer", room.buyer, partyJoined(room, "buyer")) +
      renderParty("seller", room.seller, partyJoined(room, "seller"));

    if (room.desc) {
      roomDescEl.hidden = false;
      roomDescEl.textContent = room.desc;
    } else {
      roomDescEl.hidden = true;
      roomDescEl.textContent = "";
    }

    roomNoteEl.textContent = room.status === "completed"
      ? "Phòng đã hoàn tất — tiền đã được chuyển cho người bán (mô phỏng)."
      : room.status === "cancelled"
        ? "Phòng đã bị huỷ (mô phỏng)."
        : "Chế độ mô phỏng — chưa có tiền thật được chuyển. Dùng hai cửa sổ hoặc hai thiết bị để thử hai vai trò.";

    renderTimeline(room);
    renderActions(room);
    renderPill();
  }

  function renderPill() {
    if (!wsPill) return;
    if (!rt) {
      wsPill.hidden = true;
      return;
    }
    const st = rt.state;
    wsPill.hidden = false;
    wsPill.classList.remove("ws-pill--online", "ws-pill--connecting", "ws-pill--offline");
    if (st === "online") {
      wsPill.classList.add("ws-pill--online");
      const code = currentRoom ? currentRoom.code : "";
      wsPillText.textContent = code ? `Phòng: ${code}` : "Trực tiếp";
      wsPill.setAttribute("aria-label", code ? `Phòng ${code} — nhấn để mở phòng` : "Đang kết nối — nhấn để xem lại");
      wsPill.title = code ? "Mở phòng giao dịch" : "Đã kết nối đến máy chủ GDTG";
    } else if (st === "connecting") {
      wsPill.classList.add("ws-pill--connecting");
      wsPillText.textContent = "Đang kết nối…";
      wsPill.removeAttribute("aria-label");
      wsPill.title = "Đang kết nối đến máy chủ GDTG…";
    } else {
      wsPill.classList.add("ws-pill--offline");
      wsPillText.textContent = "Xem trước";
      wsPill.removeAttribute("aria-label");
      wsPill.title = "Chưa kết nối đến máy chủ — nhấn để thử lại";
    }
  }

  function openLiveRoom(room) {
    currentRoom = room;
    renderRoom(room);
    if (liveRoomShown) return; // đã mở — chỉ làm mới nội dung
    liveRoomShown = true;
    openDialog(roomDialog);
  }

  if (wsPill) {
    wsPill.addEventListener("click", () => {
      if (!rt) return;
      if (rt.state === "online" && currentRoom) {
        liveRoomShown = true;
        renderRoom(currentRoom);
        openDialog(roomDialog);
        return;
      }
      rt.retry();
    });
  }

  if (rt && roomDialog) {
    roomDialog.addEventListener("close", () => { liveRoomShown = false; });
    rt.onState(() => renderPill());
    rt.onRoom((room) => {
      currentRoom = room;
      if (liveRoomShown) {
        renderRoom(room);
      } else {
        renderPill();
      }
    });
    rt.onError((message) => {
      // lỗi không kèm thao tác — hiện cảnh báo nếu phòng đang mở
      if (liveRoomShown && currentRoom) {
        liveActionError = message;
        renderActions(currentRoom);
      }
    });
  }

  if (roomCopyBtn) {
    let copyTimer = null;
    roomCopyBtn.addEventListener("click", async () => {
      if (!currentRoom) return;
      const ok = await copyText(currentRoom.code);
      if (!ok) return;
      roomCopyBtn.textContent = "Đã sao chép";
      window.clearTimeout(copyTimer);
      copyTimer = window.setTimeout(() => {
        roomCopyBtn.textContent = "Sao chép mã";
      }, 1600);
    });
  }

  if (roomLeaveBtn) {
    roomLeaveBtn.addEventListener("click", () => {
      if (!rt) return;
      rt.leaveRoom();
      currentRoom = null;
      liveActionError = "";
      liveBusyAction = null;
      liveRoomShown = false;
      closeDialog(roomDialog);
      renderPill();
    });
  }
})();
