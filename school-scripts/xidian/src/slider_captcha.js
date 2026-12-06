// 🔒 Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0
// ADR-034 §3/§5, ADR-080: the school owns its slider; this module only matches
// pixels locally. No model, no extra runtime, no network request: the official
// document still signs verifySliderCaptcha and submits the login form itself.
//
// Algorithm: the puzzle strip carries the piece in its alpha channel. Take the
// outline of that alpha shape, dilate it, and correlate it with the background
// gradient magnitude row band of the piece. The strongest response is the gap.
// This mirrors the offline collector used to study the IDS slider; the optional
// OCR/neural cross-check from that tool is deliberately absent.

/**
 * Locate the gap for one puzzle. Inputs are canvas ImageData buffers:
 * background is RGBA, piece is RGBA with the strip's alpha mask. Returns the
 * shared `canvasWidth` distance the school's slider expects.
 *
 * The body must stay self-contained: `sliderSolveCall` serializes this
 * function into the official document with Function.prototype.toString.
 */
export function solveSliderPixels(
  background,
  backgroundWidth,
  backgroundHeight,
  piece,
  pieceWidth,
  pieceHeight,
  canvasWidth,
) {
  const MAX_DRAG = 239;
  // BORDER_REFLECT_101, as used by the OpenCV Sobel operation.
  const reflect101 = (index, length) => {
    if (length <= 1) return 0;
    let value = index;
    while (value < 0) value = -value;
    while (value >= length) value = 2 * length - value - 2;
    return value;
  };
  const solverError = (code) => {
    const error = new Error(code);
    error.code = code;
    return error;
  };
  if (
    !background ||
    !piece ||
    !Number.isInteger(backgroundWidth) ||
    !Number.isInteger(backgroundHeight) ||
    !Number.isInteger(pieceWidth) ||
    !Number.isInteger(pieceHeight) ||
    backgroundWidth < 1 ||
    backgroundHeight < 1 ||
    pieceWidth < 1 ||
    pieceHeight < 1 ||
    background.length < backgroundWidth * backgroundHeight * 4 ||
    piece.length < pieceWidth * pieceHeight * 4
  )
    throw solverError("xidian_captcha_image_invalid");

  // Alpha bounding box of the piece; transparent rows around it are ignored.
  let minX = pieceWidth;
  let minY = pieceHeight;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < pieceHeight; y++) {
    const row = y * pieceWidth * 4;
    for (let x = 0; x < pieceWidth; x++) {
      if (piece[row + x * 4 + 3] <= 200) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) throw solverError("xidian_captcha_piece_empty");
  const shapeWidth = maxX - minX + 1;
  const shapeHeight = maxY - minY + 1;
  if (shapeWidth < 8 || shapeHeight < 8) throw solverError("xidian_captcha_piece_invalid");
  if (backgroundWidth <= shapeWidth) throw solverError("xidian_captcha_background_invalid");
  if (minY + shapeHeight > backgroundHeight) throw solverError("xidian_captcha_piece_range_invalid");

  // Edge magnitude of the background band that contains the piece.
  const band = new Float32Array(backgroundWidth * shapeHeight);
  for (let y = 0; y < shapeHeight; y++) {
    const source = (minY + y) * backgroundWidth;
    for (let x = 0; x < backgroundWidth; x++) {
      const index = (source + x) * 4;
      // cv2.cvtColor(RGB2GRAY) fixed-point coefficients.
      const gray =
        (background[index] * 4899 + background[index + 1] * 9617 + background[index + 2] * 1868 + 8192) >> 14;
      band[y * backgroundWidth + x] = gray;
    }
  }
  // cv2.Sobel(ksize=3) with its default BORDER_REFLECT_101.
  if (band.length === 0) throw solverError("xidian_captcha_image_invalid");
  const magnitude = new Float32Array(backgroundWidth * shapeHeight);
  for (let y = 0; y < shapeHeight; y++) {
    const up = reflect101(y - 1, shapeHeight) * backgroundWidth;
    const middle = y * backgroundWidth;
    const down = reflect101(y + 1, shapeHeight) * backgroundWidth;
    for (let x = 0; x < backgroundWidth; x++) {
      const before = reflect101(x - 1, backgroundWidth);
      const after = reflect101(x + 1, backgroundWidth);
      const gx =
        band[up + after] +
        2 * band[middle + after] +
        band[down + after] -
        band[up + before] -
        2 * band[middle + before] -
        band[down + before];
      const gy =
        band[down + before] +
        2 * band[down + x] +
        band[down + after] -
        band[up + before] -
        2 * band[up + x] -
        band[up + after];
      magnitude[middle + x] = Math.sqrt(gx * gx + gy * gy);
    }
  }

  // Outline of the piece silhouette, then a 3x3 dilation ring.
  const mask = new Uint8Array(shapeWidth * shapeHeight);
  for (let y = 0; y < shapeHeight; y++) {
    const source = (minY + y) * pieceWidth * 4;
    for (let x = 0; x < shapeWidth; x++) {
      mask[y * shapeWidth + x] = piece[source + (minX + x) * 4 + 3] > 200 ? 1 : 0;
    }
  }
  const outline = new Uint8Array(shapeWidth * shapeHeight);
  for (let y = 0; y < shapeHeight; y++) {
    for (let x = 0; x < shapeWidth; x++) {
      if (!mask[y * shapeWidth + x]) continue;
      const edge =
        x === 0 ||
        y === 0 ||
        x === shapeWidth - 1 ||
        y === shapeHeight - 1 ||
        !mask[y * shapeWidth + x - 1] ||
        !mask[y * shapeWidth + x + 1] ||
        !mask[(y - 1) * shapeWidth + x] ||
        !mask[(y + 1) * shapeWidth + x] ||
        !mask[(y - 1) * shapeWidth + x - 1] ||
        !mask[(y - 1) * shapeWidth + x + 1] ||
        !mask[(y + 1) * shapeWidth + x - 1] ||
        !mask[(y + 1) * shapeWidth + x + 1];
      if (edge) outline[y * shapeWidth + x] = 1;
    }
  }
  const ringX = [];
  const ringY = [];
  const covered = new Uint8Array(shapeWidth * shapeHeight);
  for (let y = 0; y < shapeHeight; y++) {
    for (let x = 0; x < shapeWidth; x++) {
      if (!outline[y * shapeWidth + x]) continue;
      for (let offsetY = -1; offsetY <= 1; offsetY++) {
        const nextY = y + offsetY;
        if (nextY < 0 || nextY >= shapeHeight) continue;
        for (let offsetX = -1; offsetX <= 1; offsetX++) {
          const nextX = x + offsetX;
          if (nextX < 0 || nextX >= shapeWidth) continue;
          const position = nextY * shapeWidth + nextX;
          if (covered[position]) continue;
          covered[position] = 1;
          ringX.push(nextX);
          ringY.push(nextY);
        }
      }
    }
  }
  if (!ringX.length) throw solverError("xidian_captcha_piece_invalid");

  // Correlation of the ring with the first band row, exactly as the offline
  // collector scans candidate gaps left to right.
  const span = backgroundWidth - shapeWidth;
  let best = -1;
  let bestScore = 0;
  for (let candidate = 0; candidate <= span; candidate++) {
    let score = 0;
    for (let index = 0; index < ringX.length; index++) {
      score += magnitude[ringY[index] * backgroundWidth + candidate + ringX[index]];
    }
    if (score > bestScore) {
      bestScore = score;
      best = candidate;
    }
  }
  if (best < 0 || !(bestScore > 0)) throw solverError("xidian_captcha_edges_missing");

  const width = Number.isFinite(canvasWidth) && canvasWidth > 0 ? canvasWidth : 280;
  const distance = Math.max(1, Math.min(MAX_DRAG, Math.round((best * width) / backgroundWidth)));
  return {
    left: best,
    distance,
    ringScore: bestScore / ringX.length,
    ringPoints: ringX.length,
    backgroundWidth,
    canvasWidth: width,
    pieceWidth: shapeWidth,
    pieceHeight: shapeHeight,
  };
}

