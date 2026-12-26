/**
 * Content script entrypoint: exposes FrameCounterContent and wires observers/listeners.
 */
(function () {
  "use strict";

  var C = globalThis.__FC_CONTENT__;
  if (!C) return;

  var observeStarted = false;

  var VI_DIACRITIC_RE = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i;
  var CATEGORY_VI_MAP = {
    "car": "Sedan",
    "car-door": "Cửa xe",
    "suv": "SUV",
    "pickup": "Xe bán tải",
    "minibus": "Xe bánh mì",
    "bus": "Xe buýt",
    "truck": "Xe tải",
    "truck-with-container": "Xe chở hàng",
    "oil": "Xe chở xăng dầu",
    "head": "Đầu xe lớn",
    "trailer": "Xe đầu kéo, rơ moóc",
    "trailer-with-container": "Xe đầu kéo rơ moóc với thùng container",
    "oil-trailer": "Xe đầu kéo rơ moóc với bồn chở xăng dầu",
    "hand-head": "Đầu xe rơ moóc",
    "hand-tail": "Đuôi xe rơ moóc",
    "others": "Xe khác",
    "motorcycle-trailer": "Rơ moóc xe máy",
    "bicycle-trailer": "Rơ moóc xe đạp",
    "other trailer": "Rơ moóc đặc biệt",
    "other-trailer": "Rơ moóc đặc biệt",
    "bicycle-without-person": "Xe đạp không người",
    "motorcycle-without-person": "Xe máy không người",
    "tricycle-without-person": "Xe ba bánh không người",
    "crowd": "Đám đông",
    "person": "Người đi bộ",
    "bicycle": "Người đạp xe đạp",
    "motor": "Người đi xe máy",
    "tricycle": "Người đi xe ba bánh",
    "cone": "Cọc tiêu",
    "water-horse": "Rào chắn nước",
    "barrier": "Chướng ngại vật",
    "crash-pile": "Cọc chắn va chạm",
    "road-safety-barrel": "Thùng chống va chạm",
    "warning-triangle": "Tam giác cảnh báo",
    "stroller-stoped": "Xe đẩy trẻ em (không người)",
    "stroller-stopped": "Xe đẩy trẻ em (không người)",
    "stroller": "Xe đẩy trẻ em (có người)",
    "handcart-stoped": "Xe đẩy",
    "handcart-stopped": "Xe đẩy",
    "group-handcart-stoped": "Một đống xe đẩy",
    "group-handcart-stopped": "Một đống xe đẩy",
    "handcart": "Xe đẩy (có người)",
    "dummy": "Hình nộm",
    "dummy_cyclist": "Hình nộm xe đạp, xe máy",
    "dummy_car": "Hình nộm oto",
    "animal": "Động vật",
    "unknow": "Éo biết",
    "unknown": "Éo biết",
    "difficulty": "Khó vcl"
  };

  var ISSUE_TYPE_VI_LIST = [
    { en: "Validity error", vi: "Có lỗi hợp lệ" },
    { en: "Occlusion attribute error", vi: "Lỗi thuộc tính che khuất" },
    { en: "Bounding box not aligned", vi: "Khung không khớp" },
    { en: "Missing keypoints", vi: "Thiếu điểm" },
    { en: "Incorrect class label", vi: "Phân loại sai" },
    { en: "Dynamic/static classification error", vi: "Lỗi thuộc tính động / tĩnh" },
    { en: "Incorrect towing attribute", vi: "Lỗi thuộc tính kéo / bị kéo" },
    { en: "Direction error", vi: "Sai hướng" },
    { en: "CIPO error", vi: "Lỗi CIPO" },
    { en: "Size error", vi: "Sai kích thước" },
    { en: "Municipal vehicle attribute error", vi: "Lỗi thuộc tính xe công vụ" },
    { en: "Unreasonable inference", vi: "Kích thước tưởng tượng không hợp lý" },
    { en: "Cargo attribute error", vi: "Lỗi thuộc tính hàng hóa" },
    { en: "ID inconsistency", vi: "ID không đồng nhất" },
    { en: "Overlapping bounding boxes", vi: "Khung chồng chéo" },
    { en: "Not associated", vi: "Chưa liên kết" },
    { en: "Empty attribute", vi: "Thuộc tính trống" },
    { en: "Duplicate annotation", vi: "Thừa nhãn" },
    { en: "Bounding box on motion blur", vi: "Đóng khung tàn ảnh" },
    { en: "Trajectory jitter", vi: "Sai quỹ đạo" },
    { en: "Skewed bounding box", vi: "Khung cong" },
    { en: "Frame attribute error", vi: "Sai phân loại đường" },
    { en: "Missing annotation", vi: "Thiếu nhãn" }
  ];

  var ISSUE_TYPE_VI_MAP = {};
  for (var itIdx = 0; itIdx < ISSUE_TYPE_VI_LIST.length; itIdx++) {
    ISSUE_TYPE_VI_MAP[ISSUE_TYPE_VI_LIST[itIdx].en.toLowerCase()] = ISSUE_TYPE_VI_LIST[itIdx].vi;
  }

  function stripViAccents_(str) {
    return String(str || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/g, "d")
      .replace(/Đ/g, "D")
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim();
  }

  var categoryOverlayTimer = null;
  var categorySidebarDetected = false;

  function resolveCategoryViLabel_(rawTitle) {
    if (!rawTitle || typeof rawTitle !== "string") return null;
    var trimmed = rawTitle.trim();
    if (!trimmed) return null;
    if (trimmed.toLowerCase() === "missing") return null;
    if (VI_DIACRITIC_RE.test(trimmed)) return null;
    if (trimmed.indexOf("水马区域") !== -1) return "Khu vực rào chắn nước";
    var m = trimmed.match(/([a-zA-Z0-9][a-zA-Z0-9 _\/-]*)$/);
    if (!m) return null;
    var key = m[1].trim().replace(/\s+/g, " ").toLowerCase();
    var mapped = CATEGORY_VI_MAP[key] || ISSUE_TYPE_VI_MAP[key];
    if (!mapped || mapped === trimmed) return null;
    return mapped;
  }

  function ensureCategoryViStyle_(doc) {
    if (!doc || doc.getElementById("__fc_vi_cat_overlay_css__")) return;
    var style = doc.createElement("style");
    style.id = "__fc_vi_cat_overlay_css__";
    style.textContent = [
      'html:not([data-fc-ui-language="zh-CN"]) .b-Sidebar__category-header[data-fc-vi-label] {',
      "  position: relative !important;",
      "  color: transparent !important;",
      "}",
      'html:not([data-fc-ui-language="zh-CN"]) .b-Sidebar__category-header[data-fc-vi-label] > .b-Sidebar__category-info {',
      "  color: #e6e6e6;",
      "}",
      'html:not([data-fc-ui-language="zh-CN"]) .b-Sidebar__category-header[data-fc-vi-label]::after {',
      "  content: attr(data-fc-vi-label);",
      "  position: absolute;",
      "  left: 32px;",
      "  right: 26px;",
      "  top: 50%;",
      "  transform: translateY(-50%);",
      "  color: #f0f0f0;",
      "  font-size: 14px;",
      "  font-weight: 400;",
      "  line-height: 1.25;",
      "  white-space: nowrap;",
      "  overflow: hidden;",
      "  text-overflow: ellipsis;",
      "  pointer-events: none;",
      "  text-align: left;",
      "}",
      'html:not([data-fc-ui-language="zh-CN"]) .ant-select-item-option-content[data-fc-vi-suffix]::after {',
      '  content: " — " attr(data-fc-vi-suffix);',
      "  color: #0369a1;",
      "  font-weight: 600;",
      "}",
      'html:not([data-fc-ui-language="zh-CN"]) .shape-move-exchange-form .ant-select-selection-item[data-fc-vi-suffix]::after,',
      'html:not([data-fc-ui-language="zh-CN"]) .ant-select-selection-item-content[data-fc-vi-suffix]::after,',
      'html:not([data-fc-ui-language="zh-CN"]) .ant-select-selection-item[data-fc-vi-suffix]::after {',
      '  content: " — " attr(data-fc-vi-suffix);',
      "  color: #38bdf8;",
      "  font-weight: 600;",
      "}",
      ".fc-qa-vi-suggest {",
      "  position: fixed;",
      "  z-index: 2147483646;",
      "  background: #ffffff;",
      "  color: #0f172a;",
      "  border: 1px solid #cbd5e1;",
      "  border-radius: 6px;",
      "  box-shadow: 0 10px 28px rgba(15, 23, 42, 0.28);",
      "  max-height: 260px;",
      "  overflow-y: auto;",
      "  padding: 4px 0;",
      "  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;",
      "}",
      ".fc-qa-vi-suggest-item {",
      "  padding: 7px 12px;",
      "  cursor: pointer;",
      "  font-size: 13px;",
      "  line-height: 1.35;",
      "  display: flex;",
      "  align-items: center;",
      "  justify-content: space-between;",
      "  gap: 10px;",
      "}",
      ".fc-qa-vi-suggest-item:hover, .fc-qa-vi-suggest-item.is-active {",
      "  background: #e0f2fe;",
      "}",
      ".fc-qa-vi-suggest-vi {",
      "  color: #0369a1;",
      "  font-weight: 600;",
      "}",
      ".fc-qa-vi-suggest-en {",
      "  color: #64748b;",
      "  font-size: 12px;",
      "}",
      'html[data-fc-ui-language="zh-CN"] .fc-qa-vi-trans-box {',
      "  display: none !important;",
      "}",
      ".fc-qa-vi-trans-box {",
      "  margin-top: 10px;",
      "  padding: 8px 11px;",
      "  border-radius: 6px;",
      "  background: rgba(14, 165, 233, 0.14);",
      "  border: 1px solid rgba(56, 189, 248, 0.35);",
      "  color: #e0f2fe;",
      "  font-size: 13px;",
      "  line-height: 1.45;",
      "  user-select: text;",
      "  white-space: pre-wrap;",
      "  word-break: break-word;",
      "}",
      ".fc-qa-vi-trans-label {",
      "  color: #38bdf8;",
      "  font-weight: 700;",
      "  margin-right: 6px;",
      "}"
    ].join("\n");
    (doc.head || doc.documentElement).appendChild(style);
  }

  var ZH_CHAR_RE = /[\u4e00-\u9fff]/;
  var ZH_DOMAIN_GLOSSARY = [
    ["无人电动-摩托车", "Xe máy không người"],
    ["电动-摩托车（有人）", "Người đi xe máy"],
    ["无人三轮车", "Xe ba bánh không người"],
    ["无人自行车", "Xe đạp không người"],
    ["无人摩托车", "Xe máy không người"],
    ["无人电动车", "Xe máy không người"],
    ["自行车（有人）", "Người đạp xe đạp"],
    ["三轮车（有人）", "Người đi xe ba bánh"],
    ["婴儿车（有人）", "Xe đẩy trẻ em (có người)"],
    ["手推车（有人）", "Xe đẩy (có người)"],
    ["一堆手推车", "Một đống xe đẩy"],
    ["异型拖挂车", "Rơ moóc đặc biệt"],
    ["油罐车-挂车", "Xe đầu kéo rơ moóc với bồn chở xăng dầu"],
    ["货车-挂车", "Xe đầu kéo rơ moóc với thùng container"],
    ["卡车-挂车", "Xe đầu kéo, rơ moóc"],
    ["轿车-小汽车", "Sedan"],
    ["公交车-客车", "Xe buýt"],
    ["摩托车拖挂", "Rơ moóc xe máy"],
    ["自行车拖挂", "Rơ moóc xe đạp"],
    ["三角警示牌", "Tam giác cảnh báo"],
    ["水马区域", "Khu vực rào chắn nước"],
    ["大车车头", "Đầu xe lớn"],
    ["挂车车头", "Đầu xe rơ moóc"],
    ["挂车车尾", "Đuôi xe rơ moóc"],
    ["其他车辆", "Xe khác"],
    ["假骑行人", "Hình nộm xe đạp, xe máy"],
    ["面包车", "Xe bánh mì"],
    ["小汽车", "Sedan"],
    ["公交车", "Xe buýt"],
    ["油罐车", "Xe chở xăng dầu"],
    ["障碍物", "Chướng ngại vật"],
    ["防撞柱", "Cọc chắn va chạm"],
    ["防撞桶", "Thùng chống va chạm"],
    ["婴儿车", "Xe đẩy trẻ em"],
    ["手推车", "Xe đẩy"],
    ["三轮车", "Xe ba bánh"],
    ["自行车", "Xe đạp"],
    ["摩托车", "Xe máy"],
    ["电动车", "Xe điện"],
    ["轿车", "Sedan"],
    ["车门", "Cửa xe"],
    ["皮卡", "Xe bán tải"],
    ["客车", "Xe buýt"],
    ["卡车", "Xe tải"],
    ["货车", "Xe chở hàng"],
    ["挂车", "Rơ moóc"],
    ["人群", "Đám đông"],
    ["行人", "Người đi bộ"],
    ["锥桶", "Cọc tiêu"],
    ["水马", "Rào chắn nước"],
    ["假人", "Hình nộm"],
    ["假车", "Hình nộm oto"],
    ["动物", "Động vật"]
  ];

  var zhViLocalCache = {};

  function applyZhDomainGlossary_(text) {
    var out = String(text || "");
    for (var i = 0; i < ZH_DOMAIN_GLOSSARY.length; i++) {
      var pair = ZH_DOMAIN_GLOSSARY[i];
      if (out.indexOf(pair[0]) !== -1) {
        out = out.split(pair[0]).join(pair[1]);
      }
    }
    return out;
  }

  function translateQaTextZhToVi_(rawText, cb) {
    var clean = String(rawText || "").trim();
    if (!clean || !ZH_CHAR_RE.test(clean)) {
      cb("");
      return;
    }
    if (zhViLocalCache[clean]) {
      cb(zhViLocalCache[clean]);
      return;
    }
    var glossaryOut = applyZhDomainGlossary_(clean);
    if (!ZH_CHAR_RE.test(glossaryOut)) {
      zhViLocalCache[clean] = glossaryOut;
      cb(glossaryOut);
      return;
    }
    var done = false;
    function finish(resText) {
      if (done) return;
      done = true;
      var finalOut = (resText && String(resText).trim()) || glossaryOut;
      if (finalOut) zhViLocalCache[clean] = finalOut;
      cb(finalOut);
    }
    var bridge = null;
    try {
      if (window.electronBridge && typeof window.electronBridge.translateZhToVi === "function") {
        bridge = window.electronBridge;
      } else if (window.parent && window.parent !== window && window.parent.electronBridge && typeof window.parent.electronBridge.translateZhToVi === "function") {
        bridge = window.parent.electronBridge;
      } else if (window.top && window.top !== window && window.top.electronBridge && typeof window.top.electronBridge.translateZhToVi === "function") {
        bridge = window.top.electronBridge;
      }
    } catch (eBridgeFind) {}

    if (bridge) {
      try {
        bridge.translateZhToVi(glossaryOut).then(function (r) {
          finish(r && r.ok ? r.translated : "");
        }).catch(function () { finish(""); });
        return;
      } catch (eBridge) {}
    }
    try {
      var rt = C.fcTryGetRuntime();
      if (rt && typeof rt.sendMessage === "function") {
        rt.sendMessage({ type: "FC_TRANSLATE_ZH_VI", text: glossaryOut }, function (r) {
          finish(r && r.ok ? r.translated : "");
        });
        return;
      }
    } catch (eRt) {}
    finish("");
  }

  function renderQaTransBox_(doc, container, afterEl, srcKey, issueVi, commentZh) {
    var existing = container.querySelector(".fc-qa-vi-trans-box");
    if (!issueVi && (!commentZh || !ZH_CHAR_RE.test(commentZh))) {
      if (existing && existing.parentNode) existing.parentNode.removeChild(existing);
      return;
    }
    if (existing && existing.getAttribute("data-fc-trans-src") === srcKey) return;
    ensureCategoryViStyle_(doc);
    var box = existing;
    if (!box) {
      box = doc.createElement("div");
      box.className = "fc-qa-vi-trans-box";
      if (afterEl && afterEl.parentNode === container) {
        afterEl.insertAdjacentElement("afterend", box);
      } else {
        container.appendChild(box);
      }
    }
    box.setAttribute("data-fc-trans-src", srcKey);

    function paint(commentVi, loading) {
      box.innerHTML = "";
      if (issueVi) {
        var r1 = doc.createElement("div");
        var l1 = doc.createElement("span");
        l1.className = "fc-qa-vi-trans-label";
        l1.textContent = "Lỗi:";
        r1.appendChild(l1);
        r1.appendChild(doc.createTextNode(issueVi));
        box.appendChild(r1);
      }
      if (commentZh && ZH_CHAR_RE.test(commentZh)) {
        var r2 = doc.createElement("div");
        var l2 = doc.createElement("span");
        l2.className = "fc-qa-vi-trans-label";
        l2.textContent = "Dịch:";
        r2.appendChild(l2);
        r2.appendChild(doc.createTextNode(loading ? "Đang dịch..." : (commentVi || commentZh)));
        box.appendChild(r2);
      }
    }

    if (commentZh && ZH_CHAR_RE.test(commentZh)) {
      paint("", true);
      translateQaTextZhToVi_(commentZh, function (viText) {
        if (box.getAttribute("data-fc-trans-src") === srcKey) {
          paint(viText, false);
        }
      });
    } else {
      paint("", false);
    }
  }

  function applyQaCommentTranslationOnDoc_(doc) {
    if (!doc || !doc.querySelectorAll) return;
    // Case A: QA Review modal (.review-form)
    var reviewInputs = doc.querySelectorAll(".review-form .easyform-input");
    for (var i = 0; i < reviewInputs.length; i++) {
      var inp = reviewInputs[i];
      var txt = String(inp.innerText || inp.textContent || "").trim();
      var host = inp.parentElement;
      if (!host) continue;
      if (ZH_CHAR_RE.test(txt)) {
        renderQaTransBox_(doc, host, inp, "qa:" + txt, "", txt);
      } else {
        var oldBox = host.querySelector(".fc-qa-vi-trans-box");
        if (oldBox && oldBox.parentNode) oldBox.parentNode.removeChild(oldBox);
      }
    }

    // Case B: Labeler LAST ROUND QA modal
    var modals = doc.querySelectorAll(".modal");
    for (var m = 0; m < modals.length; m++) {
      var modal = modals[m];
      if (modal.querySelector(".review-form")) continue;
      var content = modal.querySelector(".content") || modal;
      var cloneTxt = "";
      // Read text excluding our own injected .fc-qa-vi-trans-box
      var walker = doc.createTreeWalker(content, NodeFilter.SHOW_TEXT, null);
      var node;
      while ((node = walker.nextNode())) {
        if (node.parentElement && node.parentElement.closest && node.parentElement.closest(".fc-qa-vi-trans-box")) continue;
        cloneTxt += node.nodeValue + "\n";
      }
      var hasQaHeader = /LAST ROUND QA/i.test(cloneTxt) || (/Review Result:/i.test(cloneTxt) && /Comment:/i.test(cloneTxt));
      if (!hasQaHeader) continue;

      try { content.style.userSelect = "text"; } catch (eSel) {}

      var issueMatch = cloneTxt.match(/Issue Type:\s*([^\n]+)/i);
      var issueRaw = issueMatch ? issueMatch[1].trim() : "";
      var issueVi = "";
      if (issueRaw) {
        var parts = issueRaw.split(/[,，;；]+/);
        var viParts = [];
        for (var p = 0; p < parts.length; p++) {
          var v = resolveCategoryViLabel_(parts[p].trim());
          if (v) viParts.push(v);
        }
        issueVi = viParts.join(", ");
      }

      var commentMatch = cloneTxt.match(/Comment:\s*([\s\S]*)$/i);
      var commentRaw = commentMatch ? commentMatch[1].trim() : "";
      var srcKey = "lrq:" + issueVi + "|" + commentRaw;
      renderQaTransBox_(doc, content, null, srcKey, issueVi, commentRaw);
    }
  }

  function isQaIssueSelectInput_(inputEl) {
    if (!inputEl || !inputEl.closest) return false;
    var formItem = inputEl.closest(".ant-form-item");
    if (!formItem) return false;
    var label = formItem.querySelector("label");
    var txt = label ? String(label.textContent || "").trim().toLowerCase() : "";
    return txt.indexOf("issue type") !== -1 || txt.indexOf("问题类型") !== -1 || txt.indexOf("error type") !== -1;
  }

  function setReactInputValue_(inputEl, val) {
    try {
      var proto = inputEl.ownerDocument && inputEl.ownerDocument.defaultView
        ? inputEl.ownerDocument.defaultView.HTMLInputElement.prototype
        : HTMLInputElement.prototype;
      var desc = Object.getOwnPropertyDescriptor(proto, "value");
      if (desc && desc.set) desc.set.call(inputEl, val);
      else inputEl.value = val;
    } catch (e) {
      inputEl.value = val;
    }
    inputEl.dispatchEvent(new Event("input", { bubbles: true }));
  }

  function pickQaIssueOptionInAntd_(doc, inputEl, enTarget) {
    if (!doc || !inputEl || !enTarget) return;
    var targetLow = enTarget.toLowerCase();
    // Flush active macOS/Windows Vietnamese IME composition (e.g. underlined "kích")
    try {
      inputEl.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "" }));
    } catch (eComp) {}
    setReactInputValue_(inputEl, enTarget);

    var attempts = 0;
    function tryClick() {
      attempts++;
      // If IME committed leftover characters (e.g. "Size errorkich"), overwrite back cleanly
      if (String(inputEl.value || "") !== enTarget) {
        setReactInputValue_(inputEl, enTarget);
      }
      var opts = doc.querySelectorAll(".ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option");
      if (!opts || !opts.length) {
        var sel = inputEl.closest && inputEl.closest(".ant-select-selector");
        if (sel && attempts === 1) {
          try {
            sel.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
            sel.click();
          } catch (eSel) {}
        }
      } else {
        for (var i = 0; i < opts.length; i++) {
          var opt = opts[i];
          var txt = String(opt.getAttribute("title") || opt.textContent || "").toLowerCase();
          if (txt.indexOf(targetLow) !== -1) {
            try {
              opt.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
              opt.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true }));
              opt.click();
            } catch (e) {}
            return;
          }
        }
      }
      if (attempts < 12) setTimeout(tryClick, 40);
    }
    setTimeout(tryClick, 45);
  }

  function bindQaIssueViSearchOnDoc_(doc) {
    if (!doc || !doc.querySelectorAll) return;
    var inputs = doc.querySelectorAll(".ant-select-selection-search-input");
    if (!inputs || !inputs.length) return;
    for (var i = 0; i < inputs.length; i++) {
      var inp = inputs[i];
      if (inp.__fcQaViBound || !isQaIssueSelectInput_(inp)) continue;
      inp.__fcQaViBound = true;
      (function (inputEl) {
        var boxEl = null;
        var currentMatches = [];
        var activeIdx = 0;
        var suppressUntil = 0;

        function hideBox() {
          if (boxEl && boxEl.parentNode) boxEl.parentNode.removeChild(boxEl);
          boxEl = null;
          currentMatches = [];
          activeIdx = 0;
        }

        function triggerPick(enName) {
          suppressUntil = Date.now() + 450;
          hideBox();
          pickQaIssueOptionInAntd_(doc, inputEl, enName);
        }

        function renderBox() {
          if (!currentMatches.length) {
            hideBox();
            return;
          }
          if (doc.documentElement && doc.documentElement.dataset && doc.documentElement.dataset.fcUiLanguage === "zh-CN") {
            hideBox();
            return;
          }
          ensureCategoryViStyle_(doc);
          if (!boxEl) {
            boxEl = doc.createElement("div");
            boxEl.className = "fc-qa-vi-suggest";
            doc.body.appendChild(boxEl);
          }
          var selectWrap = inputEl.closest(".ant-select") || inputEl;
          var rect = selectWrap.getBoundingClientRect();
          boxEl.style.left = Math.round(rect.left) + "px";
          boxEl.style.top = Math.round(rect.bottom + 4) + "px";
          boxEl.style.width = Math.max(280, Math.round(rect.width)) + "px";
          boxEl.innerHTML = "";
          for (var m = 0; m < currentMatches.length; m++) {
            var item = currentMatches[m];
            var row = doc.createElement("div");
            row.className = "fc-qa-vi-suggest-item" + (m === activeIdx ? " is-active" : "");
            var leftSpan = doc.createElement("span");
            leftSpan.className = "fc-qa-vi-suggest-vi";
            leftSpan.textContent = item.vi;
            var rightSpan = doc.createElement("span");
            rightSpan.className = "fc-qa-vi-suggest-en";
            rightSpan.textContent = item.en;
            row.appendChild(leftSpan);
            row.appendChild(rightSpan);
            (function (enName) {
              row.addEventListener("mousedown", function (ev) {
                ev.preventDefault();
                ev.stopPropagation();
                triggerPick(enName);
              });
            })(item.en);
            boxEl.appendChild(row);
          }
        }

        inputEl.addEventListener("input", function () {
          if (Date.now() < suppressUntil) return;
          var qNorm = stripViAccents_(inputEl.value);
          if (!qNorm) {
            hideBox();
            return;
          }
          var enHasMatch = false;
          var viMatches = [];
          for (var k = 0; k < ISSUE_TYPE_VI_LIST.length; k++) {
            var entry = ISSUE_TYPE_VI_LIST[k];
            if (entry.en.toLowerCase().indexOf(qNorm) !== -1) {
              enHasMatch = true;
            }
            if (stripViAccents_(entry.vi).indexOf(qNorm) !== -1) {
              viMatches.push(entry);
            }
          }
          if (viMatches.length > 0 && !enHasMatch) {
            currentMatches = viMatches;
            activeIdx = 0;
            renderBox();
          } else {
            hideBox();
          }
        });

        inputEl.addEventListener("keydown", function (ev) {
          if (!boxEl || !currentMatches.length) return;
          if (ev.key === "ArrowDown") {
            ev.preventDefault();
            ev.stopPropagation();
            activeIdx = (activeIdx + 1) % currentMatches.length;
            renderBox();
          } else if (ev.key === "ArrowUp") {
            ev.preventDefault();
            ev.stopPropagation();
            activeIdx = (activeIdx - 1 + currentMatches.length) % currentMatches.length;
            renderBox();
          } else if (ev.key === "Enter") {
            ev.preventDefault();
            ev.stopPropagation();
            var picked = currentMatches[activeIdx];
            if (picked) triggerPick(picked.en);
            else hideBox();
          } else if (ev.key === "Escape") {
            hideBox();
          }
        }, true);

        inputEl.addEventListener("blur", function () {
          setTimeout(hideBox, 160);
        });
      })(inp);
    }
  }

  function applyAntSelectViSuffixOnDoc_(doc) {
    if (!doc || !doc.querySelectorAll) return false;
    var appliedAny = false;
    var options = doc.querySelectorAll(
      ".ant-select-dropdown .ant-select-item-option-content, .ant-select-selection-item-content, .ant-select-selection-item"
    );
    if (options && options.length) {
      for (var i = 0; i < options.length; i++) {
        var el = options[i];
        // Skip wrapper .ant-select-selection-item if it has inner .ant-select-selection-item-content
        if (el.classList && el.classList.contains("ant-select-selection-item") && el.querySelector && el.querySelector(".ant-select-selection-item-content")) {
          continue;
        }
        var parentOpt = el.closest ? el.closest(".ant-select-item-option") : null;
        var raw = (el.getAttribute && el.getAttribute("title")) || (parentOpt && parentOpt.getAttribute("title")) || (el.textContent || "");
        raw = String(raw).trim();
        if (el.getAttribute("data-fc-vi-src") === raw) continue;
        el.setAttribute("data-fc-vi-src", raw);
        var viLabel = resolveCategoryViLabel_(raw);
        if (viLabel) {
          el.setAttribute("data-fc-vi-suffix", viLabel);
          appliedAny = true;
        } else {
          el.removeAttribute("data-fc-vi-suffix");
        }
      }
    }
    bindQaIssueViSearchOnDoc_(doc);
    var holders = doc.querySelectorAll(".ant-select-dropdown .rc-virtual-list-holder");
    if (holders && holders.length) {
      for (var h = 0; h < holders.length; h++) {
        var holder = holders[h];
        if (!holder.__fcViScrollBound) {
          holder.__fcViScrollBound = true;
          holder.addEventListener("scroll", function () {
            scheduleCategoryViOverlay_(30);
          }, { passive: true });
        }
      }
    }
    return appliedAny;
  }

  function applyCategoryViOverlayOnDoc_(doc) {
    if (!doc || !doc.querySelectorAll) return;
    var categories = doc.querySelectorAll(".b-Sidebar__category");
    var hasSidebar = Boolean(categories && categories.length);
    if (hasSidebar) {
      categorySidebarDetected = true;
      ensureCategoryViStyle_(doc);
      for (var i = 0; i < categories.length; i++) {
        var catEl = categories[i];
        var header = catEl.querySelector(".b-Sidebar__category-header");
        if (!header) continue;
        var rawTitle = catEl.getAttribute("title") || "";
        if (header.getAttribute("data-fc-vi-src") === rawTitle) continue;
        header.setAttribute("data-fc-vi-src", rawTitle);
        var viLabel = resolveCategoryViLabel_(rawTitle);
        if (viLabel) {
          header.setAttribute("data-fc-vi-label", viLabel);
        } else {
          header.removeAttribute("data-fc-vi-label");
        }
      }
    }
    if (applyAntSelectViSuffixOnDoc_(doc)) {
      ensureCategoryViStyle_(doc);
    }
    applyQaCommentTranslationOnDoc_(doc);
  }

  function applyCategoryViOverlay_() {
    try {
      var docs = C.getAccessibleDocs ? C.getAccessibleDocs() : [document];
      for (var i = 0; i < docs.length; i++) {
        applyCategoryViOverlayOnDoc_(docs[i]);
      }
    } catch (e) {}
  }

  function scheduleCategoryViOverlay_(delayMs) {
    if (categoryOverlayTimer) return;
    categoryOverlayTimer = setTimeout(function () {
      categoryOverlayTimer = null;
      applyCategoryViOverlay_();
    }, delayMs || 180);
  }

  function installClickCaptureOnDoc_(doc) {
    if (!doc || doc.__fcClickCaptureBound) return;
    try {
      doc.__fcClickCaptureBound = true;
    } catch (e0) {}
    doc.addEventListener(
      "click",
      function (ev) {
        var id = C.resolveVehicleIdFromClickTarget(ev.target);
        if (id) {
          C.lastClickedVehicleId = id;
          C.lastClickAt = Date.now();
          if (C.scheduleAutoValidCheck) C.scheduleAutoValidCheck(260);
        }
      },
      true
    );
    doc.addEventListener(
      "contextmenu",
      function (ev) {
        var id = C.resolveVehicleIdFromClickTarget(ev.target);
        if (id) {
          C.lastClickedVehicleId = id;
          C.lastClickAt = Date.now();
        }
      },
      true
    );
    doc.addEventListener(
      "focusin",
      function (ev) {
        var t = ev && ev.target;
        if (t && t.classList && t.classList.contains("ant-select-selection-search-input")) {
          bindQaIssueViSearchOnDoc_(doc);
        }
      },
      true
    );
  }

  function installClickCapture() {
    var docs = C.getAccessibleDocs();
    for (var i = 0; i < docs.length; i++) {
      installClickCaptureOnDoc_(docs[i]);
    }
  }

  globalThis.FrameCounterContent = {
    getEffectiveVehicleId: C.getEffectiveVehicleId,
    selectVehicleOnPage: C.selectVehicleOnPage,
    getAccessibleDocs: C.getAccessibleDocs,
    fireElementClick: C.fireElementClick,
    findObject3dInfo: C.findObject3dInfo,
    isEditableKeyTarget: C.isEditableKeyTarget,
    touchInjectStatus: C.touchInjectStatus,
    findAutoValidModal: C.findAutoValidModal,
    applyAttributeFormAction_: C.applyAttributeFormAction_,
    triggerDeleteAllFrames_: C.triggerDeleteAllFrames_
  };

  function observe(root) {
    C.touchInjectStatus({ phase: "observe", root: root.tagName || "?" });
    if (C.refreshAutoValidSetting_) C.refreshAutoValidSetting_();
    C.refreshRemapInsertSetting_();
    installClickCapture();
    applyCategoryViOverlay_();
    scheduleCategoryViOverlay_(800);
    if (C.installAttributePresetHotkeys) C.installAttributePresetHotkeys();
    if (C.installVehicleNavigationHotkeys) C.installVehicleNavigationHotkeys();
    if (globalThis.FrameCounterRelationChecker && globalThis.FrameCounterRelationChecker.install) {
      globalThis.FrameCounterRelationChecker.install();
    }

    var rt = C.fcTryGetRuntime();
    if (rt && rt.onMessage && !observe.__fcPingBound) {
      observe.__fcPingBound = true;
      rt.onMessage.addListener(function (msg, sender, sendResponse) {
        try {
          if (!C.fcExtensionContextOk()) return;
          if (!msg || msg.type !== "FC_PING") return;
          C.touchInjectStatus({ phase: "ping" });
          sendResponse && sendResponse({ ok: true });
        } catch (e) {
          try {
            sendResponse && sendResponse({ ok: false });
          } catch (e2) {
            /* ignore */
          }
        }
      });
    }

    var observer = new MutationObserver(function (mutations) {
      var needAutoValid = !!(C.autoValidEnabled && C.scheduleAutoValidCheck);
      var autoValidRelevant = false;
      var sidebarRelevant = false;
      var checkSidebar = !categoryOverlayTimer;
      if (!needAutoValid && !checkSidebar) return;
      for (var i = 0; i < mutations.length; i++) {
        var m = mutations[i];
        // Fast O(1) path for attribute ("class") mutations — skip all unrelated React hover/tooltip churn
        if (m.type === "attributes") {
          var attrT = m.target;
          var cl = attrT && attrT.classList;
          if (!cl) continue;
          if (needAutoValid && !autoValidRelevant && (cl.contains("easyform-modal") || cl.contains("ant-modal") || cl.contains("easyform-form"))) {
            autoValidRelevant = true;
          }
          if (checkSidebar && !sidebarRelevant && (cl.contains("ant-select-dropdown") || cl.contains("ant-select-selection-item"))) {
            sidebarRelevant = true;
          }
          if ((!needAutoValid || autoValidRelevant) && (!checkSidebar || sidebarRelevant)) break;
          continue;
        }
        if (m.addedNodes && m.addedNodes.length > 0) {
          if (needAutoValid) autoValidRelevant = true;
          if (checkSidebar && !sidebarRelevant) {
            if (!categorySidebarDetected) {
              sidebarRelevant = true;
            } else {
              var tCls = m.target && typeof m.target.className === "string" ? m.target.className : "";
              if (
                tCls.indexOf("b-Sidebar__categor") !== -1 ||
                tCls.indexOf("ant-select-") !== -1 ||
                tCls.indexOf("rc-virtual-list") !== -1 ||
                tCls.indexOf("shape-move-exchange-form") !== -1 ||
                tCls.indexOf("review-form") !== -1
              ) {
                sidebarRelevant = true;
              } else {
                for (var j = 0; j < m.addedNodes.length; j++) {
                  var n = m.addedNodes[j];
                  if (n && n.nodeType === 1) {
                    var cls = typeof n.className === "string" ? n.className : "";
                    if (
                      cls.indexOf("b-Sidebar") !== -1 ||
                      cls.indexOf("ant-select-") !== -1 ||
                      cls.indexOf("rc-virtual-list") !== -1 ||
                      cls.indexOf("shape-move-exchange-form") !== -1 ||
                      cls.indexOf("review-form") !== -1 ||
                      cls.indexOf("modal") !== -1 ||
                      n.parentElement === document.body
                    ) {
                      sidebarRelevant = true;
                      break;
                    }
                  }
                }
              }
            }
          }
          if ((!needAutoValid || autoValidRelevant) && (!checkSidebar || sidebarRelevant)) break;
        }
      }
      if (autoValidRelevant) C.scheduleAutoValidCheck(240);
      if (sidebarRelevant) scheduleCategoryViOverlay_(60);
    });

    observer.observe(root, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class"]
    });

    var storageOnChanged = C.fcTryGetChromeStorageOnChanged();
    if (storageOnChanged) {
      try {
        storageOnChanged.addListener(function (changes, areaName) {
          try {
            if (!C.fcExtensionContextOk()) return;
            if (areaName !== "local") return;
            if (changes[C.AUTO_VALID_ENABLED_KEY] && C.setAutoValidEnabled_) {
              C.setAutoValidEnabled_(changes[C.AUTO_VALID_ENABLED_KEY].newValue === true);
              if (C.autoValidEnabled && C.scheduleAutoValidCheck) C.scheduleAutoValidCheck(120);
            }
            if (changes[C.REMAP_INSERT_ENABLED_KEY]) {
              C.syncRemapInsertSetting_(changes[C.REMAP_INSERT_ENABLED_KEY].newValue !== false);
            }
            if (changes[C.ATTRIBUTE_HOTKEYS_KEY] && C.setAttributeHotkeys_) {
              C.setAttributeHotkeys_(changes[C.ATTRIBUTE_HOTKEYS_KEY].newValue);
            }
          } catch (e) {
            /* ignore */
          }
        });
      } catch (eObs) {
        /* ignore */
      }
    }

    setInterval(function () {
      try {
        if (C.fcExtensionContextOk()) C.touchInjectStatus({ phase: "heartbeat" });
      } catch (e) {
        /* ignore */
      }
    }, 30000);
  }

  function tryStartObserve() {
    if (observeStarted) return;
    var root = document.body || document.documentElement;
    if (!root) {
      if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", tryStartObserve);
        return;
      }
      requestAnimationFrame(tryStartObserve);
      return;
    }
    observeStarted = true;
    observe(root);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", tryStartObserve);
  } else {
    tryStartObserve();
  }
})();
