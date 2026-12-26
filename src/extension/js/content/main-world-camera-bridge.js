(function () {
  "use strict";
  if (window.__LH_CAMERA_BRIDGE__) return;
  window.__LH_CAMERA_BRIDGE__ = true;

  var cameraActive = Boolean(window.__LH_CAMERA_ACTIVE__);

  function getBridge() {
    if (window.electronBridge && typeof window.electronBridge.sendCameraState === "function") {
      return window.electronBridge;
    }
    try {
      if (window.top && window.top !== window && window.top.electronBridge && typeof window.top.electronBridge.sendCameraState === "function") {
        return window.top.electronBridge;
      }
    } catch (e) {}
    return null;
  }

  if (!getBridge()) return;

  window.addEventListener("message", function (ev) {
    if (!ev || !ev.data) return;
    if (typeof ev.data.__lhCameraActive === "boolean") {
      cameraActive = ev.data.__lhCameraActive;
      if (cameraActive) scheduleEmit(true);
      return;
    }
    if (ev.data.__lhCameraForceEmit === 1) {
      cameraActive = true;
      scheduleEmit(true);
    }
  });

  var meta = {
    version: 0,
    framesImages: null,
    calibs: null,
    record: null,
    contributor: null,
    tag: null
  };

  var hookedStore = null;
  var hookedLi = null;
  var rafPending = false;
  var lastEmitKey = "";
  var lastSentMetaVersion = -1;
  var recoveredUrls = new Set();

  function classifyApi(u) {
    var s = String(u || "");
    if (/\/(?:lidar\/)?get_frame(?:\?|$)/.test(s)) return "get_frame";
    if (/\/(?:lidar\/)?get_calibration(?:\?|$)/.test(s)) return "get_calibration";
    return null;
  }

  function recoverFromPerformance() {
    if (meta.framesImages && meta.calibs) return;
    try {
      if (typeof performance === "undefined" || typeof performance.getEntriesByType !== "function") return;
      var entries = performance.getEntriesByType("resource") || [];
      for (var i = 0; i < entries.length; i++) {
        var name = entries[i] && entries[i].name;
        if (!name || recoveredUrls.has(name)) continue;
        var kind = classifyApi(name);
        if (!kind) continue;
        if (kind === "get_frame" && meta.framesImages) continue;
        if (kind === "get_calibration" && meta.calibs) continue;
        recoveredUrls.add(name);
        fetch(name, { credentials: "include" }).catch(function () {});
      }
    } catch (e) {}
  }

  function handleApiPayload(kind, payload) {
    if (!payload || typeof payload !== "object") return;
    if (kind === "get_frame" && payload.data && Array.isArray(payload.data.images)) {
      meta.framesImages = payload.data.images;
      meta.tag = payload.data.tag || meta.tag;
      meta.version += 1;
      if (cameraActive) scheduleEmit(true);
    } else if (kind === "get_calibration" && Array.isArray(payload.data)) {
      meta.calibs = payload.data;
      meta.version += 1;
      if (cameraActive) scheduleEmit(true);
    }
  }

  // Intercept fetch & XHR in MAIN world for get_frame & get_calibration only (lightweight)
  (function installHooks() {
    var origFetch = window.fetch.bind(window);
    window.fetch = function (input, init) {
      var url = typeof input === "string" || input instanceof URL ? String(input) : (input && input.url);
      var kind = classifyApi(url);
      var res = origFetch(input, init);
      if (kind) {
        res.then(function (r) {
          try {
            r.clone().json().then(function (json) {
              handleApiPayload(kind, json);
            }).catch(function () {});
          } catch (e) {}
        }).catch(function () {});
      }
      return res;
    };

    var XHR = XMLHttpRequest.prototype;
    var origOpen = XHR.open;
    var origSend = XHR.send;
    var xhrMeta = new WeakMap();
    XHR.open = function (method, url) {
      xhrMeta.set(this, String(url || ""));
      return origOpen.apply(this, arguments);
    };
    XHR.send = function () {
      var u = xhrMeta.get(this);
      var kind = classifyApi(u);
      if (kind) {
        this.addEventListener("load", function () {
          try {
            var json = typeof this.response === "object" && this.response
              ? this.response
              : JSON.parse(this.responseText);
            handleApiPayload(kind, json);
          } catch (e) {}
        }, { once: true });
      }
      return origSend.apply(this, arguments);
    };
  })();

  function findReduxStore() {
    try {
      if (hookedStore && typeof hookedStore.getState === "function") return hookedStore;
      var root = document.getElementById("root") || document.getElementById("app");
      if (!root) return null;
      var keys = Object.keys(root);
      var fiber = null;
      for (var i = 0; i < keys.length; i++) {
        if (keys[i].indexOf("__reactContainer") === 0 || keys[i].indexOf("__reactFiber") === 0) {
          fiber = root[keys[i]];
          break;
        }
      }
      if (!fiber) return null;
      var visited = new Set();
      var stack = [fiber];
      var steps = 0;
      while (stack.length && steps < 300) {
        steps++;
        var node = stack.pop();
        if (!node || visited.has(node)) continue;
        visited.add(node);
        var mp = node.memoizedProps;
        if (mp && mp.store && typeof mp.store.getState === "function") return mp.store;
        var sn = node.stateNode;
        if (sn && sn.store && typeof sn.store.getState === "function") return sn.store;
        if (node.child) stack.push(node.child);
        if (node.sibling) stack.push(node.sibling);
      }
    } catch (e) {}
    return null;
  }

  function ensureSubscriptions() {
    var store = findReduxStore();
    if (store && store !== hookedStore && typeof store.subscribe === "function") {
      hookedStore = store;
      try {
        store.subscribe(function () { scheduleEmit(false); });
      } catch (e) {}
    }

    var li = window.lidarInstances;
    if (li && li !== hookedLi) {
      hookedLi = li;
      ["updateCube", "addCube", "removeCube", "deleteCube"].forEach(function (fnName) {
        if (typeof li[fnName] === "function" && !li[fnName].__lhCamWrapped) {
          var orig = li[fnName];
          var wrapped = function () {
            var res = orig.apply(this, arguments);
            scheduleEmit(false);
            return res;
          };
          wrapped.__lhCamWrapped = true;
          li[fnName] = wrapped;
        }
      });
    }
  }

  function readRecordAndContributor() {
    var rec = null;
    try {
      var h = document.querySelector("#record-0 h4, [id^='record-'] h4");
      var m = h && h.textContent ? h.textContent.trim().match(/(\d+)\s*$/) : null;
      if (m) rec = m[1];
      if (!rec) rec = new URL(location.href).searchParams.get("recordId") || null;
    } catch (e) {}
    return rec;
  }

  function pickCubeData(cube) {
    if (!cube || !cube.position || !cube.dimension) return null;
    return {
      position: {
        x: Number(cube.position.x) || 0,
        y: Number(cube.position.y) || 0,
        z: Number(cube.position.z) || 0
      },
      dimension: {
        x: Number(cube.dimension.x) || 0,
        y: Number(cube.dimension.y) || 0,
        z: Number(cube.dimension.z) || 0
      },
      rotation: {
        x: Number(cube.rotation && cube.rotation.x) || 0,
        y: Number(cube.rotation && cube.rotation.y) || 0,
        z: Number(cube.rotation && cube.rotation.z) || 0
      }
    };
  }

  var lastLabelsRef = null;
  var lastLabelsKey = "";
  var lastLabelsCopy = null;
  var lastObjListKey = "";
  var lastObjList = [];

  function collectSnapshot(forceMeta) {
    if (!forceMeta && !cameraActive) return;
    try {
      ensureSubscriptions();
      recoverFromPerformance();
      var li = window.lidarInstances;
      var hasLidar = Boolean(li && li.instancesTree);
      if (!hasLidar && !meta.framesImages && !meta.calibs) return;

    var store = hookedStore || findReduxStore();
    var lidarState = store && typeof store.getState === "function" ? (store.getState().lidar || null) : null;

    var curFrame = 0;
    if (li && typeof li._currentFrame === "number") curFrame = li._currentFrame;
    else if (lidarState && typeof lidarState.currentFrame === "number") curFrame = lidarState.currentFrame;

    var selectedId = lidarState && lidarState.selectedCube != null ? String(lidarState.selectedCube) : null;

    var entry = (li && li.instancesTree && selectedId != null) ? li.instancesTree[selectedId] : null;
    var cubes = (entry && entry.cubes) || null;
    var liveCube = cubes ? cubes[curFrame] : null;
    var nearFrame = null;
    var sourceKind = liveCube ? "live" : "missing";

    if (!liveCube && cubes) {
      for (var d = 1; d <= 2; d++) {
        if (cubes[curFrame - d]) { liveCube = cubes[curFrame - d]; nearFrame = curFrame - d; sourceKind = "nearby"; break; }
        if (cubes[curFrame + d]) { liveCube = cubes[curFrame + d]; nearFrame = curFrame + d; sourceKind = "nearby"; break; }
      }
    }

    var displayId = selectedId;
    if (entry && entry.number != null) displayId = String(entry.number);
    else if (liveCube && liveCube.number != null) displayId = String(liveCube.number);

    var category = (entry && (entry.category || entry.type || entry.className || entry.label))
      || (liveCube && (liveCube.category || liveCube.type || liveCube.label))
      || "";
    var rawLabels = (liveCube && liveCube.labels) || (entry && entry.labels) || null;
    var labelsKey = String(selectedId || "") + "|" + String(curFrame);
    var labels = null;
    if (rawLabels != null) {
      if (rawLabels === lastLabelsRef && labelsKey === lastLabelsKey) {
        labels = lastLabelsCopy;
      } else {
        try { labels = JSON.parse(JSON.stringify(rawLabels)); } catch (e) { labels = null; }
        lastLabelsRef = rawLabels;
        lastLabelsKey = labelsKey;
        lastLabelsCopy = labels;
      }
    } else {
      lastLabelsRef = null;
      lastLabelsKey = labelsKey;
      lastLabelsCopy = null;
    }

    var treeIds = (li && li.instancesTree) ? Object.keys(li.instancesTree) : null;
    var objListKey = String(curFrame) + "|" + (treeIds ? treeIds.length : 0);
    var objectList = lastObjList;
    if (treeIds && objListKey !== lastObjListKey) {
      objectList = [];
      for (var i = 0; i < treeIds.length; i++) {
        var oid = treeIds[i];
        var ent = li.instancesTree[oid];
        if (ent && ent.cubes && ent.cubes[curFrame]) {
          objectList.push({
            id: oid,
            number: ent.number != null ? String(ent.number) : oid,
            category: ent.category || ""
          });
        }
      }
      lastObjListKey = objListKey;
      lastObjList = objectList;
    } else if (!treeIds) {
      objectList = [];
      lastObjListKey = "";
      lastObjList = [];
    }

    var frameEntry = (meta.framesImages && meta.framesImages[curFrame]) || null;
    var nextFrameEntry = (meta.framesImages && meta.framesImages[curFrame + 1]) || null;
    var prevFrameEntry = (meta.framesImages && meta.framesImages[curFrame - 1]) || null;
    var totalFrames = meta.framesImages ? meta.framesImages.length : 0;
    var rec = readRecordAndContributor();

    var cubeGeom = pickCubeData(liveCube);
    var emitKey = JSON.stringify([
      meta.version,
      curFrame,
      selectedId,
      displayId,
      category,
      labels,
      sourceKind,
      nearFrame,
      cubeGeom,
      objectList.length,
      rec
    ]);

    if (!forceMeta && emitKey === lastEmitKey && lastSentMetaVersion === meta.version) return;
    lastEmitKey = emitKey;

    var payload = {
      hasLidar: hasLidar,
      metaVersion: meta.version,
      frame: curFrame,
      totalFrames: totalFrames,
      selectedId: selectedId,
      displayId: displayId,
      category: category,
      labels: labels,
      cube: cubeGeom,
      sourceKind: sourceKind,
      nearFrame: nearFrame,
      objectList: objectList,
      frameImages: frameEntry,
      adjacentImages: {
        prev: prevFrameEntry,
        next: nextFrameEntry
      },
      record: rec,
      at: Date.now()
    };

    if (forceMeta || lastSentMetaVersion !== meta.version) {
      payload.calibs = meta.calibs;
      payload.framesImages = meta.framesImages;
      lastSentMetaVersion = meta.version;
    }

      try {
        var b = getBridge();
        if (b) b.sendCameraState(payload);
      } catch (e) {
        console.error("[LH CameraBridge] sendCameraState failed:", e);
      }
    } catch (err) {
      console.error("[LH CameraBridge] collectSnapshot error:", err);
    }
  }

  window.__LH_CAMERA_FORCE_EMIT__ = function () {
    cameraActive = true;
    scheduleEmit(true);
  };

  var lastPollQuickSig = "";
  function computeQuickCameraSig() {
    try {
      var li = window.lidarInstances;
      var store = hookedStore || findReduxStore();
      var lidarState = store && typeof store.getState === "function" ? (store.getState().lidar || null) : null;
      var curFrame = (li && typeof li._currentFrame === "number")
        ? li._currentFrame
        : (lidarState && typeof lidarState.currentFrame === "number" ? lidarState.currentFrame : 0);
      var selectedId = lidarState && lidarState.selectedCube != null ? String(lidarState.selectedCube) : "";
      var cubes = (li && li.instancesTree && selectedId && li.instancesTree[selectedId]) ? li.instancesTree[selectedId].cubes : null;
      var liveCube = cubes ? cubes[curFrame] : null;
      var posSig = (liveCube && liveCube.position)
        ? (liveCube.position.x + "," + liveCube.position.y + "," + liveCube.position.z + "," + (liveCube.rotation ? liveCube.rotation.y : 0))
        : "";
      return meta.version + "|" + curFrame + "|" + selectedId + "|" + posSig;
    } catch (e) {
      return "";
    }
  }

  function scheduleEmit(forceMeta) {
    if (!cameraActive) return;
    lastPollQuickSig = computeQuickCameraSig();
    if (forceMeta) {
      collectSnapshot(true);
      return;
    }
    if (rafPending) return;
    rafPending = true;
    setTimeout(function () {
      rafPending = false;
      if (cameraActive) collectSnapshot(false);
    }, 50);
  }

  // Also listen to pointerup/keyup on document for immediate 3D drag/key-move sync
  document.addEventListener("pointerup", function () { if (cameraActive) scheduleEmit(false); }, true);
  document.addEventListener("keyup", function () { if (cameraActive) scheduleEmit(false); }, true);

  setInterval(function () {
    if (cameraActive && document.visibilityState !== "hidden") {
      var qSig = computeQuickCameraSig();
      if (qSig !== lastPollQuickSig) {
        lastPollQuickSig = qSig;
        scheduleEmit(false);
      }
    }
  }, 1500);
})();