/**
 * Page-side driver. `solve` is injected as source; `options` is transient JSON.
 * It only touches the visible official challenge, drags the school's own
 * handle with synthetic mouse events, and reports what the plugin shows. It
 * never calls the school's verify endpoint and never reads credentials.
 */
export async function solveSliderPage(solve, options) {
  const settings = options || {};
  const sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));
  const visible = (node) =>
    !!node && typeof node.getClientRects === "function" && node.getClientRects().length > 0;
  if (typeof location === "undefined" || location.origin !== "https://ids.xidian.edu.cn")
    throw new Error("xidian_captcha_origin_invalid");

  const challenge = () => {
    if (location.pathname !== "/authserver/login") return null;
    if (document.readyState !== "complete") return null;
    const overlay = document.getElementById("captcha-id");
    const host = document.getElementById("sliderDiv");
    if (!visible(overlay) || !host) return null;
    const handle = host.querySelector(".slider");
    const background = document.getElementById("slider-img1");
    const piece = document.getElementById("slider-img2");
    if (!visible(handle) || !background || !piece) return null;
    if (!background.complete || !piece.complete) return null;
    if (!background.naturalWidth || !background.naturalHeight) return null;
    if (!piece.naturalWidth || !piece.naturalHeight) return null;
    return { host, handle, background, piece };
  };
  const pixels = (image) => {
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("xidian_captcha_canvas_unavailable");
    context.drawImage(image, 0, 0);
    const imageData = context.getImageData(0, 0, canvas.width, canvas.height);
    return { width: canvas.width, height: canvas.height, data: imageData.data };
  };
  const fire = (target, type, clientX, clientY) =>
    target.dispatchEvent(
      new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX,
        clientY,
        view: window,
      }),
    );
  const attempt = async (state) => {
    const background = pixels(state.background);
    const piece = pixels(state.piece);
    const solution = solve(
      background.data,
      background.width,
      background.height,
      piece.data,
      piece.width,
      piece.height,
      state.host.clientWidth || 280,
    );
    const box = state.handle.getBoundingClientRect();
    // The plugin reads clientX/clientY with a `|| touches[0]` fallback, so a
    // synthetic zero coordinate would dereference an absent touch list.
    const startX = Math.max(2, Math.round(box.left + Math.min(10, Math.max(2, box.width / 2))));
    const startY = Math.max(2, Math.round(box.top + box.height / 2));
    // The plugin records a track sample only after 20ms and 2px of movement;
    // 40 samples over ~2.4s also keeps the "not instant" server-side timing.
    const steps = 40;
    fire(state.handle, "mousedown", startX, startY);
    for (let step = 1; step <= steps; step++) {
      await sleep(56 + (step % 5) * 4);
      const travelled = Math.round((solution.distance * step) / steps);
      const drift = Math.round(Math.sin(step * 1.7) * 1.5);
      fire(document, "mousemove", startX + travelled, startY + drift);
    }
    await sleep(40);
    fire(document, "mouseup", startX + solution.distance, startY);
    const container =
      typeof state.handle.closest === "function" ? state.handle.closest(".sliderContainer") : null;
    const classes = container?.classList;
    const status = classes?.contains("sliderContainer_success")
      ? "solved"
      : classes?.contains("sliderContainer_fail")
        ? "rejected"
        : "dragged";
    return {
      status,
      distance: solution.distance,
      left: solution.left,
      ringScore: solution.ringScore,
    };
  };

  const waitMs = Math.max(0, Math.min(15000, Number(settings.waitMs) || 0));
  const deadline = Date.now() + waitMs;
  const started = Date.now();
  const failed = () => {
    const tip = document.getElementById("showErrorTip");
    return !!tip && visible(tip) && String(tip.textContent || "").trim() !== "";
  };
  let state = challenge();
  while (!state && Date.now() < deadline) {
    // A committed navigation or a login error means no challenge can appear.
    // Give the slider its own second first: a retry page can still show the
    // previous attempt's error text while the official handler opens a puzzle.
    if (location.pathname !== "/authserver/login") return { status: "absent" };
    if (Date.now() - started > 1000 && failed()) return { status: "absent" };
    await sleep(100);
    state = challenge();
  }
  if (!state) return { status: "absent" };
  try {
    return { ...(await attempt(state)), attempts: 1 };
  } catch (error) {
    return { status: "failed", attempts: 1, reason: String(error?.message || error) };
  }
}

/** Compose the self-contained page call; the SDK evaluates this string. */
export function sliderSolveCall(options) {
  return `(${solveSliderPage.toString()})(${solveSliderPixels.toString()}, ${JSON.stringify(options)})`;
}
