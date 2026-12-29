// Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0
// Synthetic captcha pixels only: no school images, accounts or credentials.
import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { sliderSolveCall, solveSliderPage, solveSliderPixels } from "../src/slider_captcha.js";

const BACKGROUND = { width: 590, height: 360 };
const PIECE = { width: 130, height: 360 };
const BASE_WIDTH = 90;
const TAB_WIDTH = 20;

function insideGap(x, y, gapX, gapTop, tab) {
  const baseX = x >= gapX && x < gapX + BASE_WIDTH;
  const tabX = tab && x >= gapX + BASE_WIDTH && x < gapX + BASE_WIDTH + TAB_WIDTH;
  const tabRow = y >= gapTop + 30 && y < gapTop + 60;
  if (baseX && y >= gapTop && y < gapTop + 90) return true;
  return tabX && tabRow;
}

function backgroundPixels(width, height, gapX, gapTop) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = (y * width + x) * 4;
      const gradient = Math.round((x * 180) / (width - 1)) + Math.round((y * 40) / (height - 1));
      const inside = insideGap(x, y, gapX, gapTop, true) ? 96 : 0;
      const value = (gradient + inside) % 256;
      data[index] = value;
      data[index + 1] = value;
      data[index + 2] = value;
      data[index + 3] = 255;
    }
  }
  return data;
}

function piecePixels(width, height, left, top) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = top; y < top + 90; y++) {
    for (let x = left; x < left + BASE_WIDTH; x++) {
      const index = (y * width + x) * 4;
      data[index] = 200;
      data[index + 1] = 120;
      data[index + 2] = 60;
      data[index + 3] = 255;
    }
  }
  // A tab on the right edge keeps the silhouette asymmetric; a mirrored
  // rectangle would match the gap just as well and make argmax ambiguous.
  for (let y = top + 30; y < top + 60; y++) {
    for (let x = left + BASE_WIDTH; x < left + BASE_WIDTH + TAB_WIDTH; x++) {
      const index = (y * width + x) * 4;
      data[index] = 200;
      data[index + 1] = 120;
      data[index + 2] = 60;
      data[index + 3] = 255;
    }
  }
  return data;
}

function puzzle({ gapX = 150, gapTop = 199, canvasWidth = 280 } = {}) {
  const background = backgroundPixels(BACKGROUND.width, BACKGROUND.height, gapX, gapTop);
  const piece = piecePixels(PIECE.width, PIECE.height, 1, gapTop);
  return {
    solution: solveSliderPixels(
      background,
      BACKGROUND.width,
      BACKGROUND.height,
      piece,
      PIECE.width,
      PIECE.height,
      canvasWidth,
    ),
    expectedDistance: Math.round((gapX * canvasWidth) / BACKGROUND.width),
    gapX,
    background,
    piece,
  };
}

test("contour ring response locates the synthetic gap", () => {
  for (const gapX of [24, 150, 308, 480]) {
    const { solution, expectedDistance } = puzzle({ gapX });
    // A one-pixel step edge has two equally strong columns, so the peak may
    // land on either side of the boundary; the scale mapping must stay exact.
    assert.ok(Math.abs(solution.left - gapX) <= 1, `left ${solution.left} near ${gapX}`);
    assert.equal(solution.distance, Math.round((solution.left * 280) / BACKGROUND.width));
    assert.ok(Math.abs(solution.distance - expectedDistance) <= 1);
    assert.equal(solution.backgroundWidth, BACKGROUND.width);
    assert.equal(solution.pieceWidth, BASE_WIDTH + TAB_WIDTH);
    assert.equal(solution.pieceHeight, 90);
    assert.ok(solution.ringScore > 0);
  }
});

test("distance follows the visible slider width and stays inside the draggable range", () => {
  const wide = puzzle({ gapX: 150, canvasWidth: 350 }).solution;
  assert.equal(wide.distance, Math.round((wide.left * 350) / BACKGROUND.width));
  assert.equal(wide.canvasWidth, 350);
  const far = puzzle({ gapX: 480 }).solution;
  assert.ok(far.left >= 479);
  assert.equal(far.distance, Math.round((far.left * 280) / BACKGROUND.width));
  assert.ok(far.distance <= 239, "the drag never exceeds the plugin's usable width");
  const near = puzzle({ gapX: 0 }).solution;
  assert.equal(near.distance, 1, "a leading gap still moves at least one pixel");
});

