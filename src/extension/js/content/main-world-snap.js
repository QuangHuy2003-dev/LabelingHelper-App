/**
 * MAIN world hotkey (G / Shift+G): snap linked Tractor Head flush against Trailer front face
 * using window.lidarInstances.updateCube().
 */
(function () {
  "use strict";

  function isEditableTarget(target) {
    if (!target) return false;
    var tag = target.tagName ? String(target.tagName).toUpperCase() : "";
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
    if (target.isContentEditable) return true;
    if (typeof target.getAttribute === "function" && target.getAttribute("contenteditable") === "true") return true;
    return false;
  }

  function findReduxStore() {
    var store = (window.g_app && window.g_app._store) || window.__store__ || window.store || window.reduxStore;
    if (store && typeof store.getState === "function") return store;

    var candidateEls = [
      document.getElementById("root"),
      document.getElementById("app"),
      document.body
    ];
    for (var i = 0; i < candidateEls.length; i++) {
      var el = candidateEls[i];
      if (!el) continue;
      var reactKey = Object.keys(el).find(function (k) {
        return k.indexOf("__reactContainer") === 0 || k.indexOf("__reactFiber") === 0 || k.indexOf("__reactInternalInstance") === 0;
      });
      if (!reactKey) continue;
      var queue = [el[reactKey]];
      var seen = new Set();
      var steps = 0;
      while (queue.length && steps < 250) {
        steps++;
        var f = queue.shift();
        if (!f || seen.has(f)) continue;
        seen.add(f);
        var s = (f.memoizedProps && f.memoizedProps.store) ||
                (f.pendingProps && f.pendingProps.store) ||
                (f.stateNode && f.stateNode.store);
        if (s && typeof s.getState === "function") return s;
        if (f.child) queue.push(f.child);
        if (f.sibling) queue.push(f.sibling);
      }
    }
    return null;
  }

  function isHeadCategory(cat) {
    var c = String(cat || "").toLowerCase();
    return c.indexOf("大车车头") !== -1 || c.indexOf("大车-车头") !== -1 ||
           c.indexOf("đầu kéo lớn") !== -1 || c.indexOf("đầu kéo lớn") !== -1 ||
           c.indexOf("large tractor head") !== -1;
  }

  function isSpecialTrailerCategory(cat) {
    var c = String(cat || "").toLowerCase();
    return c.indexOf("异型拖挂车") !== -1 || c.indexOf("特种拖挂车") !== -1 ||
           c.indexOf("自行车拖挂") !== -1 ||
           c.indexOf("rơ móoc kết cấu đặc biệt") !== -1 || c.indexOf("rơ moóc kết cấu đặc biệt") !== -1 ||
           c.indexOf("rơ-moóc đặc biệt") !== -1 || c.indexOf("rơ móc đặc biệt") !== -1 ||
           c.indexOf("rơ moóc xe đạp") !== -1 || c.indexOf("rơ móoc xe đạp") !== -1 || c.indexOf("rơ móc xe đạp") !== -1 ||
           c.indexOf("special trailer") !== -1 || c.indexOf("bicycle trailer") !== -1;
  }

  function isDoorCategory(cat) {
    var c = String(cat || "").toLowerCase();
    return c.indexOf("车门") !== -1 || c.indexOf("cửa xe") !== -1 || c.indexOf("door") !== -1;
  }

  function eulerXYZToQuaternion(rx, ry, rz) {
    var c1 = Math.cos(rx / 2), s1 = Math.sin(rx / 2);
    var c2 = Math.cos(ry / 2), s2 = Math.sin(ry / 2);
    var c3 = Math.cos(rz / 2), s3 = Math.sin(rz / 2);
    return {
      x: s1 * c2 * c3 + c1 * s2 * s3,
      y: c1 * s2 * c3 - s1 * c2 * s3,
      z: c1 * c2 * s3 + s1 * s2 * c3,
      w: c1 * c2 * c3 - s1 * s2 * s3
    };
  }

  function computeSnappedTransform(movedCube, anchorCube, snapMode) {
    if (!movedCube || !anchorCube) return null;
    var ap = anchorCube.position;
    var ad = anchorCube.dimension;
    var ar = anchorCube.rotation || { x: 0, y: 0, z: 0 };
    var md = movedCube.dimension;
    if (!ap || !ad || !md) return null;
    if (!Number.isFinite(ap.x) || !Number.isFinite(ap.y) || !Number.isFinite(ap.z)) return null;
    if (!Number.isFinite(ad.z) || !Number.isFinite(md.z)) return null;

    var rx = Number.isFinite(ar.x) ? ar.x : 0;
    var ry = Number.isFinite(ar.y) ? ar.y : 0;
    var rz = Number.isFinite(ar.z) ? ar.z : 0;

    var cx = Math.cos(rx), sx = Math.sin(rx);
    var cy = Math.cos(ry), sy = Math.sin(ry);
    var cz = Math.cos(rz), sz = Math.sin(rz);

    // Three.js lidarInstances uses Euler 'XYZ' (R = Rx * Ry * Rz):
    // local +Z is forward (dimension.z = length), local +Y is up (dimension.y = height)
    var fx = sy;
    var fy = -sx * cy;
    var fz = cx * cy;

    var ux = -cy * sz;
    var uy = cx * cz - sx * sy * sz;
    var uz = sx * cz + cx * sy * sz;

    // "behind": movedCube's front face flush behind anchorCube's back face: -(L_anchor + L_moved) / 2
    // "front-flush": headCube front-flush inside trailerCube front face: (L_trailer - L_head) / 2
    var forwardDist = snapMode === "behind"
      ? -(ad.z + md.z) / 2
      : (ad.z - md.z) / 2;
    var heightOffset = (Number.isFinite(md.y) && Number.isFinite(ad.y)) ? (md.y - ad.y) / 2 : 0;

    return {
      position: {
        x: ap.x + fx * forwardDist + ux * heightOffset,
        y: ap.y + fy * forwardDist + uy * heightOffset,
        z: ap.z + fz * forwardDist + uz * heightOffset
      },
      rotation: { x: rx, y: ry, z: rz },
      quaternion: eulerXYZToQuaternion(rx, ry, rz)
    };
  }

  function collectRelatedIds(li, selectedId) {
    var ids = [];
    function add(id) {
      if (!id || id === selectedId) return;
      if (ids.indexOf(id) === -1) ids.push(id);
    }

    if (typeof li.getAllRelatedIdsByShapeId === "function") {
      try {
        var list = li.getAllRelatedIdsByShapeId(selectedId);
        if (Array.isArray(list)) list.forEach(add);
      } catch (e) {}
    }

    function scanRelObj(rel) {
      if (!rel || typeof rel !== "object") return;
      if (Array.isArray(rel)) {
        rel.forEach(scanRelObj);
        return;
      }
      var from = rel.from || rel.fromId || rel.source || rel.sourceId;
      var to = rel.to || rel.toId || rel.target || rel.targetId;
      if (from === selectedId && to) add(to);
      else if (to === selectedId && from) add(from);
      else if (!from && !to) {
        Object.keys(rel).forEach(function (k) {
          if (rel[k] && typeof rel[k] === "object") scanRelObj(rel[k]);
        });
      }
    }

    if (li.relations) scanRelObj(li.relations);
    return ids;
  }

  function findSampleCube(li, id) {
    var entry = li.instancesTree && li.instancesTree[id];
    if (!entry || !entry.cubes) return null;
    var keys = Object.keys(entry.cubes);
    for (var i = 0; i < keys.length; i++) {
      var c = entry.cubes[keys[i]];
      if (c && !c.isEmpty) return c;
    }
    return null;
  }

  function isZhUi() {
    try {
      return document.documentElement && document.documentElement.dataset && document.documentElement.dataset.fcUiLanguage === "zh-CN";
    } catch {
      return false;
    }
  }

  function showToast(msg, isError) {
    try {
      var existing = document.getElementById("__fc_snap_toast__");
      if (existing) existing.remove();
      var el = document.createElement("div");
      el.id = "__fc_snap_toast__";
      el.textContent = msg;
      el.style.cssText = [
        "position:fixed",
        "top:16px",
        "left:50%",
        "transform:translateX(-50%)",
        "z-index:2147483647",
        "padding:8px 14px",
        "border-radius:8px",
        "font-family:system-ui,sans-serif",
        "font-size:13px",
        "font-weight:600",
        "color:#f8fafc",
        "background:" + (isError ? "rgba(220,38,38,0.92)" : "rgba(15,23,42,0.92)"),
        "border:1px solid " + (isError ? "rgba(248,113,113,0.6)" : "rgba(125,211,252,0.45)"),
        "box-shadow:0 6px 20px rgba(0,0,0,0.35)",
        "pointer-events:none"
      ].join(";");
      document.body.appendChild(el);
      setTimeout(function () {
        if (el.parentNode) el.parentNode.removeChild(el);
      }, 2200);
    } catch (e) {}
  }

  var SNAP_UNDO_LIMIT = 30;
  var snapUndoStack = [];

  function cloneCubeSnapshot(c) {
    if (!c || typeof c !== "object") return null;
    return Object.assign({}, c, {
      position: c.position ? { x: c.position.x, y: c.position.y, z: c.position.z } : c.position,
      rotation: c.rotation ? { x: c.rotation.x, y: c.rotation.y, z: c.rotation.z } : c.rotation,
      quaternion: c.quaternion ? { x: c.quaternion.x, y: c.quaternion.y, z: c.quaternion.z, w: c.quaternion.w } : c.quaternion,
      dimension: c.dimension ? { x: c.dimension.x, y: c.dimension.y, z: c.dimension.z } : c.dimension
    });
  }

  function pushSnapUndo(entries) {
    if (!Array.isArray(entries) || !entries.length) return;
    snapUndoStack.push({ entries: entries, at: Date.now() });
    if (snapUndoStack.length > SNAP_UNDO_LIMIT) snapUndoStack.shift();
  }

  function cubeMatchesAfter(cur, item) {
    if (!cur || cur.isEmpty || !cur.position || !item.afterPos) return false;
    var dp = Math.abs((Number(cur.position.x) || 0) - item.afterPos.x)
      + Math.abs((Number(cur.position.y) || 0) - item.afterPos.y)
      + Math.abs((Number(cur.position.z) || 0) - item.afterPos.z);
    if (dp > 0.005) return false;
    if (item.afterRot && cur.rotation) {
      var dr = Math.abs((Number(cur.rotation.y) || 0) - item.afterRot.y);
      if (dr > 0.005) return false;
    }
    if (item.afterDim && cur.dimension) {
      var dd = Math.abs((Number(cur.dimension.x) || 0) - item.afterDim.x)
        + Math.abs((Number(cur.dimension.y) || 0) - item.afterDim.y)
        + Math.abs((Number(cur.dimension.z) || 0) - item.afterDim.z);
      if (dd > 0.005) return false;
    }
    return true;
  }

  function tryUndoLastSnap() {
    var li = window.lidarInstances;
    if (!li || !li.instancesTree || !snapUndoStack.length) return false;
    var curFrame = typeof li._currentFrame === "number" ? li._currentFrame : 0;
    var top = snapUndoStack[snapUndoStack.length - 1];
    if (!top || !top.entries || !top.entries.length) return false;

    // Only intercept plain Z when at least one cube in the top batch is still at our exact post-edit state
    // (if user manually dragged the box after N/B, let Appen's native Z undo the mouse drag first!)
    var isMultiFrame = top.entries.length > 1;
    var matches = false;
    for (var i = 0; i < top.entries.length; i++) {
      var it = top.entries[i];
      if (!isMultiFrame && it.frameNum !== curFrame) continue;
      var cMap = li.instancesTree[it.id] && li.instancesTree[it.id].cubes;
      var cur = cMap && cMap[it.frameNum];
      if (cubeMatchesAfter(cur, it)) {
        matches = true;
        break;
      }
    }
    if (!matches) return false;

    snapUndoStack.pop();
    var restored = 0;
    for (var j = 0; j < top.entries.length; j++) {
      var e = top.entries[j];
      try {
        if (e.prevCube) {
          if (typeof li.putCube === "function") li.putCube(e.prevCube);
          else if (typeof li.updateCube === "function") li.updateCube(e.prevCube);
          restored++;
        } else if (typeof li.deleteCube === "function") {
          li.deleteCube(e.id, e.frameNum);
          restored++;
        }
      } catch (err) {}
    }
    if (typeof li.emitViewRefresh === "function") {
      try { li.emitViewRefresh(); } catch (err) {}
    }
    var zh = isZhUi();
    showToast(
      restored > 1
        ? (zh ? ("↩ 已撤销 " + restored + " 帧操作") : ("↩ Đã hoàn tác " + restored + " frame vừa chỉnh"))
        : (zh ? "↩ 已撤销上一步贴边/对齐" : "↩ Đã hoàn tác bước vừa chỉnh")
    );
    return true;
  }

  function snapSelectedPair(allFrames) {
    var li = window.lidarInstances;
    if (!li || typeof li.updateCube !== "function" || !li.instancesTree) return;

    var store = findReduxStore();
    var lidarState = store && store.getState ? store.getState().lidar : null;
    var selectedId = lidarState && lidarState.selectedCube;
    if (!selectedId) {
      showToast("Chưa chọn box Đầu xe hoặc Thân xe!", true);
      return;
    }

    var partnerIds = collectRelatedIds(li, selectedId);
    if (!partnerIds.length) {
      showToast("Box đang chọn chưa có liên kết Đầu–Thân!", true);
      return;
    }

    var selSample = findSampleCube(li, selectedId);
    if (!selSample) return;

    var movedId = null;
    var anchorId = null;
    var snapMode = "front-flush";
    var selIsHead = isHeadCategory(selSample.category);
    var selIsSpecial = isSpecialTrailerCategory(selSample.category);

    for (var i = 0; i < partnerIds.length; i++) {
      var pid = partnerIds[i];
      var pSample = findSampleCube(li, pid);
      if (!pSample || isDoorCategory(pSample.category)) continue;
      var pIsHead = isHeadCategory(pSample.category);
      var pIsSpecial = isSpecialTrailerCategory(pSample.category);

      if (selIsSpecial && !pIsSpecial) {
        movedId = selectedId;
        anchorId = pid;
        snapMode = "behind";
        break;
      }
      if (!selIsSpecial && pIsSpecial) {
        movedId = pid;
        anchorId = selectedId;
        snapMode = "behind";
        break;
      }
      if (selIsHead && !pIsHead) {
        movedId = selectedId;
        anchorId = pid;
        snapMode = "front-flush";
        break;
      }
      if (!selIsHead && pIsHead) {
        movedId = pid;
        anchorId = selectedId;
        snapMode = "front-flush";
        break;
      }
    }

    if (!movedId || !anchorId) {
      showToast("Không tìm thấy cặp Đầu kéo lớn / Rơ-moóc đặc biệt hợp lệ!", true);
      return;
    }

    var movedCubes = (li.instancesTree[movedId] && li.instancesTree[movedId].cubes) || {};
    var anchorCubes = (li.instancesTree[anchorId] && li.instancesTree[anchorId].cubes) || {};

    var curFrame = typeof li._currentFrame === "number"
      ? li._currentFrame
      : (lidarState && typeof lidarState.currentFrame === "number" ? lidarState.currentFrame : 0);

    var targetFrames = allFrames
      ? Object.keys(movedCubes).map(Number).filter(function (n) { return Number.isFinite(n); }).sort(function (a, b) { return a - b; })
      : [curFrame];

    var updatedCount = 0;
    var movedSample = findSampleCube(li, movedId);
    var anchorSample = findSampleCube(li, anchorId);
    var movedNum = movedSample && movedSample.number;
    var anchorNum = anchorSample && anchorSample.number;

    var snapBatch = [];
    for (var f = 0; f < targetFrames.length; f++) {
      var fn = targetFrames[f];
      var mc = movedCubes[fn];
      var ac = anchorCubes[fn];
      if (!mc || !ac || mc.isEmpty || ac.isEmpty) continue;
      var t = computeSnappedTransform(mc, ac, snapMode);
      if (!t) continue;
      var prevSnap = cloneCubeSnapshot(mc);
      var nextCube = Object.assign({}, mc, {
        position: t.position,
        rotation: t.rotation,
        quaternion: t.quaternion
      });
      li.updateCube(nextCube);
      snapBatch.push({ id: movedId, frameNum: fn, prevCube: prevSnap, afterPos: t.position, afterRot: t.rotation });
      updatedCount++;
    }
    if (snapBatch.length) pushSnapUndo(snapBatch);

    if (updatedCount > 0) {
      if (snapMode === "behind") {
        showToast("Đã kéo khít Rơ-moóc #" + (movedNum != null ? movedNum : "") + " ra sau Xe #" + (anchorNum != null ? anchorNum : "") + " (" + updatedCount + " frame)");
      } else {
        showToast("Đã kéo khít Đầu #" + (movedNum != null ? movedNum : "") + " ↔ Thân #" + (anchorNum != null ? anchorNum : "") + " (" + updatedCount + " frame)");
      }
    } else {
      showToast("Không có frame nào đủ cả 2 xe liên kết để kéo khít!", true);
    }
  }

  function computeFitLengthLocal(cube, pointsArray, mode, options) {
    if (!cube || !cube.position || !cube.dimension || !pointsArray || pointsArray.length < 3) {
      return null;
    }
    var cp = cube.position;
    var cd = cube.dimension;
    var cr = cube.rotation || {};
    var cx = Number(cp.x) || 0;
    var cy = Number(cp.y) || 0;
    var cz = Number(cp.z) || 0;
    var dx = Number(cd.x) || 0;
    var dy = Number(cd.y) || 0;
    var dz = Number(cd.z) || 0;
    if (dx <= 0 || dy <= 0 || dz <= 0) return null;

    var rx = Number(cr.x) || 0;
    var ry = Number(cr.y) || 0;
    var rz = Number(cr.z) || 0;
    var cxr = Math.cos(rx), sxr = Math.sin(rx);
    var cyr = Math.cos(ry), syr = Math.sin(ry);
    var czr = Math.cos(rz), szr = Math.sin(rz);

    var rxx = cyr * czr;
    var rxy = cxr * szr + sxr * syr * czr;
    var rxz = sxr * szr - cxr * syr * czr;
    var uyx = -cyr * szr;
    var uyy = cxr * czr - sxr * syr * szr;
    var uyz = sxr * czr + cxr * syr * szr;
    var fzx = syr;
    var fzy = -sxr * cyr;
    var fzz = cxr * cyr;

    var isWidthMode = (mode === "slide-left" || mode === "slide-right" || mode === "fit-width-both");
    var isRawWidthMode = isWidthMode && Boolean(options && options.widthStrategy === "raw");
    var isTopMode = (mode === "slide-top");
    var isBottomMode = (mode === "slide-bottom");
    var isVerticalMode = (isTopMode || isBottomMode);
    var expandZ = (isWidthMode || isVerticalMode) ? 0 : 0.65;
    var expandX = isWidthMode ? 0.55 : 0;
    var minLocalY = isBottomMode ? (-(dy / 2) - 0.55) : (-(dy / 2) + 0.12);
    var maxLocalY = isTopMode ? ((dy / 2) + 0.55) : ((dy / 2) * (isBottomMode ? 0.85 : 0.98));
    var halfW = (dx / 2) * (isRawWidthMode ? 1 : ((isWidthMode || isVerticalMode) ? 0.94 : 0.96)) + expandX;
    var maxLocalZ = (dz / 2) * (isRawWidthMode ? 0.96 : ((isWidthMode || isVerticalMode) ? 0.95 : 1)) + expandZ;
    var maxRadius = Math.hypot(halfW, Math.max(dy / 2, Math.abs(minLocalY), maxLocalY), maxLocalZ) + 0.1;

    var axisList = [];
    var widthPoints = [];
    var verticalYs = [];
    var len = pointsArray.length - (pointsArray.length % 3);
    for (var i = 0; i < len; i += 3) {
      var px = pointsArray[i] - cx;
      if (px > maxRadius || px < -maxRadius) continue;
      var py = pointsArray[i + 1] - cy;
      if (py > maxRadius || py < -maxRadius) continue;
      var pz = pointsArray[i + 2] - cz;
      if (pz > maxRadius || pz < -maxRadius) continue;

      var lx = px * rxx + py * rxy + pz * rxz;
      if (lx > halfW || lx < -halfW) continue;
      var ly = px * uyx + py * uyy + pz * uyz;
      if (ly < minLocalY || ly > maxLocalY) continue;
      var lz = px * fzx + py * fzy + pz * fzz;
      if (lz > maxLocalZ || lz < -maxLocalZ) continue;
      if (isWidthMode && !isRawWidthMode) {
        widthPoints.push({ x: lx, yNorm: (ly + dy / 2) / dy, z: lz });
      } else if (isVerticalMode) {
        verticalYs.push(ly);
      } else {
        axisList.push(isRawWidthMode ? lx : lz);
      }
    }

    function pickClusteredWidthBounds(pts) {
      var m = pts.length;
      if (!m) return null;
      var sorted = pts.slice().sort(function (a, b) { return a.x - b.x; });
      var win = 0.08;
      var isDense = m >= 45;

      if (!isDense) {
        var loSparse = sorted[0].x;
        var hiSparse = sorted[m - 1].x;
        if (m >= 10 && (sorted[1].x - sorted[0].x) > 0.28) loSparse = sorted[1].x;
        if (m >= 10 && (sorted[m - 1].x - sorted[m - 2].x) > 0.28) hiSparse = sorted[m - 2].x;
        return { minVal: loSparse, maxVal: hiSparse };
      }

      var minCluster = 3;
      var lo = sorted[0].x;
      var hi = sorted[m - 1].x;
      var foundLo = false;
      var foundHi = false;

      for (var a = 0; a < m; a++) {
        var endIdx = a + minCluster - 1;
        if (endIdx < m && (sorted[endIdx].x - sorted[a].x) <= win) {
          var minZLo = sorted[a].z;
          var maxZLo = sorted[a].z;
          for (var za = a; za < m && (sorted[za].x - sorted[a].x) <= win; za++) {
            if (sorted[za].z < minZLo) minZLo = sorted[za].z;
            if (sorted[za].z > maxZLo) maxZLo = sorted[za].z;
          }
          if ((maxZLo - minZLo) >= 0.20) {
            lo = sorted[a].x;
            foundLo = true;
            break;
          }
        }
      }
      if (!foundLo) {
        for (var a2 = 0; a2 < m; a2++) {
          var endIdx2 = a2 + minCluster - 1;
          if (endIdx2 < m && (sorted[endIdx2].x - sorted[a2].x) <= win) {
            lo = sorted[a2].x;
            break;
          }
        }
      }

      for (var b = m - 1; b >= 0; b--) {
        var startIdx = b - (minCluster - 1);
        if (startIdx >= 0 && (sorted[b].x - sorted[startIdx].x) <= win) {
          var minZHi = sorted[b].z;
          var maxZHi = sorted[b].z;
          for (var zb = b; zb >= 0 && (sorted[b].x - sorted[zb].x) <= win; zb--) {
            if (sorted[zb].z < minZHi) minZHi = sorted[zb].z;
            if (sorted[zb].z > maxZHi) maxZHi = sorted[zb].z;
          }
          if ((maxZHi - minZHi) >= 0.20) {
            hi = sorted[b].x;
            foundHi = true;
            break;
          }
        }
      }
      if (!foundHi) {
        for (var b2 = m - 1; b2 >= 0; b2--) {
          var startIdx2 = b2 - (minCluster - 1);
          if (startIdx2 >= 0 && (sorted[b2].x - sorted[startIdx2].x) <= win) {
            hi = sorted[b2].x;
            break;
          }
        }
      }
      return { minVal: lo, maxVal: hi };
    }

    function pickRoofTopY(ys) {
      var m = ys.length;
      if (!m) return null;
      ys.sort(function (a, b) { return b - a; });
      if (m < 25) {
        if (m >= 12 && (ys[0] - ys[1]) > 0.25) return ys[1];
        return ys[0];
      }
      var win = 0.08;
      for (var i = 0; i < m - 2; i++) {
        if ((ys[i] - ys[i + 2]) <= win) {
          if (i > 0 && (ys[0] - ys[i]) <= 0.14) return ys[0];
          return ys[i];
        }
      }
      return (ys[0] - ys[1]) > 0.14 ? ys[1] : ys[0];
    }

    function pickWheelBottomY(ys) {
      var m = ys.length;
      if (!m) return null;
      ys.sort(function (a, b) { return a - b; });
      if (m < 25) {
        if (m >= 12 && (ys[1] - ys[0]) > 0.25) return ys[1];
        return ys[0];
      }
      var win = 0.08;
      for (var i = 0; i < m - 2; i++) {
        if ((ys[i + 2] - ys[i]) <= win) {
          if (i > 0 && (ys[i] - ys[0]) <= 0.12) return ys[0];
          return ys[i];
        }
      }
      return (ys[1] - ys[0]) > 0.12 ? ys[1] : ys[0];
    }

    var isSlideMode = (mode === "slide-front" || mode === "slide-back" || isWidthMode || isVerticalMode);
    var n = (isWidthMode && !isRawWidthMode) ? widthPoints.length : (isVerticalMode ? verticalYs.length : axisList.length);
    if (n < (isSlideMode ? 1 : 5)) return null;

    var minVal;
    var maxVal;
    if (isWidthMode && !isRawWidthMode) {
      var lowerPts = [];
      var midPts = [];
      for (var wi = 0; wi < widthPoints.length; wi++) {
        var wp = widthPoints[wi];
        if (wp.yNorm >= 0.12 && wp.yNorm <= 0.52) lowerPts.push(wp);
        if (wp.yNorm >= 0.14 && wp.yNorm <= 0.85) midPts.push(wp);
      }
      var pool = lowerPts.length >= 45
        ? lowerPts
        : (midPts.length >= 3 ? midPts : widthPoints);
      var picked = pickClusteredWidthBounds(pool);
      if (!picked) return null;
      minVal = picked.minVal;
      maxVal = picked.maxVal;
    } else if (isTopMode) {
      maxVal = pickRoofTopY(verticalYs);
      if (maxVal == null) return null;
      minVal = maxVal;
    } else if (isBottomMode) {
      minVal = pickWheelBottomY(verticalYs);
      if (minVal == null) return null;
      maxVal = minVal;
    } else {
      axisList.sort(function (a, b) { return a - b; });
      var trim = (!isSlideMode && n >= 20) ? Math.max(1, Math.floor(n * 0.01)) : 0;
      minVal = axisList[trim];
      maxVal = axisList[n - 1 - trim];
    }
    if (maxVal < minVal) return null;

    var padding = 0.004;
    var newDimX = dx;
    var newLength = dz;
    var offsetZ = 0;
    var offsetX = 0;
    var offsetY = 0;
    if (mode === "slide-front") {
      offsetZ = maxVal + (padding / 2) - (dz / 2);
    } else if (mode === "slide-back") {
      offsetZ = minVal - (padding / 2) + (dz / 2);
    } else if (mode === "slide-right") {
      offsetX = maxVal + (padding / 2) - (dx / 2);
    } else if (mode === "slide-left") {
      offsetX = minVal - (padding / 2) + (dx / 2);
    } else if (mode === "fit-width-both") {
      if ((maxVal - minVal) < 0.25) return null;
      offsetX = (minVal + maxVal) / 2;
    } else if (mode === "center-length-both") {
      if ((maxVal - minVal) < 0.25) return null;
      offsetZ = (minVal + maxVal) / 2;
    } else if (mode === "slide-top") {
      offsetY = maxVal + (padding / 2) - (dy / 2);
    } else if (mode === "slide-bottom") {
      offsetY = minVal - (padding / 2) + (dy / 2);
    } else {
      newLength = Math.max(0.4, (maxVal - minVal) + padding);
      offsetZ = (minVal + maxVal) / 2;
    }

    return {
      position: {
        x: cx + fzx * offsetZ + rxx * offsetX + uyx * offsetY,
        y: cy + fzy * offsetZ + rxy * offsetX + uyy * offsetY,
        z: cz + fzz * offsetZ + rxz * offsetX + uyz * offsetY
      },
      dimension: { x: newDimX, y: dy, z: newLength },
      pointCount: n
    };
  }

  function computeTopFlankAlignLocal(cube, pointsArray, preferredSide, options) {
    var flank = globalThis.__FC_FLANK_ALIGN__;
    if (!flank || typeof flank.computeTopFlankAlignTransform !== "function") return null;
    return flank.computeTopFlankAlignTransform(cube, pointsArray, preferredSide, options);
  }

  var lastMouseX = -1;
  var lastMouseY = -1;

  window.addEventListener("mousemove", function (ev) {
    lastMouseX = ev.clientX;
    lastMouseY = ev.clientY;
  }, { passive: true, capture: true });

  function normalizeHotkey(raw, fallback) {
    var s = String(raw == null ? "" : raw).trim().toLowerCase();
    return s || fallback;
  }

  function matchesHotkey(ev, configured) {
    var c = normalizeHotkey(configured, "");
    if (!c) return false;
    var k = normalizeHotkey(ev && ev.key, "");
    if (k && k === c) return true;
    if (c.length === 1 && c >= "a" && c <= "z") {
      return String((ev && ev.code) || "") === "Key" + c.toUpperCase();
    }
    return false;
  }

  var viewPanels = null;
  var viewPanelsAt = 0;

  function rebuildViewPanels() {
    var panels = [];
    var all = document.querySelectorAll("div, span, button, label");
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      if (el.children.length > 0) continue;
      var txt = (el.textContent || "").trim().toUpperCase();
      if (txt !== "FRONT" && txt !== "SIDE" && txt !== "TOP") continue;
      var box = el.parentElement;
      for (var up = 0; up < 3 && box; up++) {
        var r = box.getBoundingClientRect();
        if (r.width >= 90 && r.height >= 90 && r.width < window.innerWidth * 0.96) {
          panels.push({ name: txt, el: box });
          break;
        }
        box = box.parentElement;
      }
    }
    viewPanels = panels;
    viewPanelsAt = Date.now();
  }

  function viewPanelAtMouse() {
    if (!viewPanels) return "";
    for (var i = 0; i < viewPanels.length; i++) {
      var item = viewPanels[i];
      if (!item.el || !item.el.isConnected) return "";
      var r = item.el.getBoundingClientRect();
      if (r.width < 90 || r.height < 90) continue;
      if (lastMouseX >= r.left && lastMouseX <= r.right && lastMouseY >= r.top && lastMouseY <= r.bottom) {
        return item.name;
      }
    }
    return "";
  }

  function detectHoveredView() {
    if (lastMouseX < 0 || lastMouseY < 0) return "SIDE";
    var now = Date.now();
    if (!viewPanels || (viewPanels.length === 0 && now - viewPanelsAt > 800)) rebuildViewPanels();
    var hit = viewPanelAtMouse();
    if (hit) return hit;
    // Panels move when the layout changes. Rescan, but not on every repeat.
    if (now - viewPanelsAt > 250) {
      rebuildViewPanels();
      hit = viewPanelAtMouse();
      if (hit) return hit;
    }
    return "SIDE";
  }

  var lastMKeyState = { selId: null, frame: null, mode: null };
  var batchSnapState = { active: false, cancelled: false };

  function fireClickOnCard(el) {
    if (!el) return false;
    var rect = el.getBoundingClientRect ? el.getBoundingClientRect() : { left: 0, top: 0, width: 0, height: 0 };
    var cx = rect.left + rect.width / 2;
    var cy = rect.top + rect.height / 2;
    var opts = { bubbles: true, cancelable: true, view: window, clientX: cx, clientY: cy };
    var names = ["pointerdown", "mousedown", "pointerup", "mouseup", "click"];
    for (var i = 0; i < names.length; i++) {
      try {
        var Ctor = names[i].indexOf("pointer") === 0 && window.PointerEvent ? window.PointerEvent : MouseEvent;
        el.dispatchEvent(new Ctor(names[i], opts));
      } catch (e0) {}
    }
    try { if (typeof el.click === "function") el.click(); } catch (e1) {}
    return true;
  }

  function clickFrameCardInDoc(doc, oneBased) {
    if (!doc || !doc.querySelectorAll) return false;
    var selectors = [".frame-card-row-inner .frame-card", ".frame-card-row .frame-card", ".frame-card"];
    var cards = null;
    for (var s = 0; s < selectors.length; s++) {
      var list = doc.querySelectorAll(selectors[s]);
      if (list && list.length) {
        cards = list;
        break;
      }
    }
    if (!cards) return false;
    for (var i = 0; i < cards.length; i++) {
      var card = cards[i];
      var numEl = card.querySelector(".frame-num span, .frame-num");
      var txt = (numEl && numEl.textContent) || card.textContent || "";
      var m = String(txt).match(/\d+/);
      if (m && Number(m[0]) === oneBased) {
        fireClickOnCard(card);
        if (numEl && numEl !== card) fireClickOnCard(numEl);
        return true;
      }
    }
    return false;
  }

  function dispatchFrameStepKey(forward) {
    var evInit = {
      bubbles: true,
      cancelable: true,
      key: forward ? "." : ",",
      code: forward ? "Period" : "Comma",
      keyCode: forward ? 190 : 188,
      which: forward ? 190 : 188,
      shiftKey: false
    };
    try { window.dispatchEvent(new KeyboardEvent("keydown", evInit)); } catch (e0) {}
    try { document.dispatchEvent(new KeyboardEvent("keydown", evInit)); } catch (e1) {}
    try {
      if (document.body) document.body.dispatchEvent(new KeyboardEvent("keydown", evInit));
    } catch (e2) {}
  }

  function jumpToFrameInMainWorld(targetFrameIdx) {
    var oneBased = targetFrameIdx + 1;
    // 1. Try clicking timeline card directly in current doc or accessible parent/top doc
    var clicked = clickFrameCardInDoc(document, oneBased);
    if (!clicked && window.parent && window.parent !== window) {
      try { clicked = clickFrameCardInDoc(window.parent.document, oneBased); } catch (eP) {}
    }
    if (!clicked && window.top && window.top !== window) {
      try { clicked = clickFrameCardInDoc(window.top.document, oneBased); } catch (eT) {}
    }
    // 2. If not clicked directly (e.g. cross-frame), notify main-world-extractor via FC_NAVIGATE_FRAME
    if (!clicked) {
      var payload = { source: "fc-isolated", type: "FC_NAVIGATE_FRAME", frameIndex: oneBased };
      try { window.postMessage(payload, "*"); } catch (eM0) {}
      if (window.parent && window.parent !== window) {
        try { window.parent.postMessage(payload, "*"); } catch (eM1) {}
      }
      if (window.top && window.top !== window) {
        try { window.top.postMessage(payload, "*"); } catch (eM2) {}
      }
    }
    return true;
  }

  function waitForFramePointCloudReady(li, targetFrameIdx, prevPcSig, timeoutMs) {
    return new Promise(function (resolve) {
      var startAt = Date.now();
      var limit = timeoutMs || 2200;
      var lastStepAt = startAt;
      function check() {
        if (batchSnapState.cancelled) {
          resolve(false);
          return;
        }
        var now = Date.now();
        var curF = li && typeof li._currentFrame === "number" ? li._currentFrame : null;
        var sig = getPointCloudSignature(li);
        var pcAttr = li && li.pointCloudData && li.pointCloudData.geometry && li.pointCloudData.geometry.attributes && li.pointCloudData.geometry.attributes.position;
        var hasPts = Boolean(pcAttr && pcAttr.array && pcAttr.array.length >= 9);
        if (curF === targetFrameIdx && hasPts && (!prevPcSig || sig !== prevPcSig)) {
          resolve(true);
          return;
        }
        // Fallback: if clicking timeline card didn't move _currentFrame after 180ms, nudge with '.' / ',' key
        if (curF !== null && curF !== targetFrameIdx && (now - lastStepAt) >= 180) {
          lastStepAt = now;
          dispatchFrameStepKey(targetFrameIdx > curF);
        }
        if ((now - startAt) >= limit) {
          resolve(curF === targetFrameIdx && hasPts);
          return;
        }
        requestAnimationFrame(check);
      }
      requestAnimationFrame(check);
    });
  }

  function applySingleFrameSnap(li, selId, frameNum, direction, viewGroup, nbMode, forceBottom) {
    var pcPos = li.pointCloudData && li.pointCloudData.geometry && li.pointCloudData.geometry.attributes && li.pointCloudData.geometry.attributes.position;
    if (!pcPos || !pcPos.array || pcPos.array.length < 3) return { error: "no-pc" };
    var cubesMap = li.instancesTree[selId] && li.instancesTree[selId].cubes;
    var cube = cubesMap && cubesMap[frameNum];
    if (!cube || cube.isEmpty) return { error: "no-cube" };

    var isFrontOrLeft = direction === "front";
    var zh = isZhUi();

    if (viewGroup === "TOP" && direction !== "vertical") {
      var topRes = computeTopFlankAlignLocal(cube, pcPos.array, isFrontOrLeft ? -1 : 1, { widthStrategy: nbMode });
      if (!topRes) return { error: "few-points" };
      if (topRes.unchanged) return { unchanged: true, cube: cube };
      var prevTopSnap = cloneCubeSnapshot(cube);
      var nextTopCube = Object.assign({}, cube, {
        position: topRes.position,
        rotation: topRes.rotation,
        quaternion: eulerXYZToQuaternion(topRes.rotation.x, topRes.rotation.y, topRes.rotation.z)
      });
      li.updateCube(nextTopCube);
      var sideTxt = topRes.side === 1
        ? (zh ? "右侧" : "hông Phải")
        : (zh ? "左侧" : "hông Trái");
      var topLabel = zh
        ? ("[顶视图] 已拉直并贴齐" + sideTxt + " #")
        : ("[TOP] Đã căn thẳng & sát " + sideTxt + " #");
      var topTag = nbMode === "raw" ? (zh ? "[原始] " : "[Đời đầu] ") : (zh ? "[滤波] " : "[Lọc nhiễu] ");
      return {
        ok: true,
        cube: cube,
        pointCount: topRes.pointCount,
        modeTag: topTag,
        toastLabel: topLabel,
        undoEntry: { id: selId, frameNum: frameNum, prevCube: prevTopSnap, afterPos: topRes.position, afterRot: topRes.rotation }
      };
    }

    var mode;
    var toastLabel;
    if (direction === "vertical") {
      var useBottom = Boolean(forceBottom) || (
        lastMKeyState.selId === selId &&
        lastMKeyState.frame === frameNum &&
        lastMKeyState.mode === "slide-top"
      );
      mode = useBottom ? "slide-bottom" : "slide-top";
      lastMKeyState = { selId: selId, frame: frameNum, mode: mode };
      toastLabel = useBottom
        ? (zh ? "[底] 已贴齐车轮 #" : "[BOTTOM] Đã kéo sát bánh xe #")
        : (zh ? "[顶] 已贴齐车顶 #" : "[TOP] Đã kéo sát nóc xe #");
    } else if (viewGroup === "FRONT") {
      mode = isFrontOrLeft ? "slide-left" : "slide-right";
      toastLabel = isFrontOrLeft
        ? (zh ? "[前视图] 已贴齐左侧 #" : "[FRONT] Đã kéo sát mép Trái #")
        : (zh ? "[前视图] 已贴齐右侧 #" : "[FRONT] Đã kéo sát mép Phải #");
    } else {
      mode = isFrontOrLeft ? "slide-front" : "slide-back";
      toastLabel = isFrontOrLeft
        ? (zh ? "[侧视图] 已贴齐车头 #" : "[SIDE] Đã kéo sát Đầu xe #")
        : (zh ? "[侧视图] 已贴齐车尾 #" : "[SIDE] Đã kéo sát Đuôi xe #");
    }

    var modeTag = (viewGroup === "FRONT" && direction !== "vertical")
      ? (nbMode === "raw" ? (zh ? "[原始] " : "[Đời đầu] ") : (zh ? "[滤波] " : "[Lọc nhiễu] "))
      : "";
    var res = computeFitLengthLocal(cube, pcPos.array, mode, { widthStrategy: nbMode });
    if (!res) return { error: "few-points" };

    var prevSlideSnap = cloneCubeSnapshot(cube);
    var nextCube = Object.assign({}, cube, {
      position: res.position
    });
    li.updateCube(nextCube);
    return {
      ok: true,
      cube: cube,
      pointCount: res.pointCount,
      modeTag: modeTag,
      toastLabel: toastLabel,
      undoEntry: { id: selId, frameNum: frameNum, prevCube: prevSlideSnap, afterPos: res.position, afterRot: cube.rotation }
    };
  }

  function runBatchSnapAllFrames(li, selId, origFrame, direction, viewGroup, nbMode, customTargetFrames) {
    var zh = isZhUi();
    if (batchSnapState.active) {
      batchSnapState.cancelled = true;
      showToast(zh ? "已停止批量贴边" : "Đã dừng kéo sát hàng loạt");
      return;
    }

    var cubesMap = (li.instancesTree[selId] && li.instancesTree[selId].cubes) || {};
    var targetFrames = Array.isArray(customTargetFrames)
      ? customTargetFrames.filter(function (fn) {
          return Number.isFinite(fn) && cubesMap[fn] && !cubesMap[fn].isEmpty;
        }).sort(function (a, b) { return a - b; })
      : Object.keys(cubesMap)
          .map(Number)
          .filter(function (fn) {
            return Number.isFinite(fn) && fn >= origFrame && cubesMap[fn] && !cubesMap[fn].isEmpty;
          })
          .sort(function (a, b) { return a - b; });

    if (!targetFrames.length) {
      showToast(zh ? "请先选择至少 1 个有效帧！" : "Hãy chọn ít nhất 1 frame có khung!", true);
      return;
    }

    if (targetFrames.length === 1 && targetFrames[0] === origFrame) {
      var singleRes = applySingleFrameSnap(li, selId, origFrame, direction, viewGroup, nbMode, false);
      if (singleRes && singleRes.ok) {
        pushSnapUndo([singleRes.undoEntry]);
        var numTxt = singleRes.cube && singleRes.cube.number != null ? singleRes.cube.number : selId;
        showToast(singleRes.modeTag + singleRes.toastLabel + numTxt + " (" + singleRes.pointCount + (zh ? " 点)" : " điểm)"));
      } else if (singleRes && singleRes.error === "few-points") {
        showToast(zh ? "目标区域内点云数量不足，无法贴边！" : "Không đủ điểm ảnh trong vùng xe để kéo sát!", true);
      }
      return;
    }

    var sampleCube = cubesMap[origFrame] || cubesMap[targetFrames[0]];
    var numLabel = sampleCube && sampleCube.number != null ? sampleCube.number : selId;
    var isFrontOrLeft = direction === "front";
    var actionText;
    if (viewGroup === "TOP") {
      actionText = isFrontOrLeft
        ? (zh ? "[顶视图] 拉直贴左" : "[TOP] Căn thẳng & sát hông Trái")
        : (zh ? "[顶视图] 拉直贴右" : "[TOP] Căn thẳng & sát hông Phải");
    } else if (viewGroup === "FRONT") {
      actionText = isFrontOrLeft
        ? (zh ? "[前视图] 贴左侧" : "[FRONT] Kéo sát mép Trái")
        : (zh ? "[前视图] 贴右侧" : "[FRONT] Kéo sát mép Phải");
    } else {
      actionText = isFrontOrLeft
        ? (zh ? "[侧视图] 贴车头" : "[SIDE] Kéo sát Đầu xe")
        : (zh ? "[侧视图] 贴车尾" : "[SIDE] Kéo sát Đuôi xe");
    }
    var modeTag = (viewGroup === "FRONT" || viewGroup === "TOP")
      ? (nbMode === "raw" ? (zh ? "[原始] " : "[Đời đầu] ") : (zh ? "[滤波] " : "[Lọc nhiễu] "))
      : "";

    var orderedFrames = targetFrames.slice();
    var origIdx = orderedFrames.indexOf(origFrame);
    if (origIdx > 0) {
      orderedFrames.splice(origIdx, 1);
      orderedFrames.unshift(origFrame);
    }

    batchSnapState.active = true;
    batchSnapState.cancelled = false;
    var batchUndo = [];
    var snappedCount = 0;

    (async function () {
      try {
        for (var i = 0; i < orderedFrames.length; i++) {
          if (batchSnapState.cancelled) break;
          var fn = orderedFrames[i];
          var curF = typeof li._currentFrame === "number" ? li._currentFrame : null;
          if (curF !== fn) {
            var prevSig = getPointCloudSignature(li);
            jumpToFrameInMainWorld(fn);
            var ready = await waitForFramePointCloudReady(li, fn, prevSig, 2200);
            if (!ready || batchSnapState.cancelled) continue;
          }
          var res = applySingleFrameSnap(li, selId, fn, direction, viewGroup, nbMode, false);
          if (res && res.ok) {
            snappedCount++;
            batchUndo.push(res.undoEntry);
          }
          showToast(
            modeTag + actionText + " #" + numLabel + " (" + (i + 1) + "/" + orderedFrames.length + ")" +
            (zh ? " · Esc 停止" : " · Esc để dừng")
          );
        }
      } finally {
        var wasCancelled = batchSnapState.cancelled;
        batchSnapState.active = false;
        batchSnapState.cancelled = false;
        if (batchUndo.length) {
          pushSnapUndo(batchUndo);
        }
        if (typeof origFrame === "number" && li._currentFrame !== origFrame) {
          jumpToFrameInMainWorld(origFrame);
        }
        if (wasCancelled) {
          showToast(modeTag + actionText + " #" + numLabel + (zh ? " 已停止 (" : " đã dừng (") + snappedCount + "/" + orderedFrames.length + " frame)");
        } else if (snappedCount > 0) {
          showToast(modeTag + actionText + " #" + numLabel + (zh ? " 完成 (" : " xong (") + snappedCount + "/" + orderedFrames.length + " frame)");
        } else {
          showToast(zh ? "所有帧均无足够点云可贴边！" : "Không có frame nào đủ điểm ảnh để kéo sát!", true);
        }
      }
    })();
  }

  var batchSnapPopupCleanup = null;

  function closeBatchSnapPopup() {
    var existing = document.getElementById("__fc_batch_snap_popup__");
    if (existing && existing.parentNode) existing.parentNode.removeChild(existing);
    if (typeof batchSnapPopupCleanup === "function") {
      try { batchSnapPopupCleanup(); } catch (e) {}
      batchSnapPopupCleanup = null;
    }
  }

  function openBatchSnapPopup(li, selId, origFrame, initialDirection, viewGroup, nbMode) {
    var zh = isZhUi();
    var existing = document.getElementById("__fc_batch_snap_popup__");
    if (existing && existing.__fcSetDirection) {
      existing.__fcSetDirection(initialDirection);
      return;
    }
    closeBatchSnapPopup();

    var cubesMap = (li.instancesTree[selId] && li.instancesTree[selId].cubes) || {};
    var totalFrames = typeof li._frameLength === "number" && li._frameLength > 0 ? li._frameLength : 20;
    var existingFrames = [];
    var existingSet = new Set();
    for (var fi = 0; fi < totalFrames; fi++) {
      if (cubesMap[fi] && !cubesMap[fi].isEmpty) {
        existingFrames.push(fi);
        existingSet.add(fi);
      }
    }
    if (!existingFrames.length) {
      showToast(zh ? "该目标没有可贴边的帧！" : "Xe này không có frame nào có khung!", true);
      return;
    }

    var sampleCube = cubesMap[origFrame] || cubesMap[existingFrames[0]];
    var numLabel = sampleCube && sampleCube.number != null ? sampleCube.number : selId;
    var currentDirection = initialDirection === "back" ? "back" : "front";
    var selectedSet = new Set();
    for (var ei = 0; ei < existingFrames.length; ei++) {
      if (existingFrames[ei] >= origFrame) selectedSet.add(existingFrames[ei]);
    }
    if (!selectedSet.size) selectedSet.add(existingFrames[0]);
    var lastClickedCell = null;

    var dirFrontLabel = viewGroup === "FRONT"
      ? (zh ? "左侧 (B)" : "Mép Trái (B)")
      : (viewGroup === "TOP" ? (zh ? "拉直+左侧 (B)" : "Thẳng & Trái (B)") : (zh ? "车头 (B)" : "Đầu xe (B)"));
    var dirBackLabel = viewGroup === "FRONT"
      ? (zh ? "右侧 (N)" : "Mép Phải (N)")
      : (viewGroup === "TOP" ? (zh ? "拉直+右侧 (N)" : "Thẳng & Phải (N)") : (zh ? "车尾 (N)" : "Đuôi xe (N)"));
    var modeBadge = (viewGroup === "FRONT" || viewGroup === "TOP")
      ? (nbMode === "raw" ? (zh ? "原始" : "Đời đầu") : (zh ? "滤波" : "Lọc nhiễu"))
      : "";

    var wrap = document.createElement("div");
    wrap.id = "__fc_batch_snap_popup__";
    wrap.style.cssText = [
      "position:fixed",
      "top:50%",
      "left:50%",
      "transform:translate(-50%,-50%)",
      "z-index:2147483646",
      "width:440px",
      "max-width:calc(100vw - 28px)",
      "background:rgba(15,23,42,0.97)",
      "color:#f8fafc",
      "border:1px solid rgba(56,189,248,0.45)",
      "border-radius:14px",
      "padding:14px 16px",
      "box-shadow:0 22px 60px rgba(0,0,0,0.62)",
      "backdrop-filter:blur(12px)",
      "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif",
      "font-size:13px"
    ].join(";");

    var html = [
      '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">',
      '  <div>',
      '    <div style="font-weight:700;font-size:14px;color:#38bdf8;">' +
        (zh ? "批量贴边" : "Kéo sát hàng loạt") + " · #" + numLabel + " · " + viewGroup +
        (modeBadge ? (' <span style="font-size:11px;padding:2px 6px;border-radius:5px;background:rgba(56,189,248,0.18);color:#bae6fd;margin-left:4px;">' + modeBadge + "</span>") : "") +
      "    </div>",
      '    <div style="font-size:11px;color:#94a3b8;margin-top:2px;">' +
        (zh ? ("当前第 " + (origFrame + 1) + " 帧 · 点击或填区间选帧（保持尺寸不变）") : ("Đang ở Frame " + (origFrame + 1) + " · Chọn dải frame cần kéo sát (giữ nguyên kích thước)")) +
      "    </div>",
      "  </div>",
      '  <button type="button" id="__fc_bs_close__" style="background:none;border:none;color:#94a3b8;font-size:18px;cursor:pointer;line-height:1;padding:2px 6px;">×</button>',
      "</div>",

      '<div style="display:flex;gap:6px;margin-bottom:10px;">',
      '  <button type="button" id="__fc_bs_dir_front__" style="flex:1;padding:7px 10px;border-radius:8px;cursor:pointer;font-size:12px;font-weight:700;border:1px solid rgba(148,163,184,0.3);"></button>',
      '  <button type="button" id="__fc_bs_dir_back__" style="flex:1;padding:7px 10px;border-radius:8px;cursor:pointer;font-size:12px;font-weight:700;border:1px solid rgba(148,163,184,0.3);"></button>',
      "</div>",

      '<div style="display:flex;align-items:center;gap:6px;margin-bottom:10px;flex-wrap:wrap;">',
      '  <span style="font-size:12px;color:#cbd5e1;">' + (zh ? "从" : "Từ") + "</span>",
      '  <input id="__fc_bs_from__" type="number" min="1" max="' + totalFrames + '" style="width:58px;padding:4px 6px;border-radius:6px;border:1px solid rgba(148,163,184,0.35);background:#0f172a;color:#f8fafc;font-size:12px;text-align:center;" />',
      '  <span style="font-size:12px;color:#cbd5e1;">' + (zh ? "到" : "đến") + "</span>",
      '  <input id="__fc_bs_to__" type="number" min="1" max="' + totalFrames + '" style="width:58px;padding:4px 6px;border-radius:6px;border:1px solid rgba(148,163,184,0.35);background:#0f172a;color:#f8fafc;font-size:12px;text-align:center;" />',
      '  <button type="button" id="__fc_bs_q_fromcur__" style="margin-left:auto;padding:4px 8px;border-radius:6px;border:1px solid rgba(148,163,184,0.3);background:rgba(30,41,59,0.9);color:#e2e8f0;font-size:11px;cursor:pointer;">' + (zh ? "从当前" : "Từ hiện tại") + "</button>",
      '  <button type="button" id="__fc_bs_q_all__" style="padding:4px 8px;border-radius:6px;border:1px solid rgba(148,163,184,0.3);background:rgba(30,41,59,0.9);color:#e2e8f0;font-size:11px;cursor:pointer;">' + (zh ? "全部" : "Tất cả") + "</button>",
      '  <button type="button" id="__fc_bs_q_clear__" style="padding:4px 8px;border-radius:6px;border:1px solid rgba(148,163,184,0.3);background:rgba(30,41,59,0.9);color:#94a3b8;font-size:11px;cursor:pointer;">' + (zh ? "清空" : "Bỏ") + "</button>",
      "</div>",

      '<div style="background:rgba(2,6,23,0.55);border:1px solid rgba(148,163,184,0.18);border-radius:10px;padding:9px;margin-bottom:12px;">',
      '  <div style="display:flex;align-items:center;justify-content:space-between;font-size:11px;color:#94a3b8;margin-bottom:7px;">',
      "    <span>" + (zh ? "目标帧时间轴（Shift+点击选区间）" : "Timeline của xe (Shift+Click chọn dải)") + "</span>",
      '    <span><span style="color:#38bdf8;">■</span> ' + (zh ? "已选" : "Sẽ kéo") + ' · <span style="color:#10b981;">■</span> ' + (zh ? "有框" : "Có khung") + "</span>",
      "  </div>",
      '  <div id="__fc_bs_grid__" style="display:grid;grid-template-columns:repeat(10,1fr);gap:4px;"></div>',
      "</div>",

      '<div style="display:flex;align-items:center;justify-content:flex-end;gap:8px;">',
      '  <button type="button" id="__fc_bs_cancel__" style="padding:7px 12px;border-radius:8px;border:1px solid rgba(148,163,184,0.3);background:rgba(30,41,59,0.9);color:#cbd5e1;font-size:12px;font-weight:600;cursor:pointer;">' + (zh ? "关闭 (Esc)" : "Đóng (Esc)") + "</button>",
      '  <button type="button" id="__fc_bs_run__" style="padding:7px 14px;border-radius:8px;border:none;background:linear-gradient(135deg,#0284c7,#2563eb);color:#ffffff;font-size:12px;font-weight:700;cursor:pointer;"></button>',
      "</div>"
    ].join("");
    wrap.innerHTML = html;
    document.body.appendChild(wrap);

    var btnFront = wrap.querySelector("#__fc_bs_dir_front__");
    var btnBack = wrap.querySelector("#__fc_bs_dir_back__");
    var inpFrom = wrap.querySelector("#__fc_bs_from__");
    var inpTo = wrap.querySelector("#__fc_bs_to__");
    var gridEl = wrap.querySelector("#__fc_bs_grid__");
    var btnRun = wrap.querySelector("#__fc_bs_run__");
    btnFront.textContent = dirFrontLabel;
    btnBack.textContent = dirBackLabel;

    function syncInputsFromSet() {
      var arr = Array.from(selectedSet).sort(function (a, b) { return a - b; });
      if (arr.length) {
        inpFrom.value = String(arr[0] + 1);
        inpTo.value = String(arr[arr.length - 1] + 1);
      } else {
        inpFrom.value = "";
        inpTo.value = "";
      }
    }

    function updateDirectionButtons() {
      var isFront = currentDirection === "front";
      btnFront.style.background = isFront ? "rgba(14,165,233,0.28)" : "rgba(30,41,59,0.75)";
      btnFront.style.borderColor = isFront ? "#38bdf8" : "rgba(148,163,184,0.28)";
      btnFront.style.color = isFront ? "#e0f2fe" : "#94a3b8";
      btnBack.style.background = !isFront ? "rgba(14,165,233,0.28)" : "rgba(30,41,59,0.75)";
      btnBack.style.borderColor = !isFront ? "#38bdf8" : "rgba(148,163,184,0.28)";
      btnBack.style.color = !isFront ? "#e0f2fe" : "#94a3b8";
    }

    function renderGrid() {
      gridEl.innerHTML = "";
      for (var f = 0; f < totalFrames; f++) {
        var hasBox = existingSet.has(f);
        var isSel = selectedSet.has(f);
        var isCur = f === origFrame;
        var cell = document.createElement("button");
        cell.type = "button";
        cell.textContent = String(f + 1);
        cell.disabled = !hasBox;
        cell.style.cssText = [
          "height:26px",
          "border-radius:6px",
          "font-size:11px",
          "font-weight:700",
          "padding:0",
          hasBox ? "cursor:pointer" : "cursor:not-allowed",
          isSel
            ? "background:#0284c7;color:#ffffff;border:1.5px solid " + (isCur ? "#fde047" : "#38bdf8")
            : (hasBox
                ? "background:rgba(16,185,129,0.22);color:#a7f3d0;border:1px solid " + (isCur ? "#fde047" : "rgba(16,185,129,0.45)")
                : "background:rgba(30,41,59,0.35);color:#475569;border:1px solid rgba(71,85,105,0.2)")
        ].join(";");
        if (hasBox) {
          (function (frameIdx) {
            cell.addEventListener("click", function (ev) {
              if (ev.shiftKey && lastClickedCell !== null) {
                var lo = Math.min(lastClickedCell, frameIdx);
                var hi = Math.max(lastClickedCell, frameIdx);
                for (var r = lo; r <= hi; r++) {
                  if (existingSet.has(r)) selectedSet.add(r);
                }
              } else {
                if (selectedSet.has(frameIdx)) selectedSet.delete(frameIdx);
                else selectedSet.add(frameIdx);
              }
              lastClickedCell = frameIdx;
              syncInputsFromSet();
              renderGrid();
            });
          })(f);
        }
        gridEl.appendChild(cell);
      }
      var count = selectedSet.size;
      btnRun.disabled = count === 0;
      btnRun.style.opacity = count === 0 ? "0.45" : "1";
      btnRun.textContent = zh
        ? ("贴边 " + count + " 帧 (Enter)")
        : ("Kéo sát " + count + " frame (Enter)");
    }

    function applyRangeFromInputs() {
      var a = parseInt(inpFrom.value, 10);
      var b = parseInt(inpTo.value, 10);
      if (!Number.isFinite(a) || !Number.isFinite(b)) return;
      var lo = Math.max(0, Math.min(a, b) - 1);
      var hi = Math.min(totalFrames - 1, Math.max(a, b) - 1);
      selectedSet.clear();
      for (var f = lo; f <= hi; f++) {
        if (existingSet.has(f)) selectedSet.add(f);
      }
      renderGrid();
    }

    function executeRun() {
      var list = Array.from(selectedSet).sort(function (a, b) { return a - b; });
      if (!list.length) return;
      var dirToRun = currentDirection;
      closeBatchSnapPopup();
      runBatchSnapAllFrames(li, selId, origFrame, dirToRun, viewGroup, nbMode, list);
    }

    wrap.__fcSetDirection = function (nextDir) {
      currentDirection = nextDir === "back" ? "back" : "front";
      updateDirectionButtons();
    };

    btnFront.addEventListener("click", function () { wrap.__fcSetDirection("front"); });
    btnBack.addEventListener("click", function () { wrap.__fcSetDirection("back"); });
    inpFrom.addEventListener("input", applyRangeFromInputs);
    inpTo.addEventListener("input", applyRangeFromInputs);
    wrap.querySelector("#__fc_bs_q_fromcur__").addEventListener("click", function () {
      selectedSet.clear();
      for (var i = 0; i < existingFrames.length; i++) {
        if (existingFrames[i] >= origFrame) selectedSet.add(existingFrames[i]);
      }
      syncInputsFromSet();
      renderGrid();
    });
    wrap.querySelector("#__fc_bs_q_all__").addEventListener("click", function () {
      selectedSet.clear();
      for (var i = 0; i < existingFrames.length; i++) selectedSet.add(existingFrames[i]);
      syncInputsFromSet();
      renderGrid();
    });
    wrap.querySelector("#__fc_bs_q_clear__").addEventListener("click", function () {
      selectedSet.clear();
      syncInputsFromSet();
      renderGrid();
    });
    wrap.querySelector("#__fc_bs_close__").addEventListener("click", closeBatchSnapPopup);
    wrap.querySelector("#__fc_bs_cancel__").addEventListener("click", closeBatchSnapPopup);
    btnRun.addEventListener("click", executeRun);

    function onPopupKey(ev) {
      if (!document.getElementById("__fc_batch_snap_popup__")) return;
      if (ev.key === "Escape") {
        ev.preventDefault();
        ev.stopPropagation();
        closeBatchSnapPopup();
      } else if (ev.key === "Enter") {
        ev.preventDefault();
        ev.stopPropagation();
        executeRun();
      }
    }
    window.addEventListener("keydown", onPopupKey, true);
    batchSnapPopupCleanup = function () {
      window.removeEventListener("keydown", onPopupKey, true);
    };

    syncInputsFromSet();
    updateDirectionButtons();
    renderGrid();
  }

  function fitSelectedCubeLength(direction, forceBottom, allFrames) {
    var li = window.lidarInstances;
    if (!li || !li.instancesTree || typeof li.updateCube !== "function") {
      showToast("Không tìm thấy lidarInstances!", true);
      return;
    }

    var pcPos = li.pointCloudData && li.pointCloudData.geometry && li.pointCloudData.geometry.attributes && li.pointCloudData.geometry.attributes.position;
    if (!pcPos || !pcPos.array || pcPos.array.length < 3) {
      showToast("Không đọc được điểm ảnh PointCloud!", true);
      return;
    }

    var store = findReduxStore();
    var lidarState = store && store.getState ? store.getState().lidar : null;
    var selId = lidarState && lidarState.selectedCube;
    if (!selId) {
      showToast(isZhUi() ? "请先选择一个目标后再贴边！" : "Hãy chọn 1 xe trước khi kéo sát!", true);
      return;
    }

    var curFrame = li._currentFrame;
    var cubesMap = li.instancesTree[selId] && li.instancesTree[selId].cubes;
    var cube = cubesMap && cubesMap[curFrame];
    if (!cube || cube.isEmpty) {
      showToast(isZhUi() ? "当前帧中选中的目标没有框！" : "Xe đang chọn không có box ở frame hiện tại!", true);
      return;
    }

    var hoveredView = detectHoveredView();
    var viewGroup = hoveredView === "FRONT" ? "FRONT" : (hoveredView === "TOP" ? "TOP" : "SIDE");
    var nbMode = getNbSnapMode();

    if (allFrames && direction !== "vertical") {
      if (batchSnapState.active) {
        batchSnapState.cancelled = true;
        showToast(isZhUi() ? "已停止批量贴边" : "Đã dừng kéo sát hàng loạt");
        return;
      }
      openBatchSnapPopup(li, selId, curFrame, direction, viewGroup, nbMode);
      return;
    }

    var zh = isZhUi();
    var res = applySingleFrameSnap(li, selId, curFrame, direction, viewGroup, nbMode, forceBottom);
    if (!res || res.error === "few-points") {
      showToast(zh ? "目标区域内点云数量不足，无法贴边！" : "Không đủ điểm ảnh trong vùng xe để kéo sát!", true);
      return;
    }
    if (res.unchanged) return;
    if (res.ok) {
      pushSnapUndo([res.undoEntry]);
      showToast(res.modeTag + res.toastLabel + (cube.number != null ? cube.number : selId) + " (" + res.pointCount + (zh ? " 点)" : " điểm)"));
    }
  }

  var NB_MODE_STORAGE_KEY = "fc_nb_snap_mode";
  var nbPopupHideTimer = null;
  var nbPopupRemoveTimer = null;

  function getNbSnapMode() {
    try {
      return window.localStorage && window.localStorage.getItem(NB_MODE_STORAGE_KEY) === "raw" ? "raw" : "smart";
    } catch {
      return "smart";
    }
  }

  function applyNbPopupVisualState(popup, mode) {
    var slider = popup.querySelector("#__fc_nb_mode_slider__");
    var smartBtn = popup.querySelector('[data-mode="smart"]');
    var rawBtn = popup.querySelector('[data-mode="raw"]');
    var isRaw = mode === "raw";

    if (slider) {
      slider.style.transform = isRaw ? "translateX(calc(100% + 4px))" : "translateX(0)";
      slider.style.background = isRaw
        ? "linear-gradient(135deg, rgba(251,191,36,0.24), rgba(245,158,11,0.16))"
        : "linear-gradient(135deg, rgba(56,189,248,0.24), rgba(54,243,173,0.16))";
      slider.style.border = isRaw
        ? "1px solid rgba(251,191,36,0.62)"
        : "1px solid rgba(56,189,248,0.58)";
      slider.style.boxShadow = isRaw
        ? "0 4px 16px rgba(245,158,11,0.18)"
        : "0 4px 16px rgba(56,189,248,0.18)";
    }

    if (smartBtn) {
      smartBtn.style.color = !isRaw ? "#f8fafc" : "#94a3b8";
      smartBtn.style.opacity = !isRaw ? "1" : "0.72";
    }
    if (rawBtn) {
      rawBtn.style.color = isRaw ? "#fef3c7" : "#94a3b8";
      rawBtn.style.opacity = isRaw ? "1" : "0.72";
    }
  }

  function showNbModePopup(nextMode, prevMode) {
    try {
      if (nbPopupHideTimer) { clearTimeout(nbPopupHideTimer); nbPopupHideTimer = null; }
      if (nbPopupRemoveTimer) { clearTimeout(nbPopupRemoveTimer); nbPopupRemoveTimer = null; }

      var popup = document.getElementById("__fc_nb_mode_popup__");
      var isNew = !popup;

      if (isNew) {
        popup = document.createElement("div");
        popup.id = "__fc_nb_mode_popup__";
        popup.style.cssText = [
          "position:fixed",
          "bottom:24px",
          "left:50%",
          "transform:translate(-50%, 14px)",
          "opacity:0",
          "z-index:2147483647",
          "width:388px",
          "max-width:calc(100vw - 32px)",
          "padding:7px",
          "border-radius:14px",
          "background:rgba(15,23,42,0.92)",
          "backdrop-filter:blur(12px)",
          "-webkit-backdrop-filter:blur(12px)",
          "border:1px solid rgba(148,163,184,0.24)",
          "box-shadow:0 14px 34px rgba(0,0,0,0.48)",
          "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif",
          "pointer-events:none",
          "transition:opacity 220ms ease, transform 250ms cubic-bezier(0.22, 1, 0.36, 1)"
        ].join(";");

        var track = document.createElement("div");
        track.style.cssText = [
          "position:relative",
          "display:grid",
          "grid-template-columns:1fr 1fr",
          "gap:4px",
          "padding:3px",
          "border-radius:11px",
          "background:rgba(2,6,23,0.55)"
        ].join(";");

        var slider = document.createElement("div");
        slider.id = "__fc_nb_mode_slider__";
        slider.style.cssText = [
          "position:absolute",
          "top:3px",
          "bottom:3px",
          "left:3px",
          "width:calc(50% - 5px)",
          "border-radius:9px",
          "box-sizing:border-box",
          "transition:transform 260ms cubic-bezier(0.22, 1, 0.36, 1), background 240ms ease, border-color 240ms ease, box-shadow 240ms ease"
        ].join(";");
        track.appendChild(slider);

        var zh = isZhUi();
        var items = zh
          ? [
              { mode: "smart", title: "汽车 · 智能滤波", sub: "过滤后视镜与噪点" },
              { mode: "raw", title: "自行车 · 原始边界", sub: "贴齐最外侧点" }
            ]
          : [
              { mode: "smart", title: "Ô tô · Lọc nhiễu", sub: "Bỏ qua gương & điểm lẻ" },
              { mode: "raw", title: "Xe đạp · Đời đầu", sub: "Sát điểm ngoài cùng" }
            ];
        for (var i = 0; i < items.length; i++) {
          var item = items[i];
          var cell = document.createElement("div");
          cell.setAttribute("data-mode", item.mode);
          cell.style.cssText = [
            "position:relative",
            "z-index:1",
            "display:flex",
            "flex-direction:column",
            "align-items:center",
            "justify-content:center",
            "text-align:center",
            "padding:8px 10px",
            "border-radius:9px",
            "transition:color 220ms ease, opacity 220ms ease"
          ].join(";");

          var titleEl = document.createElement("div");
          titleEl.textContent = item.title;
          titleEl.style.cssText = "font-size:12.5px;font-weight:700;line-height:1.25;letter-spacing:0.1px;";

          var subEl = document.createElement("div");
          subEl.textContent = item.sub;
          subEl.style.cssText = "font-size:10.5px;font-weight:500;opacity:0.78;margin-top:2px;line-height:1.2;";

          cell.appendChild(titleEl);
          cell.appendChild(subEl);
          track.appendChild(cell);
        }

        var footer = document.createElement("div");
        footer.style.cssText = [
          "display:flex",
          "align-items:center",
          "justify-content:center",
          "gap:6px",
          "padding:6px 6px 2px",
          "font-size:11px",
          "color:#94a3b8"
        ].join(";");

        var kbdStyle = "display:inline-block;padding:1px 6px;border-radius:5px;background:rgba(148,163,184,0.16);border:1px solid rgba(148,163,184,0.28);color:#e2e8f0;font-size:10px;font-weight:700;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;";
        footer.innerHTML = zh
          ? ('<span>N / B 贴边模式</span><span>·</span><span style="' + kbdStyle + '">Shift</span><span>+</span><span style="' + kbdStyle + '">`</span><span>切换</span>')
          : ('<span>Chế độ N / B</span><span>·</span><span style="' + kbdStyle + '">Shift</span><span>+</span><span style="' + kbdStyle + '">`</span><span>để chuyển</span>');

        popup.appendChild(track);
        popup.appendChild(footer);
        document.body.appendChild(popup);

        // Start slider at previous mode so user sees a smooth slide animation to nextMode
        applyNbPopupVisualState(popup, prevMode || nextMode);
        void popup.offsetWidth;
        requestAnimationFrame(function () {
          popup.style.opacity = "1";
          popup.style.transform = "translate(-50%, 0)";
          applyNbPopupVisualState(popup, nextMode);
        });
      } else {
        popup.style.opacity = "1";
        popup.style.transform = "translate(-50%, 0)";
        applyNbPopupVisualState(popup, nextMode);
      }

      nbPopupHideTimer = setTimeout(function () {
        if (!popup || !popup.parentNode) return;
        popup.style.opacity = "0";
        popup.style.transform = "translate(-50%, 10px)";
        nbPopupRemoveTimer = setTimeout(function () {
          if (popup && popup.parentNode) popup.parentNode.removeChild(popup);
        }, 250);
      }, 1900);
    } catch (e) {}
  }

  function toggleNbSnapMode() {
    var prev = getNbSnapMode();
    var next = prev === "raw" ? "smart" : "raw";
    try {
      if (window.localStorage) window.localStorage.setItem(NB_MODE_STORAGE_KEY, next);
    } catch {}
    showNbModePopup(next, prev);
    return next;
  }

  // ===== Shift + Tab: Auto-create frames with Ego-Pose compensation & square lock =====
  var AUTO_FRAMES_PREFS_KEY = "fc_auto_frames_prefs_v1";
  var lastAutoCreatedBatch = null;
  var pendingGroundSnapMap = {}; // { [frameNum]: [{ id, expectedPos, createdAt }] }
  var groundSnapWatcherTimer = null;
  var groundSnapLastFrame = null;
  var groundSnapLastPcSig = "";

  function getPointCloudSignature(li) {
    try {
      var geom = li && li.pointCloudData && li.pointCloudData.geometry;
      var posAttr = geom && geom.attributes && geom.attributes.position;
      if (!posAttr || !posAttr.array || posAttr.array.length < 6) return "";
      var a = posAttr.array;
      return String(geom.uuid || "") + ":" + String(posAttr.version || 0) + ":" + a.length + ":" +
        Number(a[0]).toFixed(3) + "," + Number(a[1]).toFixed(3) + "," + Number(a[a.length - 1]).toFixed(3);
    } catch (e) {
      return "";
    }
  }

  function computeLidarGroundSnapLocal(cube, pointsArray) {
    if (!cube || !cube.position || !cube.dimension || !pointsArray || pointsArray.length < 15) return null;
    var cx = Number(cube.position.x), cy = Number(cube.position.y), cz = Number(cube.position.z);
    var dx = Number(cube.dimension.x), dy = Number(cube.dimension.y), dz = Number(cube.dimension.z);
    if (!Number.isFinite(cx) || !Number.isFinite(cy) || !Number.isFinite(cz)) return null;
    if (!Number.isFinite(dx) || !Number.isFinite(dy) || !Number.isFinite(dz) || dy <= 0.1) return null;

    var rot = cube.rotation || { x: 0, y: 0, z: 0 };
    var rx = Number(rot.x) || 0, ry = Number(rot.y) || 0, rz = Number(rot.z) || 0;
    var cxr = Math.cos(rx), sxr = Math.sin(rx);
    var cyr = Math.cos(ry), syr = Math.sin(ry);
    var czr = Math.cos(rz), szr = Math.sin(rz);

    var rxx = cyr * czr;
    var rxy = cxr * szr + sxr * syr * czr;
    var rxz = sxr * szr - cxr * syr * czr;
    var uyx = -cyr * szr;
    var uyy = cxr * czr - sxr * syr * szr;
    var uyz = sxr * czr + cxr * syr * szr;
    var fzx = syr;
    var fzy = -sxr * cyr;
    var fzz = cxr * cyr;

    var halfW = (dx / 2) * 1.15 + 0.25;
    var halfL = (dz / 2) * 1.08 + 0.25;
    var minLocalY = -(dy / 2) - 0.38;
    var maxLocalY = -(dy / 2) + 0.35;
    var maxRadius = Math.hypot(halfW, Math.max(dy / 2, Math.abs(minLocalY), Math.abs(maxLocalY)), halfL) + 0.1;

    var bandYs = [];
    var len = pointsArray.length - (pointsArray.length % 3);
    for (var i = 0; i < len; i += 3) {
      var px = pointsArray[i] - cx;
      if (px > maxRadius || px < -maxRadius) continue;
      var py = pointsArray[i + 1] - cy;
      if (py > maxRadius || py < -maxRadius) continue;
      var pz = pointsArray[i + 2] - cz;
      if (pz > maxRadius || pz < -maxRadius) continue;

      var lx = px * rxx + py * rxy + pz * rxz;
      if (lx > halfW || lx < -halfW) continue;
      var lz = px * fzx + py * fzy + pz * fzz;
      if (lz > halfL || lz < -halfL) continue;
      var ly = px * uyx + py * uyy + pz * uyz;
      if (ly < minLocalY || ly > maxLocalY) continue;
      bandYs.push(ly);
    }

    var m = bandYs.length;
    if (m < 5) return null;
    bandYs.sort(function (a, b) { return a - b; });

    var groundLy = null;
    for (var k = 0; k < m - 2; k++) {
      if ((bandYs[k + 2] - bandYs[k]) <= 0.05) {
        groundLy = bandYs[k];
        break;
      }
    }
    if (groundLy === null) {
      groundLy = bandYs[Math.min(m - 1, Math.floor(m * 0.1))];
    }

    var offsetY = groundLy + 0.005 + (dy / 2);
    if (!Number.isFinite(offsetY) || Math.abs(offsetY) < 0.015 || Math.abs(offsetY) > 0.32) {
      return null;
    }

    return {
      position: {
        x: cx + uyx * offsetY,
        y: cy + uyy * offsetY,
        z: cz + uyz * offsetY
      },
      offsetY: offsetY
    };
  }

  function stopGroundSnapWatcherIfEmpty() {
    var keys = Object.keys(pendingGroundSnapMap);
    if (!keys.length && groundSnapWatcherTimer) {
      clearInterval(groundSnapWatcherTimer);
      groundSnapWatcherTimer = null;
    }
  }

  function startGroundSnapWatcher() {
    if (groundSnapWatcherTimer) return;
    var liInit = window.lidarInstances;
    groundSnapLastFrame = liInit && typeof liInit._currentFrame === "number" ? liInit._currentFrame : null;
    groundSnapLastPcSig = getPointCloudSignature(liInit);

    groundSnapWatcherTimer = setInterval(function () {
      var now = Date.now();
      var frameKeys = Object.keys(pendingGroundSnapMap);
      if (!frameKeys.length) {
        stopGroundSnapWatcherIfEmpty();
        return;
      }
      // Expire stale pending entries older than 3 minutes
      for (var ek = 0; ek < frameKeys.length; ek++) {
        var fk = frameKeys[ek];
        var arr = pendingGroundSnapMap[fk];
        if (!Array.isArray(arr)) { delete pendingGroundSnapMap[fk]; continue; }
        var kept = arr.filter(function (item) { return (now - item.createdAt) < 180000; });
        if (kept.length) pendingGroundSnapMap[fk] = kept;
        else delete pendingGroundSnapMap[fk];
      }
      if (!Object.keys(pendingGroundSnapMap).length) {
        stopGroundSnapWatcherIfEmpty();
        return;
      }

      var li = window.lidarInstances;
      if (!li || !li.instancesTree || typeof li.updateCube !== "function") return;
      var curF = typeof li._currentFrame === "number" ? li._currentFrame : null;
      if (curF === null) return;

      var curPcSig = getPointCloudSignature(li);
      if (curF !== groundSnapLastFrame) {
        // Wait until the point cloud actually switches to the new frame's geometry
        if (!curPcSig || curPcSig === groundSnapLastPcSig) return;
        groundSnapLastFrame = curF;
        groundSnapLastPcSig = curPcSig;
      } else {
        groundSnapLastPcSig = curPcSig;
      }

      var pendingList = pendingGroundSnapMap[curF];
      if (!pendingList || !pendingList.length) return;
      var pcAttr = li.pointCloudData && li.pointCloudData.geometry && li.pointCloudData.geometry.attributes && li.pointCloudData.geometry.attributes.position;
      if (!pcAttr || !pcAttr.array || pcAttr.array.length < 15) return;

      // Consume immediately so each auto-created frame is snapped at most ONCE
      delete pendingGroundSnapMap[curF];
      stopGroundSnapWatcherIfEmpty();

      var undoBatch = [];
      var lastCm = 0;
      for (var pi = 0; pi < pendingList.length; pi++) {
        var item = pendingList[pi];
        var cube = li.instancesTree[item.id] && li.instancesTree[item.id].cubes && li.instancesTree[item.id].cubes[curF];
        if (!cube || cube.isEmpty || !cube.position) continue;
        // Skip if user already manually moved this cube before we snapped it
        if (item.expectedPos) {
          var movedDist = Math.hypot(
            (Number(cube.position.x) || 0) - item.expectedPos.x,
            (Number(cube.position.y) || 0) - item.expectedPos.y,
            (Number(cube.position.z) || 0) - item.expectedPos.z
          );
          if (movedDist > 0.03) continue;
        }
        var snapped = computeLidarGroundSnapLocal(cube, pcAttr.array);
        if (!snapped) continue;

        var prevSnap = cloneCubeSnapshot(cube);
        var nextCube = Object.assign({}, cube, { position: snapped.position });
        li.updateCube(nextCube);
        undoBatch.push({
          id: item.id,
          frameNum: curF,
          prevCube: prevSnap,
          afterPos: snapped.position,
          afterRot: cube.rotation
        });
        lastCm = Math.round(snapped.offsetY * 100);
      }

      if (undoBatch.length) {
        if (typeof li.emitViewRefresh === "function") {
          try { li.emitViewRefresh(); } catch (e) {}
        }
        pushSnapUndo(undoBatch);
        var zh = isZhUi();
        var sign = lastCm > 0 ? "+" : "";
        showToast(
          zh
            ? ("已自动贴齐地面 · 第 " + (curF + 1) + " 帧 (" + sign + lastCm + "cm)")
            : ("Tự hạ đáy bám đất LiDAR · Frame " + (curF + 1) + " (" + sign + lastCm + "cm)")
        );
      }
    }, 120);
  }

  function loadAutoFramesPrefs() {
    try {
      var raw = window.localStorage && window.localStorage.getItem(AUTO_FRAMES_PREFS_KEY);
      if (raw) {
        var p = JSON.parse(raw);
        if (p && typeof p === "object") {
          return {
            count: Math.max(1, Math.floor(Number(p.count) || 5)),
            direction: p.direction === -1 ? -1 : 1,
            keepSquare: p.keepSquare !== false,
            overwriteExisting: Boolean(p.overwriteExisting),
            autoGroundSnap: p.autoGroundSnap !== false
          };
        }
      }
    } catch (e) {}
    return { count: 5, direction: 1, keepSquare: true, overwriteExisting: false, autoGroundSnap: true };
  }

  function saveAutoFramesPrefs(prefs) {
    try {
      if (window.localStorage) window.localStorage.setItem(AUTO_FRAMES_PREFS_KEY, JSON.stringify(prefs));
    } catch (e) {}
  }

  function isCubeParkedLabelLocal(cube) {
    if (!cube) return false;
    try {
      var lblStr = typeof cube.labels === "string"
        ? cube.labels.toLowerCase()
        : JSON.stringify(cube.labels || {}).toLowerCase();
      if (lblStr.indexOf("moving") !== -1 || lblStr.indexOf("运动") !== -1) return false;
      return lblStr.indexOf("parked") !== -1 || lblStr.indexOf("static") !== -1 || lblStr.indexOf("静止") !== -1;
    } catch (e) {
      return false;
    }
  }

  function medianNumberLocal(arr) {
    if (!arr || !arr.length) return 0;
    var sorted = arr.slice().sort(function (a, b) { return a - b; });
    var mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  }

  function composeEgoTransformsLocal(tf1, tf2) {
    var dYaw = wrapAnglePiLocal(tf1.dYaw + tf2.dYaw);
    var c = Math.cos(dYaw);
    var s = Math.sin(dYaw);
    return {
      dYaw: dYaw,
      cos: c,
      sin: s,
      tx: tf1.tx * tf2.cos + tf1.tz * tf2.sin + tf2.tx,
      ty: tf1.ty + tf2.ty,
      tz: -tf1.tx * tf2.sin + tf1.tz * tf2.cos + tf2.tz,
      anchorCount: Math.min(tf1.anchorCount || 0, tf2.anchorCount || 0)
    };
  }

  function estimateEgoStep2DLocal(instancesTree, fromFrame, toFrame, excludeId) {
    if (!instancesTree || typeof instancesTree !== "object") return null;
    if (fromFrame === toFrame) {
      return { dYaw: 0, cos: 1, sin: 0, tx: 0, ty: 0, tz: 0, anchorCount: 0 };
    }
    var frameSpan = Math.max(1, Math.abs(toFrame - fromFrame));
    var pairs = [];
    var ids = Object.keys(instancesTree);
    for (var i = 0; i < ids.length; i++) {
      var id = ids[i];
      if (excludeId != null && String(id) === String(excludeId)) continue;
      var entry = instancesTree[id];
      if (!entry || !entry.cubes) continue;
      var c0 = entry.cubes[fromFrame];
      var c1 = entry.cubes[toFrame];
      if (!c0 || !c1 || c0.isEmpty || c1.isEmpty || !c0.position || !c1.position) continue;
      if (!isCubeParkedLabelLocal(c0) || !isCubeParkedLabelLocal(c1)) continue;
      if (c0.dimension && c1.dimension) {
        var ddx = Math.abs((Number(c1.dimension.x) || 0) - (Number(c0.dimension.x) || 0));
        var ddz = Math.abs((Number(c1.dimension.z) || 0) - (Number(c0.dimension.z) || 0));
        if (ddx > 0.5 || ddz > 0.5) continue;
      }
      var hasRot = Boolean(c0.rotation && c1.rotation &&
        Number.isFinite(Number(c0.rotation.y)) && Number.isFinite(Number(c1.rotation.y)));
      var dRotY = hasRot ? wrapAnglePiLocal(Number(c1.rotation.y) - Number(c0.rotation.y)) : null;
      pairs.push({
        x0: Number(c0.position.x) || 0, y0: Number(c0.position.y) || 0, z0: Number(c0.position.z) || 0,
        x1: Number(c1.position.x) || 0, y1: Number(c1.position.y) || 0, z1: Number(c1.position.z) || 0,
        dRotY: dRotY
      });
    }
    if (pairs.length < 2) return null;

    function solveRigid(subset) {
      var n = subset.length;
      var mx0 = 0, mz0 = 0, mx1 = 0, mz1 = 0;
      var dys = [];
      for (var k = 0; k < n; k++) {
        mx0 += subset[k].x0; mz0 += subset[k].z0;
        mx1 += subset[k].x1; mz1 += subset[k].z1;
        dys.push(subset[k].y1 - subset[k].y0);
      }
      mx0 /= n; mz0 /= n; mx1 /= n; mz1 /= n;
      var numS = 0, denC = 0;
      for (var k2 = 0; k2 < n; k2++) {
        var ux = subset[k2].x0 - mx0, uz = subset[k2].z0 - mz0;
        var vx = subset[k2].x1 - mx1, vz = subset[k2].z1 - mz1;
        denC += (ux * vx + uz * vz);
        numS += (uz * vx - ux * vz);
      }
      if (Math.hypot(numS, denC) < 1e-4) return null;
      var dYaw = Math.atan2(numS, denC);
      var c = Math.cos(dYaw), s = Math.sin(dYaw);
      var rawTy = medianNumberLocal(dys);
      var maxTy = frameSpan * 0.03;
      var ty = Math.max(-maxTy, Math.min(maxTy, rawTy));
      return {
        dYaw: dYaw, cos: c, sin: s,
        tx: mx1 - (mx0 * c + mz0 * s),
        ty: ty,
        tz: mz1 - (-mx0 * s + mz0 * c)
      };
    }

    function solveTranslationWithYaw(subset, fixedYaw) {
      var n = subset.length;
      var c = Math.cos(fixedYaw), s = Math.sin(fixedYaw);
      var txSum = 0, tzSum = 0;
      var dys = [];
      for (var k = 0; k < n; k++) {
        txSum += subset[k].x1 - (subset[k].x0 * c + subset[k].z0 * s);
        tzSum += subset[k].z1 - (-subset[k].x0 * s + subset[k].z0 * c);
        dys.push(subset[k].y1 - subset[k].y0);
      }
      var rawTy = medianNumberLocal(dys);
      var maxTy = frameSpan * 0.03;
      var ty = Math.max(-maxTy, Math.min(maxTy, rawTy));
      return { dYaw: fixedYaw, cos: c, sin: s, tx: txSum / n, ty: ty, tz: tzSum / n };
    }

    function evalTransform(tf, subset) {
      var errSum = 0;
      var maxErr = 0;
      for (var q = 0; q < subset.length; q++) {
        var ip = subset[q];
        var rxp = ip.x0 * tf.cos + ip.z0 * tf.sin + tf.tx;
        var rzp = -ip.x0 * tf.sin + ip.z0 * tf.cos + tf.tz;
        var err = Math.hypot(rxp - ip.x1, rzp - ip.z1);
        errSum += err;
        if (err > maxErr) maxErr = err;
      }
      return { meanErr: errSum / subset.length, maxErr: maxErr };
    }

    var inlierThresh = 0.25;
    var bestInliers = null;
    var bestErrSum = Infinity;
    var tested = 0;
    var maxTests = 80;

    for (var a = 0; a < pairs.length && tested < maxTests; a++) {
      for (var b = a + 1; b < pairs.length && tested < maxTests; b++) {
        var baseDist = Math.hypot(pairs[a].x0 - pairs[b].x0, pairs[a].z0 - pairs[b].z0);
        if (baseDist < 3.0) continue;
        tested++;
        var cand = solveRigid([pairs[a], pairs[b]]);
        if (!cand) continue;
        if (Math.abs(cand.dYaw) > frameSpan * 0.35) continue;

        var inls = [];
        var eSum = 0;
        for (var p = 0; p < pairs.length; p++) {
          var pr = pairs[p];
          var px = pr.x0 * cand.cos + pr.z0 * cand.sin + cand.tx;
          var pz = -pr.x0 * cand.sin + pr.z0 * cand.cos + cand.tz;
          var pe = Math.hypot(px - pr.x1, pz - pr.z1);
          if (pe <= inlierThresh) {
            inls.push(pr);
            eSum += pe;
          }
        }
        if (inls.length >= 2) {
          if (!bestInliers || inls.length > bestInliers.length || (inls.length === bestInliers.length && eSum < bestErrSum)) {
            bestInliers = inls;
            bestErrSum = eSum;
          }
        }
      }
    }

    if (!bestInliers || bestInliers.length < 2) return null;
    if (bestInliers.length === 2) {
      var d2 = Math.hypot(bestInliers[0].x0 - bestInliers[1].x0, bestInliers[0].z0 - bestInliers[1].z0);
      if (d2 < 4.5) return null;
    }

    var refined = solveRigid(bestInliers);
    if (!refined) return null;
    if (Math.abs(refined.dYaw) > frameSpan * 0.35) return null;

    var stats = evalTransform(refined, bestInliers);
    if (stats.meanErr > 0.18 || stats.maxErr > 0.30) return null;

    var rotDeltas = [];
    for (var r = 0; r < bestInliers.length; r++) {
      if (bestInliers[r].dRotY !== null) rotDeltas.push(bestInliers[r].dRotY);
    }
    if (rotDeltas.length >= 2) {
      var medRotY = medianNumberLocal(rotDeltas);
      var yawGap = Math.abs(wrapAnglePiLocal(refined.dYaw - medRotY));
      if (yawGap > 0.08) {
        var constrained = solveTranslationWithYaw(bestInliers, medRotY);
        var cStats = evalTransform(constrained, bestInliers);
        if (cStats.meanErr <= 0.20 && cStats.maxErr <= 0.32 && Math.abs(constrained.dYaw) <= frameSpan * 0.35) {
          refined = constrained;
        } else if (bestInliers.length === 2 || yawGap > 0.14) {
          return null;
        }
      }
    }

    refined.anchorCount = bestInliers.length;
    refined.inliers = bestInliers;
    refined.heightPlane = fitHeightPlaneLocal(bestInliers);
    return refined;
  }

  function solve3x3Local(A, b) {
    var M = [
      [A[0][0], A[0][1], A[0][2], b[0]],
      [A[1][0], A[1][1], A[1][2], b[1]],
      [A[2][0], A[2][1], A[2][2], b[2]]
    ];
    for (var col = 0; col < 3; col++) {
      var piv = col;
      for (var r = col + 1; r < 3; r++) {
        if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
      }
      if (Math.abs(M[piv][col]) < 1e-8) return null;
      if (piv !== col) {
        var tmp = M[col]; M[col] = M[piv]; M[piv] = tmp;
      }
      var div = M[col][col];
      for (var c = col; c < 4; c++) M[col][c] /= div;
      for (var r2 = 0; r2 < 3; r2++) {
        if (r2 === col) continue;
        var f = M[r2][col];
        for (var c2 = col; c2 < 4; c2++) M[r2][c2] -= f * M[col][c2];
      }
    }
    return [M[0][3], M[1][3], M[2][3]];
  }

  function fitHeightPlaneLocal(inliers) {
    if (!Array.isArray(inliers) || inliers.length < 4) return null;

    function fitSubset(sub) {
      var n = sub.length;
      if (n < 4) return null;
      var mx = 0, mz = 0;
      for (var i = 0; i < n; i++) { mx += sub[i].x0; mz += sub[i].z0; }
      mx /= n; mz /= n;

      var sxx = 0, sxz = 0, szz = 0, sxy = 0, szy = 0, sy = 0;
      for (var j = 0; j < n; j++) {
        var ux = sub[j].x0 - mx;
        var uz = sub[j].z0 - mz;
        var dy = sub[j].y1 - sub[j].y0;
        sxx += ux * ux;
        sxz += ux * uz;
        szz += uz * uz;
        sxy += ux * dy;
        szy += uz * dy;
        sy += dy;
      }
      if (sxx < 4.0 || szz < 4.0) return null;
      var sol = solve3x3Local(
        [[sxx, sxz, 0], [sxz, szz, 0], [0, 0, n]],
        [sxy, szy, sy]
      );
      if (!sol) return null;
      var a = sol[0], b = sol[1], c = sol[2];
      if (!Number.isFinite(a) || !Number.isFinite(b) || !Number.isFinite(c)) return null;
      if (Math.abs(a) > 0.08 || Math.abs(b) > 0.08 || Math.abs(c) > 0.6) return null;
      return { a: a, b: b, c: c, mx: mx, mz: mz };
    }

    var plane = fitSubset(inliers);
    if (!plane) return null;

    var clean = [];
    for (var i = 0; i < inliers.length; i++) {
      var ip = inliers[i];
      var pred = plane.a * (ip.x0 - plane.mx) + plane.b * (ip.z0 - plane.mz) + plane.c;
      if (Math.abs((ip.y1 - ip.y0) - pred) <= 0.14) clean.push(ip);
    }
    if (clean.length < 4) return null;
    var refined = fitSubset(clean);
    if (!refined) return null;

    var errSum = 0;
    for (var k = 0; k < clean.length; k++) {
      var cp = clean[k];
      var pr = refined.a * (cp.x0 - refined.mx) + refined.b * (cp.z0 - refined.mz) + refined.c;
      errSum += Math.abs((cp.y1 - cp.y0) - pr);
    }
    if ((errSum / clean.length) > 0.08) return null;
    return refined;
  }

  function estimateLocalHeightDeltaLocal(pos, tf, frameSpan) {
    if (!tf) return 0;
    if (tf.heightPlane) {
      var hp = tf.heightPlane;
      var dyPlane = hp.a * (pos.x - hp.mx) + hp.b * (pos.z - hp.mz) + hp.c;
      var maxPlaneDy = Math.max(0.45, Math.max(1, frameSpan || 1) * 0.12);
      return Math.max(-maxPlaneDy, Math.min(maxPlaneDy, dyPlane));
    }
    if (!Array.isArray(tf.inliers) || !tf.inliers.length) return 0;
    var nearbyDys = [];
    for (var i = 0; i < tf.inliers.length; i++) {
      var ip = tf.inliers[i];
      var dist = Math.hypot(ip.x0 - pos.x, ip.z0 - pos.z);
      if (dist <= 20) nearbyDys.push(ip.y1 - ip.y0);
    }
    if (!nearbyDys.length) return 0;
    var medDy = medianNumberLocal(nearbyDys);
    var cap = Math.max(1, frameSpan || 1) * 0.04;
    return Math.max(-cap, Math.min(cap, medDy));
  }

  function applyEgoStepPosLocal(pos, tf, frameSpan) {
    var dy = (tf && Array.isArray(tf.inliers)) ? estimateLocalHeightDeltaLocal(pos, tf, frameSpan) : (tf ? (tf.ty || 0) : 0);
    return {
      x: pos.x * tf.cos + pos.z * tf.sin + tf.tx,
      y: pos.y + dy,
      z: -pos.x * tf.sin + pos.z * tf.cos + tf.tz
    };
  }

  function wrapAnglePiLocal(a) {
    var r = a;
    while (r > Math.PI) r -= 2 * Math.PI;
    while (r < -Math.PI) r += 2 * Math.PI;
    return r;
  }

  function computeAutoCreatedFramesLocal(instancesTree, targetId, curFrame, opts) {
    var count = Math.max(1, Math.floor(Number(opts.count) || 1));
    var dir = opts.direction === -1 ? -1 : 1;
    var totalFrames = Math.max(1, Math.floor(Number(opts.totalFrames) || 20));
    var keepSquare = opts.keepSquare !== false;
    var overwriteExisting = Boolean(opts.overwriteExisting);

    var entry = instancesTree && instancesTree[targetId];
    var cubesMap = entry && entry.cubes;
    var curCube = cubesMap && cubesMap[curFrame];
    if (!curCube || curCube.isEmpty || !curCube.position || !curCube.dimension) return [];

    var existingFrames = Object.keys(cubesMap)
      .map(Number)
      .filter(function (f) { return Number.isFinite(f) && f !== curFrame && cubesMap[f] && !cubesMap[f].isEmpty && cubesMap[f].position; })
      .sort(function (a, b) { return Math.abs(a - curFrame) - Math.abs(b - curFrame); });

    var trailingRefs = existingFrames.filter(function (f) { return (curFrame - f) * dir > 0 && Math.abs(curFrame - f) <= 6; });
    var refCandidates = trailingRefs.length ? trailingRefs : existingFrames.slice(0, 3);

    var curPos = { x: Number(curCube.position.x) || 0, y: Number(curCube.position.y) || 0, z: Number(curCube.position.z) || 0 };
    var curRot = curCube.rotation || { x: 0, y: 0, z: 0 };
    var baseRx = Number(curRot.x) || 0;
    var baseRy = Number(curRot.y) || 0;
    var baseRz = Number(curRot.z) || 0;
    var baseDim = { x: Number(curCube.dimension.x) || 0, y: Number(curCube.dimension.y) || 0, z: Number(curCube.dimension.z) || 0 };

    var isTargetParked = isCubeParkedLabelLocal(curCube);
    var velWorld = { x: 0, y: 0, z: 0 };
    var fallbackStep = { x: 0, y: 0, z: 0 };
    var fallbackDyaw = 0;
    var objDyawWorld = 0;

    if (refCandidates.length > 0) {
      var fbVx = [], fbVz = [], fbDyaw = [];
      var egoVx = [], egoVz = [], egoDyaw = [];

      for (var ri = 0; ri < refCandidates.length; ri++) {
        var rf = refCandidates[ri];
        var refCube = cubesMap[rf];
        var df = curFrame - rf;
        if (!df) continue;
        var refPos = { x: Number(refCube.position.x) || 0, y: Number(refCube.position.y) || 0, z: Number(refCube.position.z) || 0 };
        var refRy = Number((refCube.rotation && refCube.rotation.y) || 0);

        fbVx.push(((curPos.x - refPos.x) / df) * dir);
        fbVz.push(((curPos.z - refPos.z) / df) * dir);
        fbDyaw.push((wrapAnglePiLocal(baseRy - refRy) / df) * dir);

        var egoRefToCur = estimateEgoStep2DLocal(instancesTree, rf, curFrame, targetId);
        if (egoRefToCur) {
          var refInCur = applyEgoStepPosLocal(refPos, egoRefToCur);
          egoVx.push(((curPos.x - refInCur.x) / df) * dir);
          egoVz.push(((curPos.z - refInCur.z) / df) * dir);
          egoDyaw.push((wrapAnglePiLocal(baseRy - (refRy + egoRefToCur.dYaw)) / df) * dir);
        }
      }

      if (fbVx.length) {
        fallbackStep = { x: medianNumberLocal(fbVx), y: 0, z: medianNumberLocal(fbVz) };
        fallbackDyaw = Math.max(-0.15, Math.min(0.15, medianNumberLocal(fbDyaw)));
      }

      if (egoVx.length) {
        velWorld = { x: medianNumberLocal(egoVx), y: 0, z: medianNumberLocal(egoVz) };
        objDyawWorld = Math.max(-0.15, Math.min(0.15, medianNumberLocal(egoDyaw)));
        if (isTargetParked || Math.hypot(velWorld.x, velWorld.z) < 0.15) {
          velWorld = { x: 0, y: 0, z: 0 };
          objDyawWorld = 0;
        }
      }
    }

    var results = [];
    var lastCumulativeEgo = { dYaw: 0, cos: 1, sin: 0, tx: 0, ty: 0, tz: 0, anchorCount: 99 };
    var lastEgoFrame = curFrame;
    var lastPos = { x: curPos.x, y: curPos.y, z: curPos.z };
    var lastRy = baseRy;

    for (var step = 1; step <= count; step++) {
      var nextF = curFrame + step * dir;
      if (nextF < 0 || nextF >= totalFrames) break;

      var egoFromCur = estimateEgoStep2DLocal(instancesTree, curFrame, nextF, targetId);
      if (!egoFromCur && lastCumulativeEgo) {
        var bridge = estimateEgoStep2DLocal(instancesTree, lastEgoFrame, nextF, targetId);
        if (bridge) {
          egoFromCur = composeEgoTransformsLocal(lastCumulativeEgo, bridge);
        }
      }

      var pos;
      var ry;
      if (egoFromCur) {
        var posInCur = {
          x: curPos.x + step * velWorld.x,
          y: curPos.y,
          z: curPos.z + step * velWorld.z
        };
        pos = applyEgoStepPosLocal(posInCur, egoFromCur, step);
        ry = baseRy + egoFromCur.dYaw + (keepSquare ? 0 : step * objDyawWorld);
        lastCumulativeEgo = egoFromCur;
        lastEgoFrame = nextF;
      } else {
        pos = { x: lastPos.x + fallbackStep.x, y: lastPos.y, z: lastPos.z + fallbackStep.z };
        ry = lastRy + (keepSquare ? 0 : fallbackDyaw);
      }

      lastPos = pos;
      lastRy = ry;

      var hasExisting = Boolean(cubesMap[nextF] && !cubesMap[nextF].isEmpty);
      if (hasExisting && !overwriteExisting) continue;

      results.push({
        frameNum: nextF,
        position: { x: pos.x, y: pos.y, z: pos.z },
        rotation: { x: baseRx, y: ry, z: baseRz },
        dimension: { x: baseDim.x, y: baseDim.y, z: baseDim.z },
        usedEgoPose: Boolean(egoFromCur)
      });
    }
    return results;
  }

  var autoFramesModalSyncTimer = null;

  function closeAutoFramesPopup() {
    if (autoFramesModalSyncTimer) {
      clearInterval(autoFramesModalSyncTimer);
      autoFramesModalSyncTimer = null;
    }
    var old = document.getElementById("__fc_autofill_frames_modal__");
    if (old && old.parentNode) old.parentNode.removeChild(old);
  }

  function executeAutoCreateFrames(prefs) {
    var li = window.lidarInstances;
    var zh = isZhUi();
    if (!li || !li.instancesTree || typeof li.putCube !== "function") {
      showToast(zh ? "未找到 lidarInstances.putCube！" : "Không tìm thấy lidarInstances.putCube!", true);
      return;
    }
    var store = findReduxStore();
    var lidarState = store && store.getState ? store.getState().lidar : null;
    var selId = lidarState && lidarState.selectedCube;
    if (!selId) {
      showToast(zh ? "请先选择一个目标！" : "Hãy chọn 1 xe trước!", true);
      return;
    }
    var curFrame = typeof li._currentFrame === "number" ? li._currentFrame : 0;
    var totalFrames = typeof li._frameLength === "number" && li._frameLength > 0 ? li._frameLength : 20;
    var cubesMap = li.instancesTree[selId] && li.instancesTree[selId].cubes;
    var curCube = cubesMap && cubesMap[curFrame];
    if (!curCube || curCube.isEmpty) {
      showToast(zh ? "当前帧中选中的目标没有框！" : "Xe đang chọn chưa có khung ở frame hiện tại!", true);
      return;
    }

    var targetList = Array.isArray(prefs.targetFrames) && prefs.targetFrames.length
      ? prefs.targetFrames.slice().filter(function (f) { return Number.isFinite(f) && f >= 0 && f < totalFrames && f !== curFrame; })
      : null;

    var preds = [];
    if (targetList && targetList.length) {
      var targetSet = {};
      var maxFwd = 0, maxBwd = 0;
      for (var ti = 0; ti < targetList.length; ti++) {
        var tf = targetList[ti];
        targetSet[tf] = true;
        if (tf > curFrame && (tf - curFrame) > maxFwd) maxFwd = tf - curFrame;
        if (tf < curFrame && (curFrame - tf) > maxBwd) maxBwd = curFrame - tf;
      }
      if (maxFwd > 0) {
        var fwdPreds = computeAutoCreatedFramesLocal(li.instancesTree, selId, curFrame, {
          count: maxFwd,
          direction: 1,
          totalFrames: totalFrames,
          keepSquare: prefs.keepSquare,
          overwriteExisting: true
        });
        for (var fi = 0; fi < fwdPreds.length; fi++) {
          if (targetSet[fwdPreds[fi].frameNum]) preds.push(fwdPreds[fi]);
        }
      }
      if (maxBwd > 0) {
        var bwdPreds = computeAutoCreatedFramesLocal(li.instancesTree, selId, curFrame, {
          count: maxBwd,
          direction: -1,
          totalFrames: totalFrames,
          keepSquare: prefs.keepSquare,
          overwriteExisting: true
        });
        for (var bi = 0; bi < bwdPreds.length; bi++) {
          if (targetSet[bwdPreds[bi].frameNum]) preds.push(bwdPreds[bi]);
        }
      }
      preds.sort(function (a, b) { return a.frameNum - b.frameNum; });
    } else {
      preds = computeAutoCreatedFramesLocal(li.instancesTree, selId, curFrame, {
        count: prefs.count,
        direction: prefs.direction,
        totalFrames: totalFrames,
        keepSquare: prefs.keepSquare,
        overwriteExisting: prefs.overwriteExisting
      });
    }

    if (!preds.length) {
      showToast(zh ? "没有可生成的空帧（可勾选“覆盖已有帧”）" : "Không có frame trống nào để tạo (bật 'Ghi đè frame đã có' nếu cần)!", true);
      return;
    }

    var batchUndo = [];
    var undoEntries = [];
    var egoUsedCount = 0;
    for (var i = 0; i < preds.length; i++) {
      var pr = preds[i];
      if (pr.usedEgoPose) egoUsedCount++;
      var prevExisting = cubesMap[pr.frameNum] ? cloneCubeSnapshot(cubesMap[pr.frameNum]) : null;
      batchUndo.push({ id: selId, frameNum: pr.frameNum, prev: prevExisting });
      undoEntries.push({ id: selId, frameNum: pr.frameNum, prevCube: prevExisting, afterPos: pr.position, afterRot: pr.rotation });

      var q = (pr.rotation.x === 0 && pr.rotation.z === 0)
        ? { x: 0, y: 0, z: Math.sin(pr.rotation.y / 2), w: Math.cos(pr.rotation.y / 2) }
        : eulerXYZToQuaternion(pr.rotation.x, pr.rotation.y, pr.rotation.z);

      var newCube = {
        id: curCube.id,
        number: curCube.number,
        category: curCube.category,
        frameNum: pr.frameNum,
        position: pr.position,
        rotation: pr.rotation,
        quaternion: q,
        dimension: pr.dimension,
        labels: curCube.labels,
        isEmpty: false,
        interpolated: false,
        annotatedBy: "human",
        use_adjust_img_position: 0
      };
      li.putCube(newCube);
    }

    if (typeof li.emitViewRefresh === "function") {
      try { li.emitViewRefresh(); } catch (e) {}
    }

    // Keep batch undo strictly inside Shift+Tab's "Hoàn tác" button so pressing plain Z
    // only undoes a single-frame edit (never accidentally wipes all auto-created frames!)
    lastAutoCreatedBatch = batchUndo;

    if (prefs.autoGroundSnap !== false) {
      var queuedAt = Date.now();
      for (var qi = 0; qi < preds.length; qi++) {
        var qpr = preds[qi];
        if (!pendingGroundSnapMap[qpr.frameNum]) pendingGroundSnapMap[qpr.frameNum] = [];
        pendingGroundSnapMap[qpr.frameNum] = pendingGroundSnapMap[qpr.frameNum].filter(function (x) {
          return String(x.id) !== String(selId);
        });
        pendingGroundSnapMap[qpr.frameNum].push({
          id: selId,
          expectedPos: { x: qpr.position.x, y: qpr.position.y, z: qpr.position.z },
          createdAt: queuedAt
        });
      }
      startGroundSnapWatcher();
    }

    var fStart = preds[0].frameNum + 1;
    var fEnd = preds[preds.length - 1].frameNum + 1;
    var egoTag = egoUsedCount > 0 ? (zh ? " · Ego校准" : " · Bù góc Ego") : "";
    var sqTag = prefs.keepSquare ? (zh ? " · 锁方框" : " · Giữ vuông") : "";
    var gndTag = prefs.autoGroundSnap !== false ? (zh ? " · 切帧贴地" : " · Tự bám đất") : "";
    showToast(
      zh
        ? ("已自动生成 " + preds.length + " 帧 (第 " + fStart + " → " + fEnd + " 帧)" + egoTag + sqTag + gndTag)
        : ("Đã tự tạo " + preds.length + " frame (Frame " + fStart + " → " + fEnd + ")" + egoTag + sqTag + gndTag)
    );
  }

  function undoLastAutoCreatedBatch() {
    var li = window.lidarInstances;
    var zh = isZhUi();
    if (!li || !lastAutoCreatedBatch || !lastAutoCreatedBatch.length) return;
    var restored = 0;
    for (var i = 0; i < lastAutoCreatedBatch.length; i++) {
      var item = lastAutoCreatedBatch[i];
      if (pendingGroundSnapMap[item.frameNum]) {
        pendingGroundSnapMap[item.frameNum] = pendingGroundSnapMap[item.frameNum].filter(function (x) {
          return String(x.id) !== String(item.id);
        });
        if (!pendingGroundSnapMap[item.frameNum].length) delete pendingGroundSnapMap[item.frameNum];
      }
      try {
        if (item.prev) {
          li.putCube(item.prev);
        } else if (typeof li.deleteCube === "function") {
          li.deleteCube(item.id, item.frameNum);
        }
        restored++;
      } catch (e) {}
    }
    stopGroundSnapWatcherIfEmpty();
    if (typeof li.emitViewRefresh === "function") {
      try { li.emitViewRefresh(); } catch (e) {}
    }
    lastAutoCreatedBatch = null;
    showToast(zh ? ("已撤销刚生成的 " + restored + " 帧") : ("Đã hoàn tác " + restored + " frame vừa tạo"));
  }

  function toggleAutoFramesPopup() {
    if (document.getElementById("__fc_autofill_frames_modal__")) {
      closeAutoFramesPopup();
      return;
    }
    var li = window.lidarInstances;
    var zh = isZhUi();
    if (!li || !li.instancesTree) return;
    var store = findReduxStore();
    var lidarState = store && store.getState ? store.getState().lidar : null;
    var selId = lidarState && lidarState.selectedCube;
    if (!selId) {
      showToast(zh ? "请先选择一个目标后再按 Shift + Tab！" : "Hãy chọn 1 xe trước khi bấm Shift + Tab!", true);
      return;
    }
    var curFrame = typeof li._currentFrame === "number" ? li._currentFrame : 0;
    var totalFrames = typeof li._frameLength === "number" && li._frameLength > 0 ? li._frameLength : 20;
    var cubesMap = li.instancesTree[selId] && li.instancesTree[selId].cubes;
    var curCube = cubesMap && cubesMap[curFrame];
    if (!curCube || curCube.isEmpty) {
      showToast(zh ? "当前帧中选中的目标没有框！" : "Xe đang chọn chưa có khung ở frame hiện tại!", true);
      return;
    }

    var prefs = loadAutoFramesPrefs();

    var modal = document.createElement("div");
    modal.id = "__fc_autofill_frames_modal__";
    modal.tabIndex = -1;
    modal.style.cssText = [
      "position:fixed",
      "top:50%",
      "left:50%",
      "transform:translate(-50%, -50%)",
      "z-index:2147483647",
      "width:440px",
      "max-width:calc(100vw - 28px)",
      "padding:14px 16px",
      "border-radius:14px",
      "background:rgba(15,23,42,0.96)",
      "backdrop-filter:blur(14px)",
      "-webkit-backdrop-filter:blur(14px)",
      "border:1px solid rgba(56,189,248,0.42)",
      "box-shadow:0 18px 42px rgba(0,0,0,0.58)",
      "color:#f8fafc",
      "outline:none",
      "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif",
      "font-size:12.5px"
    ].join(";");

    var displayId = curCube.number != null ? curCube.number : selId;
    var titleTxt = zh ? ("自动生成后续帧 · ID #" + displayId) : ("Tự tạo khung hàng loạt · ID #" + displayId);
    var subTxt = zh
      ? ("当前第 " + (curFrame + 1) + " / " + totalFrames + " 帧 · 点击下方帧号选择（Shift+点击选区间）")
      : ("Đang ở Frame " + (curFrame + 1) + " / " + totalFrames + " · Click ô frame để chọn (Shift+Click chọn dải)");

    var existingSet = {};
    for (var ef = 0; ef < totalFrames; ef++) {
      if (cubesMap[ef] && !cubesMap[ef].isEmpty) existingSet[ef] = true;
    }

    var timelineCellsHtml = "";
    for (var tfIdx = 0; tfIdx < totalFrames; tfIdx++) {
      timelineCellsHtml += '<button type="button" class="__fc_af_cell__" data-frame="' + tfIdx + '" style="height:28px;border-radius:6px;font-size:11px;font-weight:700;cursor:pointer;transition:all 120ms ease;padding:0;display:grid;place-items:center;">' + (tfIdx + 1) + "</button>";
    }

    modal.innerHTML = [
      '<div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:10px;">',
      '  <div>',
      '    <div id="__fc_af_title__" style="font-size:13.5px;font-weight:700;color:#38bdf8;">' + titleTxt + '</div>',
      '    <div id="__fc_af_sub__" style="font-size:11px;color:#94a3b8;margin-top:2px;">' + subTxt + '</div>',
      '  </div>',
      '  <button type="button" id="__fc_af_close__" style="border:none;background:transparent;color:#94a3b8;font-size:16px;cursor:pointer;padding:2px 6px;">✕</button>',
      '</div>',
      '<div style="margin-bottom:10px;padding:8px;border-radius:10px;background:rgba(2,6,23,0.58);border:1px solid rgba(148,163,184,0.16);">',
      '  <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;font-size:10.5px;color:#94a3b8;">',
      '    <span>' + (zh ? "车辆帧时间轴 (实时)" : "Timeline của xe (Realtime)") + '</span>',
      '    <div style="display:flex;gap:10px;align-items:center;">',
      '      <span style="display:inline-flex;align-items:center;gap:4px;"><span style="width:8px;height:8px;border-radius:2px;background:#10b981;display:inline-block;"></span>' + (zh ? "已有" : "Đã có") + '</span>',
      '      <span style="display:inline-flex;align-items:center;gap:4px;"><span style="width:8px;height:8px;border-radius:2px;background:#0ea5e9;display:inline-block;"></span>' + (zh ? "已选" : "Đã chọn") + '</span>',
      '      <span style="display:inline-flex;align-items:center;gap:4px;"><span style="width:8px;height:8px;border-radius:2px;background:#1e293b;border:1px solid #475569;display:inline-block;"></span>' + (zh ? "空帧" : "Trống") + '</span>',
      '    </div>',
      '  </div>',
      '  <div id="__fc_af_timeline__" style="display:grid;grid-template-columns:repeat(10,minmax(0,1fr));gap:4px;">' + timelineCellsHtml + '</div>',
      '</div>',
      '<div style="display:flex;flex-direction:column;gap:6px;margin-bottom:12px;padding:8px 10px;border-radius:9px;background:rgba(2,6,23,0.45);border:1px solid rgba(148,163,184,0.14);">',
      '  <label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-size:12px;color:#e2e8f0;">',
      '    <input type="checkbox" id="__fc_af_square__" ' + (prefs.keepSquare ? "checked" : "") + ' style="accent-color:#38bdf8;width:15px;height:15px;" />',
      '    <span>' + (zh ? "保持与当前帧一致的方正角度与尺寸（防偏移弯曲）" : "Giữ khung vuông thẳng & kích thước theo frame gốc (chống cong)") + '</span>',
      '  </label>',
      '  <label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-size:12px;color:#a7f3d0;">',
      '    <input type="checkbox" id="__fc_af_ground__" ' + (prefs.autoGroundSnap !== false ? "checked" : "") + ' style="accent-color:#10b981;width:15px;height:15px;" />',
      '    <span>' + (zh ? "切换到新生成帧时自动贴齐 LiDAR 地面（防悬空）" : "Tự hạ đáy bám sát mặt đất LiDAR khi lướt qua frame vừa tạo") + '</span>',
      '  </label>',
      '  <label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-size:12px;color:#cbd5e1;">',
      '    <input type="checkbox" id="__fc_af_overwrite__" ' + (prefs.overwriteExisting ? "checked" : "") + ' style="accent-color:#f59e0b;width:15px;height:15px;" />',
      '    <span>' + (zh ? "覆盖已有标注框的帧" : "Ghi đè cả những frame đã có khung") + '</span>',
      '  </label>',
      '</div>',
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">',
      '  <button type="button" id="__fc_af_undo__" style="' + (lastAutoCreatedBatch && lastAutoCreatedBatch.length ? "" : "visibility:hidden;") + 'padding:7px 11px;border-radius:8px;border:1px solid rgba(251,191,36,0.45);background:rgba(245,158,11,0.15);color:#fde68a;font-size:11.5px;font-weight:700;cursor:pointer;">' + (zh ? "↩ 撤销上次" : "↩ Hoàn tác (" + (lastAutoCreatedBatch ? lastAutoCreatedBatch.length : 0) + ")") + '</button>',
      '  <div style="display:flex;gap:8px;">',
      '    <button type="button" id="__fc_af_cancel__" style="padding:7px 12px;border-radius:8px;border:1px solid rgba(148,163,184,0.28);background:rgba(30,41,59,0.7);color:#cbd5e1;font-size:12px;font-weight:600;cursor:pointer;">' + (zh ? "取消 (Esc)" : "Đóng (Esc)") + '</button>',
      '    <button type="button" id="__fc_af_run__" style="padding:7px 14px;border-radius:8px;border:none;background:linear-gradient(135deg,#0284c7,#0ea5e9);color:#fff;font-size:12px;font-weight:700;cursor:pointer;">' + (zh ? "生成 0 帧 (Enter)" : "Tạo 0 khung (Enter)") + '</button>',
      '  </div>',
      '</div>'
    ].join("");

    document.body.appendChild(modal);

    var titleEl = modal.querySelector("#__fc_af_title__");
    var subEl = modal.querySelector("#__fc_af_sub__");
    var squareCb = modal.querySelector("#__fc_af_square__");
    var groundCb = modal.querySelector("#__fc_af_ground__");
    var overwriteCb = modal.querySelector("#__fc_af_overwrite__");
    var runBtn = modal.querySelector("#__fc_af_run__");
    var undoBtn = modal.querySelector("#__fc_af_undo__");
    var cells = modal.querySelectorAll(".__fc_af_cell__");
    // Do NOT pre-select any frames — user clicks cells directly on the realtime timeline
    var selectedFrames = {};
    var lastClickedCell = null;

    function getSelectedFramesArray() {
      return Object.keys(selectedFrames)
        .map(Number)
        .filter(function (f) { return selectedFrames[f] && Number.isFinite(f) && f !== curFrame; })
        .sort(function (a, b) { return a - b; });
    }

    function renderTimelineCells() {
      var selArr = getSelectedFramesArray();
      for (var i = 0; i < cells.length; i++) {
        var cell = cells[i];
        var f = Number(cell.getAttribute("data-frame"));
        var isCur = f === curFrame;
        var isSel = Boolean(selectedFrames[f]);
        var hasBox = Boolean(existingSet[f]);

        if (isCur) {
          cell.style.background = hasBox ? "#10b981" : "#334155";
          cell.style.color = hasBox ? "#052e16" : "#f8fafc";
          cell.style.border = "2px solid #f8fafc";
          cell.style.boxShadow = "0 0 0 2px rgba(56,189,248,0.45)";
        } else if (isSel) {
          cell.style.background = hasBox ? "linear-gradient(135deg,#0ea5e9,#f59e0b)" : "#0ea5e9";
          cell.style.color = "#ffffff";
          cell.style.border = "1px solid #7dd3fc";
          cell.style.boxShadow = "0 0 10px rgba(14,165,233,0.45)";
        } else if (hasBox) {
          cell.style.background = "rgba(16,185,129,0.28)";
          cell.style.color = "#6ee7b7";
          cell.style.border = "1px solid rgba(16,185,129,0.55)";
          cell.style.boxShadow = "none";
        } else {
          cell.style.background = "rgba(30,41,59,0.65)";
          cell.style.color = "#64748b";
          cell.style.border = "1px solid rgba(71,85,105,0.45)";
          cell.style.boxShadow = "none";
        }
      }
      runBtn.textContent = zh
        ? ("生成 " + selArr.length + " 帧 (Enter)")
        : ("Tạo " + selArr.length + " khung (Enter)");
      runBtn.style.opacity = selArr.length > 0 ? "1" : "0.55";
    }

    function syncRealtimeTimeline() {
      if (!modal || !modal.isConnected) {
        closeAutoFramesPopup();
        return;
      }
      var liveLi = window.lidarInstances;
      if (!liveLi || !liveLi.instancesTree) return;
      var liveStore = findReduxStore();
      var liveState = liveStore && liveStore.getState ? liveStore.getState().lidar : null;
      var liveSelId = (liveState && liveState.selectedCube) || selId;
      var liveCurFrame = typeof liveLi._currentFrame === "number" ? liveLi._currentFrame : curFrame;
      var liveMap = liveLi.instancesTree[liveSelId] && liveLi.instancesTree[liveSelId].cubes;

      if (liveSelId !== selId) {
        selId = liveSelId;
        selectedFrames = {};
        lastClickedCell = null;
      }
      curFrame = liveCurFrame;
      if (selectedFrames[curFrame]) delete selectedFrames[curFrame];

      var nextExisting = {};
      if (liveMap) {
        for (var ef2 = 0; ef2 < totalFrames; ef2++) {
          if (liveMap[ef2] && !liveMap[ef2].isEmpty) nextExisting[ef2] = true;
        }
      }
      existingSet = nextExisting;

      var liveCube = liveMap && (liveMap[curFrame] || Object.keys(liveMap).map(function (k) { return liveMap[k]; }).find(function (c) { return c && !c.isEmpty; }));
      var liveDisplayId = liveCube && liveCube.number != null ? liveCube.number : selId;
      if (titleEl) {
        titleEl.textContent = zh ? ("自动生成后续帧 · ID #" + liveDisplayId) : ("Tự tạo khung hàng loạt · ID #" + liveDisplayId);
      }
      if (subEl) {
        subEl.textContent = zh
          ? ("当前第 " + (curFrame + 1) + " / " + totalFrames + " 帧 · 点击下方帧号选择（Shift+点击选区间）")
          : ("Đang ở Frame " + (curFrame + 1) + " / " + totalFrames + " · Click ô frame để chọn (Shift+Click chọn dải)");
      }
      if (undoBtn) {
        undoBtn.style.visibility = (lastAutoCreatedBatch && lastAutoCreatedBatch.length) ? "visible" : "hidden";
        undoBtn.textContent = zh
          ? "↩ 撤销上次"
          : ("↩ Hoàn tác (" + (lastAutoCreatedBatch ? lastAutoCreatedBatch.length : 0) + ")");
      }
      renderTimelineCells();
    }

    renderTimelineCells();
    autoFramesModalSyncTimer = setInterval(syncRealtimeTimeline, 200);

    for (var ci = 0; ci < cells.length; ci++) {
      cells[ci].onclick = function (ev) {
        var f = Number(this.getAttribute("data-frame"));
        if (f === curFrame) return;
        if (existingSet[f] && !overwriteCb.checked) {
          overwriteCb.checked = true;
        }
        if (ev.shiftKey && lastClickedCell != null) {
          var lo = Math.min(lastClickedCell, f);
          var hi = Math.max(lastClickedCell, f);
          for (var rf = lo; rf <= hi; rf++) {
            if (rf === curFrame) continue;
            if (existingSet[rf] && !overwriteCb.checked) continue;
            selectedFrames[rf] = true;
          }
        } else {
          if (selectedFrames[f]) delete selectedFrames[f];
          else selectedFrames[f] = true;
        }
        lastClickedCell = f;
        renderTimelineCells();
      };
    }

    function submitPopup() {
      var selArr = getSelectedFramesArray();
      if (!selArr.length) {
        showToast(zh ? "请先点击时间轴选择要生成的帧！" : "Hãy click chọn ít nhất 1 ô frame trên Timeline!", true);
        return;
      }
      var nextPrefs = {
        count: selArr.length,
        direction: selArr[selArr.length - 1] >= curFrame ? 1 : -1,
        keepSquare: Boolean(squareCb.checked),
        overwriteExisting: Boolean(overwriteCb.checked),
        autoGroundSnap: Boolean(groundCb.checked),
        targetFrames: selArr
      };
      saveAutoFramesPrefs({
        count: nextPrefs.count,
        direction: nextPrefs.direction,
        keepSquare: nextPrefs.keepSquare,
        overwriteExisting: nextPrefs.overwriteExisting,
        autoGroundSnap: nextPrefs.autoGroundSnap
      });
      closeAutoFramesPopup();
      executeAutoCreateFrames(nextPrefs);
    }

    modal.querySelector("#__fc_af_close__").onclick = closeAutoFramesPopup;
    modal.querySelector("#__fc_af_cancel__").onclick = closeAutoFramesPopup;
    modal.querySelector("#__fc_af_run__").onclick = submitPopup;
    modal.querySelector("#__fc_af_undo__").onclick = function () {
      undoLastAutoCreatedBatch();
      syncRealtimeTimeline();
    };

    modal.addEventListener("keydown", function (e) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        closeAutoFramesPopup();
      } else if (e.key === "Enter") {
        e.preventDefault();
        e.stopPropagation();
        submitPopup();
      }
    });

    setTimeout(function () {
      try { modal.focus(); } catch (e) {}
    }, 10);
  }

  // ===== Shift + '-' / '=' : Fine LiDAR point size (0.25px steps) + subtle neon brightness lift =====
  var PC_BRIGHTNESS_KEY = "fc_pc_brightness_v3";
  var pcBrightnessLevel = 1.0; // acts as fine point size (0.50 -> 3.00, step 0.25) + gentle brightness boost
  var pcBrightnessWatcher = null;

  try {
    var savedBr = window.localStorage && window.localStorage.getItem(PC_BRIGHTNESS_KEY);
    if (savedBr != null) {
      var parsedBr = Number(savedBr);
      if (Number.isFinite(parsedBr) && parsedBr >= 0.5 && parsedBr <= 3.0) {
        pcBrightnessLevel = Math.round(parsedBr * 4) / 4;
      }
    }
  } catch (e) {}

  function applyUniformBrightnessToMaterial(mat, level) {
    if (!mat || !mat.uniforms) return false;
    var u = mat.uniforms;
    var changed = false;
    var isReset = Math.abs(level - 1.0) < 0.01;

    // 1. Micro-step native `size` uniform (0.25px increments, e.g. 1.0 -> 1.25 -> 1.50 -> 1.75)
    if (u.size && typeof u.size.value === "number") {
      if (typeof mat.__fcOrigPointSize !== "number") {
        mat.__fcOrigPointSize = u.size.value;
      }
      var nextSize = isReset ? mat.__fcOrigPointSize : level;
      if (Math.abs(u.size.value - nextSize) > 0.005) {
        u.size.value = nextSize;
        changed = true;
      }
    }

    // 2. Subtle neon-green brightness lift (capped at 0.35 so green stays clearly green vs white inside box!)
    if (u.colorStep && Array.isArray(u.colorStep.value) && u.colorStep.value.length) {
      var cs = u.colorStep.value;
      if (!mat.__fcOrigColorSteps || mat.__fcOrigColorSteps.length !== cs.length) {
        mat.__fcOrigColorSteps = cs.map(function (step) {
          if (!step || typeof step !== "object") return null;
          var rgbObj = step.rgb;
          var hsvObj = step.hsv;
          return {
            rgb: (rgbObj && typeof rgbObj.r === "number")
              ? { r: rgbObj.r, g: rgbObj.g, b: rgbObj.b }
              : null,
            hsv: (hsvObj && typeof hsvObj.x === "number")
              ? { x: hsvObj.x, y: hsvObj.y, z: hsvObj.z }
              : null
          };
        });
      }

      var lift = level > 1.0 ? Math.min(0.35, (level - 1.0) * 0.22) : 0;
      var dimScale = level < 1.0 ? Math.max(0.45, level) : 1.0;

      for (var i = 0; i < cs.length; i++) {
        var orig = mat.__fcOrigColorSteps[i];
        var step = cs[i];
        if (!orig || !step) continue;

        if (orig.rgb && step.rgb && typeof step.rgb.r === "number") {
          var nr, ng, nb;
          if (isReset) {
            nr = orig.rgb.r; ng = orig.rgb.g; nb = orig.rgb.b;
          } else if (level > 1.0) {
            nr = orig.rgb.r + (1.0 - orig.rgb.r) * lift;
            ng = orig.rgb.g + (1.0 - orig.rgb.g) * lift;
            nb = orig.rgb.b + (1.0 - orig.rgb.b) * (lift * 0.55);
          } else {
            nr = orig.rgb.r * dimScale;
            ng = orig.rgb.g * dimScale;
            nb = orig.rgb.b * dimScale;
          }
          if (Math.abs(step.rgb.r - nr) > 0.001 || Math.abs(step.rgb.g - ng) > 0.001 || Math.abs(step.rgb.b - nb) > 0.001) {
            step.rgb.r = nr; step.rgb.g = ng; step.rgb.b = nb;
            changed = true;
          }
        }

        if (orig.hsv && step.hsv && typeof step.hsv.x === "number") {
          var nx = orig.hsv.x;
          var ny, nz;
          if (isReset) {
            ny = orig.hsv.y; nz = orig.hsv.z;
          } else if (level > 1.0) {
            ny = Math.max(0.62, orig.hsv.y * (1.0 - lift));
            nz = 1.0;
          } else {
            ny = orig.hsv.y;
            nz = Math.max(0.45, orig.hsv.z * dimScale);
          }
          if (Math.abs(step.hsv.y - ny) > 0.001 || Math.abs(step.hsv.z - nz) > 0.001) {
            step.hsv.x = nx; step.hsv.y = ny; step.hsv.z = nz;
            changed = true;
          }
        }
      }
    }

    mat.__fcAppliedBrightness = level;
    return changed;
  }

  function applyPointCloudBrightnessToScene(level, forceRefresh) {
    var li = window.lidarInstances;
    var pc = li && li.pointCloudData;
    if (!pc) return false;

    var touched = false;
    if (pc.material && applyUniformBrightnessToMaterial(pc.material, level)) {
      touched = true;
    }
    try {
      var root = pc.parent;
      while (root && root.parent) root = root.parent;
      if (root && typeof root.traverse === "function") {
        root.traverse(function (obj) {
          if (obj && obj.isPoints && obj.material && obj.material !== pc.material) {
            if (applyUniformBrightnessToMaterial(obj.material, level)) touched = true;
          }
        });
      }
    } catch (e) {}

    if ((touched || forceRefresh) && typeof li.emitViewRefresh === "function") {
      try { li.emitViewRefresh(); } catch (e) {}
    }
    return touched;
  }

  function ensureBrightnessWatcher() {
    if (Math.abs(pcBrightnessLevel - 1.0) < 0.01) {
      if (pcBrightnessWatcher) {
        clearInterval(pcBrightnessWatcher);
        pcBrightnessWatcher = null;
      }
      return;
    }
    if (pcBrightnessWatcher) return;
    pcBrightnessWatcher = setInterval(function () {
      if (Math.abs(pcBrightnessLevel - 1.0) < 0.01) {
        clearInterval(pcBrightnessWatcher);
        pcBrightnessWatcher = null;
        return;
      }
      if (window.lidarInstances && window.lidarInstances.pointCloudData) {
        var mat = window.lidarInstances.pointCloudData.material;
        if (mat && (Math.abs((mat.__fcAppliedBrightness || 1.0) - pcBrightnessLevel) > 0.005 ||
            (mat.uniforms && mat.uniforms.size && Math.abs(mat.uniforms.size.value - pcBrightnessLevel) > 0.005))) {
          applyPointCloudBrightnessToScene(pcBrightnessLevel, true);
        }
      }
    }, 300);
  }

  function adjustPointCloudBrightness(delta, resetToDefault) {
    if (resetToDefault) {
      pcBrightnessLevel = 1.0;
    } else {
      var next = Math.round((pcBrightnessLevel + delta) * 4) / 4;
      pcBrightnessLevel = Math.max(0.5, Math.min(3.0, next));
    }
    try {
      if (window.localStorage) window.localStorage.setItem(PC_BRIGHTNESS_KEY, String(pcBrightnessLevel));
    } catch (e) {}

    applyPointCloudBrightnessToScene(pcBrightnessLevel, true);
    ensureBrightnessWatcher();

    var sizeStr = pcBrightnessLevel.toFixed(2) + "px";
    var zh = isZhUi();
    showToast(
      zh
        ? ("点云微调: " + sizeStr + " (Shift + - / = · Shift + 0 重置)")
        : ("Điểm ảnh LiDAR: " + sizeStr + " (Shift + - / = · Shift + 0 mặc định)")
    );
  }

  if (Math.abs(pcBrightnessLevel - 1.0) >= 0.01) {
    ensureBrightnessWatcher();
  }

  window.addEventListener("keydown", function (ev) {
    if (!ev || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    if (batchSnapState.active && (ev.code === "Escape" || ev.key === "Escape")) {
      batchSnapState.cancelled = true;
      ev.preventDefault();
      ev.stopPropagation();
      ev.stopImmediatePropagation();
      return;
    }
    var isShiftTab = Boolean(ev.shiftKey) && (ev.code === "Tab" || ev.key === "Tab");
    if (!isShiftTab && isEditableTarget(ev.target)) return;

    var ds = document.documentElement ? document.documentElement.dataset : null;
    var isBrightnessUp = Boolean(ev.shiftKey) && (ev.code === "Equal" || ev.key === "+");
    var isBrightnessDown = Boolean(ev.shiftKey) && (ev.code === "Minus" || ev.key === "_");
    var isBrightnessReset = Boolean(ev.shiftKey) && ev.code === "Digit0";
    if ((isBrightnessUp || isBrightnessDown || isBrightnessReset) && window.lidarInstances) {
      if (!ds || ds.fcLicensed !== "1") {
        showToast("Chưa kích hoạt bản quyền! Mở Side Panel để kích hoạt.", true);
        return;
      }
      ev.preventDefault();
      ev.stopPropagation();
      ev.stopImmediatePropagation();
      if (isBrightnessReset) adjustPointCloudBrightness(0, true);
      else adjustPointCloudBrightness(isBrightnessUp ? 0.25 : -0.25, false);
      return;
    }

    var isPlainZ = !ev.shiftKey && (ev.code === "KeyZ" || String(ev.key || "").toLowerCase() === "z");
    if (isPlainZ && window.lidarInstances && ds && ds.fcLicensed === "1") {
      if (tryUndoLastSnap()) {
        ev.preventDefault();
        ev.stopPropagation();
        ev.stopImmediatePropagation();
      }
      return;
    }
    var isToggleNbMode = Boolean(ev.shiftKey) && (ev.code === "Backquote" || ev.key === "~" || ev.key === "`");
    var snapFrontKey = normalizeHotkey(ds && ds.fcSnapFrontKey, "b");
    var snapBackKey = normalizeHotkey(ds && ds.fcSnapBackKey, "n");
    var isG = ev.code === "KeyG";
    var isM = ev.code === "KeyM" || String(ev.key || "").toLowerCase() === "m";
    var isSnapFront = !isShiftTab && !isToggleNbMode && !isG && !isM && matchesHotkey(ev, snapFrontKey);
    var isSnapBack = !isShiftTab && !isToggleNbMode && !isG && !isM && !isSnapFront && matchesHotkey(ev, snapBackKey);
    if (!isShiftTab && !isToggleNbMode && !isG && !isM && !isSnapFront && !isSnapBack) return;
    if (ev.repeat) {
      ev.preventDefault();
      ev.stopPropagation();
      ev.stopImmediatePropagation();
      return;
    }
    if (!window.lidarInstances) return;

    if (!ds || ds.fcLicensed !== "1") {
      showToast("Chưa kích hoạt bản quyền! Mở Side Panel để kích hoạt.", true);
      return;
    }

    ev.preventDefault();
    ev.stopPropagation();
    ev.stopImmediatePropagation();
    if (isShiftTab) {
      toggleAutoFramesPopup();
    } else if (isToggleNbMode) {
      toggleNbSnapMode();
    } else if (isG) {
      snapSelectedPair(!!ev.shiftKey);
    } else if (isM) {
      fitSelectedCubeLength("vertical", !!ev.shiftKey);
    } else if (isSnapFront) {
      fitSelectedCubeLength("front", false, !!ev.shiftKey);
    } else {
      fitSelectedCubeLength("back", false, !!ev.shiftKey);
    }
  }, true);
})();
