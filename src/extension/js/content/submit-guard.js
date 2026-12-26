/**
 * Submit Guard: intercepts "Pass" / "Complete" button clicks on QA & Labeling pages
 * and shows a confirmation modal ("Đã check Warning và Tool chưa mà nộp ?")
 * requiring a checkbox + "OKE" click before allowing submission.
 */
(function () {
  "use strict";

  if (window.__FC_SUBMIT_GUARD_BOUND__) return;
  window.__FC_SUBMIT_GUARD_BOUND__ = true;

  var C = globalThis.__FC_CONTENT__;
  var bypassUntil = 0;
  var activeModalEl = null;

  function isPassOrCompleteButton(el) {
    if (!el || typeof el.closest !== "function") return null;
    var btn = el.closest("button.task-submit-btn");
    if (!btn) return null;
    if (btn.classList.contains("ant-btn-dangerous")) return null;
    var txt = (btn.textContent || "").trim().toLowerCase();
    if (txt === "fail") return null;
    return btn;
  }

  function closeSubmitGuardModal() {
    if (activeModalEl) {
      try { activeModalEl.remove(); } catch (e) {}
      activeModalEl = null;
    }
  }

  function openSubmitGuardModal(targetBtn) {
    closeSubmitGuardModal();

    var imgUrl = "";
    try {
      if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.getURL) {
        imgUrl = chrome.runtime.getURL("icons/cat-hammer.png");
      }
    } catch (e) {}

    var overlay = document.createElement("div");
    overlay.id = "fc-submit-guard-modal";
    overlay.style.cssText = [
      "position:fixed",
      "inset:0",
      "z-index:2147483647",
      "background:rgba(15,23,42,0.58)",
      "display:flex",
      "align-items:center",
      "justify-content:center",
      "padding:20px",
      "font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif",
      "animation:fcGuardFadeIn 0.18s ease-out"
    ].join(";");

    var style = document.createElement("style");
    style.textContent =
      "@keyframes fcGuardFadeIn{from{opacity:0}to{opacity:1}}" +
      "@keyframes fcGuardPop{from{opacity:0;transform:scale(0.92) translateY(10px)}to{opacity:1;transform:scale(1) translateY(0)}}" +
      "@keyframes fcCatBob{0%,100%{transform:translateY(0) rotate(-1deg)}50%{transform:translateY(-6px) rotate(1.5deg)}}" +
      "#fc-guard-card{width:100%;max-width:420px;background:linear-gradient(180deg,#ffffff 0%,#f4f8ff 100%);border:1px solid rgba(255,255,255,0.95);border-radius:22px;padding:24px 24px 20px;box-shadow:0 24px 60px rgba(15,23,42,0.22),0 0 0 1px rgba(2,132,199,0.14);text-align:center;color:#0f172a;animation:fcGuardPop 0.22s cubic-bezier(.22,1,.36,1)}" +
      "#fc-guard-cat{width:128px;height:128px;border-radius:20px;object-fit:cover;margin:0 auto 14px;display:block;box-shadow:0 12px 28px rgba(2,132,199,0.18);border:2px solid #ffffff;animation:fcCatBob 2.4s ease-in-out infinite}" +
      "#fc-guard-title{margin:0 0 8px;font-size:18px;font-weight:800;letter-spacing:-0.02em;background:linear-gradient(135deg,#0f172a 15%,#0284c7 65%,#4f46e5 100%);-webkit-background-clip:text;-webkit-text-fill-color:transparent}" +
      "#fc-guard-desc{margin:0 0 16px;font-size:13px;line-height:1.55;color:#475569}" +
      "#fc-guard-check-wrap{display:flex;align-items:center;gap:10px;text-align:left;padding:11px 13px;border-radius:12px;background:#ffffff;border:1px solid #cbd5e1;cursor:pointer;margin-bottom:16px;transition:all 0.16s ease}" +
      "#fc-guard-check-wrap:hover{border-color:#0284c7;background:#f0f9ff}" +
      "#fc-guard-checkbox{width:18px;height:18px;accent-color:#0284c7;cursor:pointer;flex:none;margin:0}" +
      "#fc-guard-check-text{font-size:13px;font-weight:600;color:#1e293b;user-select:none}" +
      "#fc-guard-actions{display:flex;gap:10px}" +
      ".fc-guard-btn{flex:1;padding:11px 14px;border-radius:11px;font-size:13px;font-weight:700;cursor:pointer;transition:all 0.16s ease;border:none}" +
      "#fc-guard-cancel{background:#f1f5f9;color:#334155;border:1px solid #cbd5e1}" +
      "#fc-guard-cancel:hover{background:#e2e8f0}" +
      "#fc-guard-ok{background:linear-gradient(135deg,#0284c7,#4f46e5);color:#ffffff;box-shadow:0 8px 20px rgba(2,132,199,0.28)}" +
      "#fc-guard-ok:disabled{opacity:0.45;cursor:not-allowed;box-shadow:none}" +
      "#fc-guard-ok:not(:disabled):hover{filter:brightness(1.06);transform:translateY(-1px)}";

    var card = document.createElement("div");
    card.id = "fc-guard-card";
    card.innerHTML =
      (imgUrl ? '<img id="fc-guard-cat" src="' + imgUrl + '" alt="QA Cat" />' : "") +
      '<h3 id="fc-guard-title">Đã check Warning và Tool chưa mà nộp?</h3>' +
      '<p id="fc-guard-desc">Hãy chắc chắn bạn đã kiểm tra hết <strong>Warning</strong> của hệ thống và chạy quét <strong>Tool Labeling Helper</strong> trước khi bấm nộp bài.</p>' +
      '<label id="fc-guard-check-wrap">' +
      '  <input type="checkbox" id="fc-guard-checkbox" />' +
      '  <span id="fc-guard-check-text">Tôi xác nhận đã check đầy đủ Warning và Tool</span>' +
      '</label>' +
      '<div id="fc-guard-actions">' +
      '  <button type="button" class="fc-guard-btn" id="fc-guard-cancel">Quay lại kiểm tra</button>' +
      '  <button type="button" class="fc-guard-btn" id="fc-guard-ok" disabled>OKE, Nộp bài!</button>' +
      '</div>';

    overlay.appendChild(style);
    overlay.appendChild(card);
    document.body.appendChild(overlay);
    activeModalEl = overlay;

    var checkbox = card.querySelector("#fc-guard-checkbox");
    var okBtn = card.querySelector("#fc-guard-ok");
    var cancelBtn = card.querySelector("#fc-guard-cancel");

    checkbox.addEventListener("change", function () {
      okBtn.disabled = !checkbox.checked;
    });

    cancelBtn.addEventListener("click", closeSubmitGuardModal);
    overlay.addEventListener("click", function (ev) {
      if (ev.target === overlay) closeSubmitGuardModal();
    });

    okBtn.addEventListener("click", function () {
      if (!checkbox.checked) return;
      closeSubmitGuardModal();
      bypassUntil = Date.now() + 2500;
      var btnToClick = (targetBtn && targetBtn.isConnected)
        ? targetBtn
        : document.querySelector("button.task-submit-btn:not(.ant-btn-dangerous)");
      if (btnToClick) {
        btnToClick.click();
      }
    });
  }

  document.addEventListener("click", function (ev) {
    if (!ev || !ev.isTrusted) return;
    if (Date.now() < bypassUntil) return;
    if (C && typeof C.isLicenseValid === "function" && !C.isLicenseValid()) return;
    var btn = isPassOrCompleteButton(ev.target);
    if (!btn) return;

    ev.preventDefault();
    ev.stopPropagation();
    ev.stopImmediatePropagation();
    openSubmitGuardModal(btn);
  }, true);
})();