test("invalid dimensions and empty alpha fail with stable local codes", () => {
  const empty = new Uint8ClampedArray(PIECE.width * PIECE.height * 4);
  const background = backgroundPixels(BACKGROUND.width, BACKGROUND.height, 10, 100);
  assert.throws(
    () => solveSliderPixels(background, 590, 360, empty, PIECE.width, 360, 280),
    (error) => error.code === "xidian_captcha_piece_empty",
  );
  const tiny = new Uint8ClampedArray(PIECE.width * PIECE.height * 4);
  for (let y = 100; y < 104; y++) {
    for (let x = 0; x < 4; x++) tiny[(y * PIECE.width + x) * 4 + 3] = 255;
  }
  assert.throws(
    () => solveSliderPixels(background, 590, 360, tiny, PIECE.width, 360, 280),
    (error) => error.code === "xidian_captcha_piece_invalid",
  );
  const piece = piecePixels(PIECE.width, PIECE.height, 1, 100);
  assert.throws(
    () => solveSliderPixels(background, 110, 360, piece, PIECE.width, 360, 280),
    (error) => error.code === "xidian_captcha_background_invalid",
  );
  assert.throws(
    () => solveSliderPixels(background, 590, 120, piece, PIECE.width, 360, 280),
    (error) => error.code === "xidian_captcha_piece_range_invalid",
  );
  const flat = backgroundPixels(590, 360, 10, 100);
  for (let index = 0; index < flat.length; index += 4) {
    flat[index] = flat[index + 1] = flat[index + 2] = 128;
  }
  assert.throws(
    () => solveSliderPixels(flat, 590, 360, piece, PIECE.width, 360, 280),
    (error) => error.code === "xidian_captcha_edges_missing",
  );
});

const ORIGIN = "https://ids.xidian.edu.cn";

function pageHarness({
  gapX = 150,
  overlay = true,
  rejectFirst = false,
  alwaysReject = false,
  errorTip = false,
} = {}) {
  const { solution } = puzzle({ gapX });
  const background = {
    naturalWidth: BACKGROUND.width,
    naturalHeight: BACKGROUND.height,
    complete: true,
    pixels: backgroundPixels(BACKGROUND.width, BACKGROUND.height, gapX, 199),
  };
  const piece = {
    naturalWidth: PIECE.width,
    naturalHeight: PIECE.height,
    complete: true,
    pixels: piecePixels(PIECE.width, PIECE.height, 1, 199),
  };
  const state = { startX: null, observed: [], elapsed: 0, drags: 0 };
  const container = {
    classList: {
      values: new Set(),
      contains(name) {
        return this.values.has(name);
      },
    },
  };
  const handle = {
    getClientRects: () => [{}],
    getBoundingClientRect: () => ({ left: 40, top: 300, width: 42, height: 40 }),
    closest: (selector) => (selector === ".sliderContainer" ? container : null),
    dispatchEvent(event) {
      if (event.type === "mousedown") state.startX = event.clientX;
      return true;
    },
  };
  const host = { clientWidth: 280, querySelector: (selector) => (selector === ".slider" ? handle : null) };
  const overlayNode = { getClientRects: () => (overlay ? [{}] : []) };
  const errorTipNode = errorTip
    ? {
        getClientRects: () => [{}],
        get textContent() {
          return "用户名或密码错误";
        },
      }
    : null;
  const document = {
    readyState: "complete",
    getElementById: (id) =>
      ({
        "captcha-id": overlayNode,
        sliderDiv: host,
        "slider-img1": background,
        "slider-img2": piece,
        showErrorTip: errorTipNode,
      })[id] ?? null,
    createElement: (tag) => {
      assert.equal(tag, "canvas");
      return {
        width: 0,
        height: 0,
        getContext: () => ({
          drawImage() {},
          getImageData: (_x, _y, width, _height) => {
            const image = width === BACKGROUND.width ? background : piece;
            return { data: image.pixels };
          },
        }),
      };
    },
    dispatchEvent(event) {
      if (event.type === "mousemove") state.observed.push(["move", event.clientX, event.clientY]);
      if (event.type === "mouseup") {
        state.drags++;
        const moved = event.clientX - state.startX;
        state.observed.push(["up", moved]);
        container.classList.values.clear();
        const rejected = alwaysReject || (rejectFirst && state.drags === 1);
        container.classList.values.add(rejected ? "sliderContainer_fail" : "sliderContainer_success");
      }
      return true;
    },
  };
  class MouseEvent {
    constructor(type, init) {
      this.type = type;
      Object.assign(this, init);
    }
  }
  class FakeDate extends Date {}
  FakeDate.now = () => 1_000_000 + state.elapsed;
  const context = {
    Math,
    Date: FakeDate,
    JSON,
    Promise,
    Object,
    Number,
    String,
    Array,
    Uint8ClampedArray,
    Uint8Array,
    Float32Array,
    Int32Array,
    console,
    location: { origin: ORIGIN, pathname: "/authserver/login" },
    window: {},
    document,
    MouseEvent,
    setTimeout: (callback, milliseconds) => {
      state.elapsed += milliseconds;
      Promise.resolve().then(callback);
    },
  };
  return { context, solution, state, container };
}

