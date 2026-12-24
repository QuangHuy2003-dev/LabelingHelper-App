/**
 * Pure relation compatibility & frame range formatting helpers.
 * Dual-env: attaches globalThis.__FC_CORE_REL__ in browser; module.exports in Node.
 */
(function () {
  "use strict";

  function parseRelationObject(text) {
    if (text == null) return null;
    var cleaned = String(text).replace(/\s*\([23]d\)$/i, "").trim();
    var lastSpaceIdx = cleaned.lastIndexOf(" ");
    if (lastSpaceIdx === -1) {
      return { categoryName: "", id: cleaned };
    }
    var categoryName = cleaned.substring(0, lastSpaceIdx).trim();
    var id = cleaned.substring(lastSpaceIdx + 1).trim();
    return { categoryName: categoryName, id: id };
  }

  function isRelationHead(category) {
    if (!category) return false;
    var c = String(category).toLowerCase();
    return c.indexOf("đầu kéo lớn") !== -1 || c.indexOf("đầu kéo lớn") !== -1 || c.indexOf("dau keo lon") !== -1 || c.indexOf("大车车头") !== -1 || c.indexOf("大车-车头") !== -1 || c.indexOf("large tractor head") !== -1;
  }

  function isRelationTrailer(category) {
    if (!category) return false;
    var c = String(category).toLowerCase();
    return c.indexOf("挂车") !== -1 || c.indexOf("rơ moóc") !== -1 || c.indexOf("rơ moóc") !== -1 || c.indexOf("ro mooc") !== -1 || c.indexOf("rơ móc") !== -1 || c.indexOf("trailer") !== -1 ||
           c.indexOf("集装箱") !== -1 || c.indexOf("container") !== -1 || c.indexOf("thùng container") !== -1 || c.indexOf("thung container") !== -1 ||
           c.indexOf("卡车-挂车") !== -1 || c.indexOf("货车-挂车") !== -1 || c.indexOf("油罐车-挂车") !== -1 ||
           c.indexOf("挂车车头") !== -1 || c.indexOf("đầu xe rơ moóc") !== -1 || c.indexOf("đầu xe rơ moóc") !== -1 || c.indexOf("dau xe ro mooc") !== -1 ||
           c.indexOf("挂车车尾") !== -1 || c.indexOf("đuôi xe rơ moóc") !== -1 || c.indexOf("đuôi xe rơ moóc") !== -1 || c.indexOf("duoi xe ro mooc") !== -1 ||
           c.indexOf("卡车") !== -1 || c.indexOf("xe tải") !== -1 || c.indexOf("xe tai") !== -1 || c.indexOf("truck") !== -1 ||
           c.indexOf("货车") !== -1 || c.indexOf("xe chở hàng") !== -1 || c.indexOf("xe cho hang") !== -1 || c.indexOf("cargo") !== -1 ||
           c.indexOf("油罐车") !== -1 || c.indexOf("xe bồn") !== -1 || c.indexOf("xe bon") !== -1 || c.indexOf("tanker") !== -1 ||
           c.indexOf("摩托车拖挂") !== -1 || c.indexOf("自行车拖挂") !== -1;
  }

  function isRelationSpecialTrailer(category) {
    if (!category) return false;
    var c = String(category).toLowerCase();
    return c.indexOf("异型拖挂车") !== -1 || c.indexOf("特种拖挂车") !== -1 ||
           c.indexOf("rơ móoc kết cấu đặc biệt") !== -1 || c.indexOf("rơ moóc kết cấu đặc biệt") !== -1 ||
           c.indexOf("rơ-moóc đặc biệt") !== -1 || c.indexOf("rơ móc đặc biệt") !== -1 ||
           c.indexOf("rơ moóc đặc biệt") !== -1 || c.indexOf("ro mooc dac biet") !== -1 ||
           c.indexOf("special trailer") !== -1;
  }

  function isLargeTractorHead(category) {
    return isRelationHead(category);
  }

  function isOtherVehicle(category) {
    if (!category) return false;
    var c = String(category).toLowerCase();
    return c.indexOf("loại xe khác") !== -1 || c.indexOf("loai xe khac") !== -1 || c.indexOf("xe khác") !== -1 || c.indexOf("xe khac") !== -1 || c.indexOf("其他车辆") !== -1 || c.indexOf("其他") !== -1;
  }

  function isRelationCandidate(category) {
    if (!category) return false;
    return isRelationHead(category) || isRelationTrailer(category);
  }

  function isSedanCategory(category) {
    if (!category) return false;
    var c = String(category).toLowerCase();
    return c.indexOf("轿车") !== -1 || c.indexOf("小汽车") !== -1 || c.indexOf("sedan") !== -1 || c.indexOf("ô tô/sedan") !== -1 || c.indexOf("o to/sedan") !== -1;
  }

  function isSuvCategory(category) {
    if (!category) return false;
    var c = String(category).toLowerCase();
    return c.indexOf("suv") !== -1 || c.indexOf("xe gầm cao") !== -1 || c.indexOf("xe gam cao") !== -1;
  }

  function isCargoTruckCategory(category) {
    if (!category) return false;
    var c = String(category).toLowerCase();
    return c.indexOf("货车") !== -1 || c.indexOf("xe chở hàng") !== -1 || c.indexOf("xe cho hang") !== -1 || c.indexOf("cargo") !== -1;
  }

  function isContainerTrailerCategory(category) {
    if (!category) return false;
    var c = String(category).toLowerCase();
    return c.indexOf("货车-挂车") !== -1 || c.indexOf("卡车-挂车") !== -1 || c.indexOf("油罐车-挂车") !== -1 ||
           c.indexOf("thùng container") !== -1 || c.indexOf("thung container") !== -1 || c.indexOf("container") !== -1 || c.indexOf("集装箱") !== -1 ||
           c.indexOf("rơ moóc") !== -1 || c.indexOf("rơ moóc") !== -1 || c.indexOf("ro mooc") !== -1 || c.indexOf("rơ móc") !== -1 || c.indexOf("挂车") !== -1;
  }

  function isDoorCategory(category) {
    if (!category) return false;
    var c = String(category).toLowerCase();
    return c.indexOf("车门") !== -1 || c.indexOf("门") !== -1 || c.indexOf("cửa xe") !== -1 || c.indexOf("cua xe") !== -1 || c.indexOf("door") !== -1;
  }

  function checkRelationCompatibility(fromCategory, toCategory, fromLength, toLength) {
    var fromCat = String(fromCategory || "").trim();
    var toCat = String(toCategory || "").trim();

    // Special door, other vehicle & special trailer helper (Rơ-moóc đặc biệt tự động tương thích với tất cả các loại xe)
    var isSpecialCategory = function(cat) {
      var c = cat.toLowerCase();
      return c.indexOf("车门") !== -1 || c.indexOf("cửa xe") !== -1 || c.indexOf("cua xe") !== -1 || c.indexOf("door") !== -1 ||
             c.indexOf("其他车辆") !== -1 || c.indexOf("loại xe khác") !== -1 || c.indexOf("loai xe khac") !== -1 || c.indexOf("xe khác") !== -1 || c.indexOf("xe khac") !== -1 ||
             c.indexOf("异型拖挂车") !== -1 || c.indexOf("特种拖挂车") !== -1 || c.indexOf("rơ-moóc đặc biệt") !== -1 || c.indexOf("ro-mooc dac biet") !== -1 || c.indexOf("rơ móc đặc biệt") !== -1 || c.indexOf("ro moc dac biet") !== -1;
    };

    if (isSpecialCategory(fromCat) || isSpecialCategory(toCat)) {
      return { compatible: true, code: "OK", reason: "Khớp: Tự động tương thích với Cửa xe, Rơ-moóc đặc biệt hoặc Loại xe khác." };
    }

    var fromIsHead = isRelationHead(fromCat);
    var toIsHead = isRelationHead(toCat);
    var fromIsTrailer = isRelationTrailer(fromCat);
    var toIsTrailer = isRelationTrailer(toCat);

    // Xác định ai là Đầu xe (Head), ai là Thân xe (Trailer/Body)
    var headCat = fromIsHead ? fromCat : (toIsHead ? toCat : fromCat);
    var trailerCat = fromIsHead ? toCat : (toIsHead ? fromCat : toCat);
    var headLen = fromIsHead ? fromLength : (toIsHead ? toLength : fromLength);

    // 1. Kiểm tra Đầu xe chở hàng (货车) nhưng dài >= 6m -> Phải là Xe rơ-moóc / Đầu kéo, không phải xe chở hàng
    if (isCargoTruckCategory(headCat) && headLen != null && headLen >= 6.0) {
      return {
        compatible: false,
        code: "MISMATCH_CATEGORY_HEAD_TOO_LONG",
        reason: "Lỗi danh mục: Đầu xe chở hàng (货车) có chiều dài L = " + headLen + "m (≥ 6m). Chiều dài này là Rơ-moóc / Đầu kéo, không phải xe chở hàng!"
      };
    }

    // 2. Kiểm tra Xe rơ-moóc với thùng container (货车-挂车) mà đầu xe < 5m -> Báo lỗi danh mục
    var isContainerPair = (fromIsHead || toIsHead) && isContainerTrailerCategory(trailerCat);
    if (isContainerPair && headLen != null && headLen < 5.0) {
      return {
        compatible: false,
        code: "MISMATCH_CATEGORY_HEAD_TOO_SHORT",
        reason: "Lỗi danh mục: Xe rơ-moóc với thùng container nhưng đầu xe có chiều dài L = " + headLen + "m (< 5m)!"
      };
    }

    if (fromIsHead && (toIsTrailer || !toIsHead)) {
      return { compatible: true, code: "OK", reason: "Khớp: Xe đầu kéo lớn liên kết với Thân xe." };
    }
    if (toIsHead && (fromIsTrailer || !fromIsHead)) {
      return { compatible: true, code: "OK", reason: "Khớp: Thân xe liên kết với Xe đầu kéo lớn." };
    }

    if (!fromIsHead && toIsTrailer) {
      return { compatible: false, code: "MISMATCH_HEAD", reason: "Lỗi: Đầu xe không phải là 'Xe đầu kéo lớn' (大车车头)." };
    }
    if (fromIsHead && !toIsTrailer) {
      return { compatible: false, code: "MISMATCH_BODY", reason: "Lỗi: Thân xe không phải là 'Rơ-moóc / Thân xe' (挂车)." };
    }

    return { compatible: false, code: "MISMATCH_BOTH", reason: "Lỗi: Mối quan hệ liên kết không hợp lệ." };
  }

  function formatFrameRanges(frames) {
    if (!frames || !frames.length) return "";
    var sorted = frames.slice().sort(function(a, b) { return a - b; });
    var ranges = [];
    var start = sorted[0];
    var prev = start;

    for (var i = 1; i < sorted.length; i++) {
      var curr = sorted[i];
      if (curr === prev + 1) {
        prev = curr;
      } else {
        if (start === prev) {
          ranges.push(String(start));
        } else {
          ranges.push(start + "-" + prev);
        }
        start = curr;
        prev = curr;
      }
    }
    if (start === prev) {
      ranges.push(String(start));
    } else {
      ranges.push(start + "-" + prev);
    }
    return ranges.join(", ");
  }

  function buildRelationMismatchMessage(fromId, toId, allMismatches) {
    if (!allMismatches || !allMismatches.length) return "";
    var mismatchFramesStr = allMismatches.join(" ");
    return "• " + fromId + " - " + toId + ": " + mismatchFramesStr + "<br/>" +
           "  (Đầu xe - Thân xe: Không khớp thuộc tính với nhau ở các frames " + mismatchFramesStr + ")<br/>";
  }

  function buildRelationMismatchComment(fromId, toId, allMismatches) {
    if (!allMismatches || !allMismatches.length) return "";
    var mismatchFramesStr = allMismatches.join(" ");
    return fromId + " - " + toId + ": " + mismatchFramesStr + " (Đầu xe - Thân xe không khớp thuộc tính với nhau ở các frames " + mismatchFramesStr + ").";
  }

  /**
   * Computes new 3D position & rotation for a Head cube so its front face sits flush
   * with the front face of the Trailer cube (Three.js lidarInstances: +Z forward, +Y up, Euler XYZ).
   * @param {object} headCube
   * @param {object} trailerCube
   * @returns {{ position: { x: number, y: number, z: number }, rotation: { x: number, y: number, z: number } } | null}
   */
  function computeSnappedHeadTransform(headCube, trailerCube, snapMode) {
    if (!headCube || !trailerCube) return null;
    var tp = trailerCube.position;
    var td = trailerCube.dimension;
    var tr = trailerCube.rotation || { x: 0, y: 0, z: 0 };
    var hd = headCube.dimension;
    if (!tp || !td || !hd) return null;
    if (
      !Number.isFinite(tp.x) || !Number.isFinite(tp.y) || !Number.isFinite(tp.z) ||
      !Number.isFinite(td.z) || !Number.isFinite(hd.z)
    ) {
      return null;
    }

    var rx = Number.isFinite(tr.x) ? tr.x : 0;
    var ry = Number.isFinite(tr.y) ? tr.y : 0;
    var rz = Number.isFinite(tr.z) ? tr.z : 0;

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

    var forwardDist = snapMode === "behind"
      ? -(td.z + hd.z) / 2
      : (td.z - hd.z) / 2;
    var heightOffset = (Number.isFinite(hd.y) && Number.isFinite(td.y))
      ? (hd.y - td.y) / 2
      : 0;

    return {
      position: {
        x: tp.x + fx * forwardDist + ux * heightOffset,
        y: tp.y + fy * forwardDist + uy * heightOffset,
        z: tp.z + fz * forwardDist + uz * heightOffset
      },
      rotation: { x: rx, y: ry, z: rz }
    };
  }

  /**
   * Computes a horizontally fitted (length L along local Z) box transform from 3D point cloud data.
   * Keeps width (dimension.x), height (dimension.y), ground elevation, and rotation unchanged.
   * @param {object} cube - { position, dimension, rotation }
   * @param {Float32Array|Array<number>} pointsArray - Flat [x0,y0,z0, ...] point cloud array
   * @param {"fit-both"|"slide-front"} [mode="fit-both"]
   * @param {{ widthStrategy?: "smart"|"raw" }} [options]
   * @returns {{ position: object, dimension: object, pointCount: number } | null}
   */
  function computeFitLengthTransform(cube, pointsArray, mode, options) {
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

    // Euler XYZ rotation matrix columns: right (R), up (U), forward (F)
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
      // Slide modes use exact outermost points (no trim) so zero points are cut off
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
      dimension: {
        x: newDimX,
        y: dy,
        z: newLength
      },
      pointCount: n
    };
  }

  /**
   * TOP-view flank align. Implementation lives in js/core/flank-align.js so the
   * page-world hotkey and this module share one yaw + edge snap.
   */
  function computeTopFlankAlignTransform(cube, pointsArray, preferredSide, options) {
    var flank = (typeof globalThis !== "undefined" && globalThis.__FC_FLANK_ALIGN__) || null;
    if (!flank && typeof module !== "undefined" && module.exports && typeof require === "function") {
      try { flank = require("./flank-align.js"); } catch (e) { flank = null; }
    }
    if (!flank || typeof flank.computeTopFlankAlignTransform !== "function") return null;
    return flank.computeTopFlankAlignTransform(cube, pointsArray, preferredSide, options);
  }

  function isCubeParkedLabel(cube) {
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

  function medianNumber(arr) {
    if (!arr || !arr.length) return 0;
    var sorted = arr.slice().sort(function (a, b) { return a - b; });
    var mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  }

  function composeEgoTransforms(tf1, tf2) {
    // Applies tf1 first, then tf2: p2 = R2 * (R1 * p0 + t1) + t2
    var dYaw = wrapAnglePi(tf1.dYaw + tf2.dYaw);
    var c = Math.cos(dYaw);
    var s = Math.sin(dYaw);
    var tx = tf1.tx * tf2.cos + tf1.tz * tf2.sin + tf2.tx;
    var tz = -tf1.tx * tf2.sin + tf1.tz * tf2.cos + tf2.tz;
    return {
      dYaw: dYaw,
      cos: c,
      sin: s,
      tx: tx,
      ty: tf1.ty + tf2.ty,
      tz: tz,
      anchorCount: Math.min(tf1.anchorCount || 0, tf2.anchorCount || 0)
    };
  }

  /**
   * Estimates the 2D horizontal rigid transform (ego-car motion) from `fromFrame` to `toFrame`
   * using parked/static anchor objects in `instancesTree` with 2-point RANSAC + yaw consistency.
   */
  function estimateEgoStep2D(instancesTree, fromFrame, toFrame, excludeId) {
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
      if (!c0 || !c1 || c0.isEmpty || c1.isEmpty) continue;
      if (!c0.position || !c1.position) continue;
      if (!isCubeParkedLabel(c0) || !isCubeParkedLabel(c1)) continue;

      // Skip anchors whose box size jumped significantly between frames (noisy/re-labeled box)
      if (c0.dimension && c1.dimension) {
        var ddx = Math.abs((Number(c1.dimension.x) || 0) - (Number(c0.dimension.x) || 0));
        var ddz = Math.abs((Number(c1.dimension.z) || 0) - (Number(c0.dimension.z) || 0));
        if (ddx > 0.5 || ddz > 0.5) continue;
      }

      var hasRot = Boolean(c0.rotation && c1.rotation &&
        Number.isFinite(Number(c0.rotation.y)) && Number.isFinite(Number(c1.rotation.y)));
      var dRotY = hasRot ? wrapAnglePi(Number(c1.rotation.y) - Number(c0.rotation.y)) : null;

      pairs.push({
        x0: Number(c0.position.x) || 0,
        y0: Number(c0.position.y) || 0,
        z0: Number(c0.position.z) || 0,
        x1: Number(c1.position.x) || 0,
        y1: Number(c1.position.y) || 0,
        z1: Number(c1.position.z) || 0,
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
        var ux = subset[k2].x0 - mx0;
        var uz = subset[k2].z0 - mz0;
        var vx = subset[k2].x1 - mx1;
        var vz = subset[k2].z1 - mz1;
        denC += (ux * vx + uz * vz);
        numS += (uz * vx - ux * vz);
      }
      if (Math.hypot(numS, denC) < 1e-4) return null;
      var dYaw = Math.atan2(numS, denC);
      var c = Math.cos(dYaw), s = Math.sin(dYaw);
      var tx = mx1 - (mx0 * c + mz0 * s);
      var tz = mz1 - (-mx0 * s + mz0 * c);
      var rawTy = medianNumber(dys);
      var maxTy = frameSpan * 0.03;
      var ty = Math.max(-maxTy, Math.min(maxTy, rawTy));
      return { dYaw: dYaw, cos: c, sin: s, tx: tx, ty: ty, tz: tz };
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
      var rawTy = medianNumber(dys);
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

    // 2-point RANSAC to resist moving/noisy outliers
    var inlierThresh = 0.25;
    var bestInliers = null;
    var bestErrSum = Infinity;
    var tested = 0;
    var maxTests = 80;

    for (var a = 0; a < pairs.length && tested < maxTests; a++) {
      for (var b = a + 1; b < pairs.length && tested < maxTests; b++) {
        var baseDist = Math.hypot(pairs[a].x0 - pairs[b].x0, pairs[a].z0 - pairs[b].z0);
        if (baseDist < 3.0) continue; // too close -> huge yaw amplification from tiny jitter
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

    // Require wider baseline when only 2 inliers exist
    if (bestInliers.length === 2) {
      var d2 = Math.hypot(bestInliers[0].x0 - bestInliers[1].x0, bestInliers[0].z0 - bestInliers[1].z0);
      if (d2 < 4.5) return null;
    }

    var refined = solveRigid(bestInliers);
    if (!refined) return null;
    if (Math.abs(refined.dYaw) > frameSpan * 0.35) return null;

    var stats = evalTransform(refined, bestInliers);
    if (stats.meanErr > 0.18 || stats.maxErr > 0.30) return null;

    // Cross-check solved dYaw against the parked anchors' own rotation.y deltas
    var rotDeltas = [];
    for (var r = 0; r < bestInliers.length; r++) {
      if (bestInliers[r].dRotY !== null) rotDeltas.push(bestInliers[r].dRotY);
    }
    if (rotDeltas.length >= 2) {
      var medRotY = medianNumber(rotDeltas);
      var yawGap = Math.abs(wrapAnglePi(refined.dYaw - medRotY));
      if (yawGap > 0.08) {
        // Position-derived yaw disagrees with anchors' own headings (e.g. 2 noisy anchors).
        // Try constraining yaw to medRotY and re-solving translation.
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
    refined.heightPlane = fitHeightPlane(bestInliers);
    return refined;
  }

  function solve3x3(A, b) {
    // Gaussian elimination with partial pivoting for 3x3 linear system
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

  function fitHeightPlane(inliers) {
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
      // Require spatial spread in X and Z so plane isn't degenerate
      if (sxx < 4.0 || szz < 4.0) return null;
      var sol = solve3x3(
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

    // 1-step outlier rejection on vertical residual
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

  function estimateLocalHeightDelta(pos, tf, frameSpan) {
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
      if (dist <= 20) {
        nearbyDys.push(ip.y1 - ip.y0);
      }
    }
    if (!nearbyDys.length) return 0;
    var medDy = medianNumber(nearbyDys);
    var cap = Math.max(1, frameSpan || 1) * 0.04;
    return Math.max(-cap, Math.min(cap, medDy));
  }

  function applyEgoStepToPos(pos, tf, frameSpan) {
    var dy = (tf && Array.isArray(tf.inliers)) ? estimateLocalHeightDelta(pos, tf, frameSpan) : (tf ? (tf.ty || 0) : 0);
    return {
      x: pos.x * tf.cos + pos.z * tf.sin + tf.tx,
      y: pos.y + dy,
      z: -pos.x * tf.sin + pos.z * tf.cos + tf.tz
    };
  }

  function wrapAnglePi(a) {
    var r = a;
    while (r > Math.PI) r -= 2 * Math.PI;
    while (r < -Math.PI) r += 2 * Math.PI;
    return r;
  }

  function computeAutoCreatedFrames(instancesTree, targetId, curFrame, options) {
    var opts = options || {};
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

    // Collect up to 4 reference frames on the trailing side (fallback to any side) for low-noise velocity
    var trailingRefs = existingFrames.filter(function (f) { return (curFrame - f) * dir > 0 && Math.abs(curFrame - f) <= 6; });
    var refCandidates = trailingRefs.length ? trailingRefs : existingFrames.slice(0, 3);

    var curPos = {
      x: Number(curCube.position.x) || 0,
      y: Number(curCube.position.y) || 0,
      z: Number(curCube.position.z) || 0
    };
    var curRot = curCube.rotation || { x: 0, y: 0, z: 0 };
    // Preserve current frame's exact pitch/roll (road slope) instead of zeroing it out
    var baseRx = Number(curRot.x) || 0;
    var baseRy = Number(curRot.y) || 0;
    var baseRz = Number(curRot.z) || 0;
    var baseDim = {
      x: Number(curCube.dimension.x) || 0,
      y: Number(curCube.dimension.y) || 0,
      z: Number(curCube.dimension.z) || 0
    };

    var isTargetParked = isCubeParkedLabel(curCube);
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
        var refPos = {
          x: Number(refCube.position.x) || 0,
          y: Number(refCube.position.y) || 0,
          z: Number(refCube.position.z) || 0
        };
        var refRy = Number((refCube.rotation && refCube.rotation.y) || 0);

        fbVx.push(((curPos.x - refPos.x) / df) * dir);
        fbVz.push(((curPos.z - refPos.z) / df) * dir);
        fbDyaw.push((wrapAnglePi(baseRy - refRy) / df) * dir);

        var egoRefToCur = estimateEgoStep2D(instancesTree, rf, curFrame, targetId);
        if (egoRefToCur) {
          var refInCur = applyEgoStepToPos(refPos, egoRefToCur);
          egoVx.push(((curPos.x - refInCur.x) / df) * dir);
          egoVz.push(((curPos.z - refInCur.z) / df) * dir);
          egoDyaw.push((wrapAnglePi(baseRy - (refRy + egoRefToCur.dYaw)) / df) * dir);
        }
      }

      if (fbVx.length) {
        // Never extrapolate vertical Y velocity — vehicles stay on the road
        fallbackStep = {
          x: medianNumber(fbVx),
          y: 0,
          z: medianNumber(fbVz)
        };
        fallbackDyaw = Math.max(-0.15, Math.min(0.15, medianNumber(fbDyaw)));
      }

      if (egoVx.length) {
        velWorld = {
          x: medianNumber(egoVx),
          y: 0,
          z: medianNumber(egoVz)
        };
        objDyawWorld = Math.max(-0.15, Math.min(0.15, medianNumber(egoDyaw)));
        if (isTargetParked || Math.hypot(velWorld.x, velWorld.z) < 0.15) {
          velWorld = { x: 0, y: 0, z: 0 };
          objDyawWorld = 0;
        }
      }
    }

    var results = [];
    // Track cumulative ego transform from curFrame -> prevF for fallback bridging
    var lastCumulativeEgo = { dYaw: 0, cos: 1, sin: 0, tx: 0, ty: 0, tz: 0, anchorCount: 99 };
    var lastEgoFrame = curFrame;
    var lastPos = { x: curPos.x, y: curPos.y, z: curPos.z };
    var lastRy = baseRy;

    for (var step = 1; step <= count; step++) {
      var nextF = curFrame + step * dir;
      if (nextF < 0 || nextF >= totalFrames) break;

      // Prefer DIRECT transform from curFrame -> nextF (zero chaining/drift accumulation!)
      var egoFromCur = estimateEgoStep2D(instancesTree, curFrame, nextF, targetId);
      if (!egoFromCur && lastCumulativeEgo) {
        var bridge = estimateEgoStep2D(instancesTree, lastEgoFrame, nextF, targetId);
        if (bridge) {
          egoFromCur = composeEgoTransforms(lastCumulativeEgo, bridge);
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
        pos = applyEgoStepToPos(posInCur, egoFromCur, step);
        ry = baseRy + egoFromCur.dYaw + (keepSquare ? 0 : step * objDyawWorld);
        lastCumulativeEgo = egoFromCur;
        lastEgoFrame = nextF;
      } else {
        pos = {
          x: lastPos.x + fallbackStep.x,
          y: lastPos.y,
          z: lastPos.z + fallbackStep.z
        };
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

  function computeLidarGroundSnapPosition(cube, pointsArray) {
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

    // Pick lowest dense ground cluster (3+ points within 5cm) to ignore lone underground noise
    var groundLy = null;
    var clusterWin = 0.05;
    for (var k = 0; k < m - 2; k++) {
      if ((bandYs[k + 2] - bandYs[k]) <= clusterWin) {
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
      offsetY: offsetY,
      sampleCount: m
    };
  }

  var api = {
    parseRelationObject: parseRelationObject,
    isRelationHead: isRelationHead,
    isRelationTrailer: isRelationTrailer,
    isRelationSpecialTrailer: isRelationSpecialTrailer,
    isLargeTractorHead: isLargeTractorHead,
    isOtherVehicle: isOtherVehicle,
    isRelationCandidate: isRelationCandidate,
    isSedanCategory: isSedanCategory,
    isSuvCategory: isSuvCategory,
    isCargoTruckCategory: isCargoTruckCategory,
    isContainerTrailerCategory: isContainerTrailerCategory,
    isDoorCategory: isDoorCategory,
    checkRelationCompatibility: checkRelationCompatibility,
    formatFrameRanges: formatFrameRanges,
    buildRelationMismatchMessage: buildRelationMismatchMessage,
    buildRelationMismatchComment: buildRelationMismatchComment,
    computeSnappedHeadTransform: computeSnappedHeadTransform,
    computeFitLengthTransform: computeFitLengthTransform,
    computeTopFlankAlignTransform: computeTopFlankAlignTransform,
    estimateEgoStep2D: estimateEgoStep2D,
    computeAutoCreatedFrames: computeAutoCreatedFrames,
    computeLidarGroundSnapPosition: computeLidarGroundSnapPosition
  };

  if (typeof globalThis !== "undefined") {
    globalThis.__FC_CORE_REL__ = api;
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})();