async function runPage(options = {}, harness = pageHarness(options)) {
  const source = sliderSolveCall({
    waitMs: options.waitMs ?? 0,
    attempts: options.attempts ?? 1,
  });
  const value = await vm.runInNewContext(source, harness.context);
  return { value, ...harness };
}

test("page driver drags the official handle by the matched distance", async () => {
  const { value, solution, state } = await runPage({});
  assert.equal(value.status, "solved");
  assert.equal(value.distance, solution.distance);
  assert.equal(state.drags, 1);
  assert.equal(state.observed.at(-1)[1], solution.distance, "the plugin sees the exact moveLength");
  assert.ok(
    state.elapsed >= 2000,
    "the drag stays on the school's multi-second timing instead of submitting instantly",
  );
  assert.ok(state.observed.some(([kind, x]) => kind === "move" && x > 40));
  assert.ok(state.observed.filter(([kind]) => kind === "move").length >= 20);
});

test("the first rejection returns control even when a caller requested retries", async () => {
  const { value, state } = await runPage({ rejectFirst: true, attempts: 2 });
  assert.equal(value.status, "rejected");
  assert.equal(value.attempts, 1);
  assert.equal(state.drags, 1);
});

test("page driver reports a rejected puzzle without inventing success", async () => {
  const { value, state } = await runPage({ alwaysReject: true, attempts: 1 });
  assert.equal(value.status, "rejected");
  assert.equal(value.attempts, 1);
  assert.equal(state.drags, 1);
});

test("no visible challenge is reported as absent instead of an error", async () => {
  const { value, state } = await runPage({ overlay: false });
  assert.equal(value.status, "absent");
  assert.equal(state.drags, 0);
});

test("a committed navigation out of the login page is not treated as a challenge", async () => {
  const harness = pageHarness({});
  harness.context.location.pathname = "/personalInfo/personCenter/index.html";
  const value = await vm.runInNewContext(sliderSolveCall({ waitMs: 1000, attempts: 2 }), harness.context);
  assert.equal(value.status, "absent");
  assert.equal(harness.state.drags, 0);
});

test("a visible password error stops waiting for a slider after the grace window", async () => {
  const { value, state } = await runPage({ overlay: false, errorTip: true, waitMs: 5000 });
  assert.equal(value.status, "absent");
  assert.equal(state.drags, 0);
  assert.ok(state.elapsed >= 1000 && state.elapsed < 5000, "no full wait window after a rejected login");
});

test("the page driver refuses to run outside the IDS origin", async () => {
  const harness = pageHarness({});
  harness.context.location.origin = "https://outside.example";
  const source = sliderSolveCall({ waitMs: 0, attempts: 1 });
  await assert.rejects(vm.runInNewContext(source, harness.context), /xidian_captcha_origin_invalid/);
});

test("the serialized page call embeds the solver and no module-scope helper", () => {
  const source = sliderSolveCall({ waitMs: 100, attempts: 1 });
  assert.ok(source.includes("solveSliderPixels"));
  assert.ok(!source.includes("openSliderCaptcha.htl"));
  assert.equal(typeof solveSliderPage, "function");
  // Function.prototype.toString is what the SDK ships to the document.
  assert.ok(!solveSliderPage.toString().includes("sliderSolvePixels("));
  assert.ok(!solveSliderPage.toString().includes("MAX_DRAG"));
});
