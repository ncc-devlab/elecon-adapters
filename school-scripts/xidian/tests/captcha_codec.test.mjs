// Generated gradient images only; the codec never sees school traffic.
import assert from "node:assert/strict";
import test from "node:test";
import { base64Decode, base64Encode, decodeJpegGray, decodePngAlpha } from "../src/captcha_codec.js";
import { BACKGROUND, PIECE } from "./fixtures/http_login.fixture.mjs";

test("a generated baseline JPEG decodes to its luma plane", () => {
  const jpeg = decodeJpegGray(BACKGROUND);
  assert.equal(jpeg.width, 590);
  assert.equal(jpeg.height, 360);
  assert.equal(jpeg.gray.length, 590 * 360);
  let minimum = 255;
  let maximum = 0;
  for (const value of jpeg.gray) {
    minimum = Math.min(minimum, value);
    maximum = Math.max(maximum, value);
  }
  assert.ok(maximum - minimum > 80, "the synthetic background keeps visible edges");
});

test("a generated PNG decodes its alpha bounding box", () => {
  const png = decodePngAlpha(PIECE);
  assert.equal(png.width, 93);
  assert.equal(png.height, 360);
  assert.equal(png.alpha.length, 93 * 360);
  let minX = png.width;
  let minY = png.height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < png.height; y++) {
    for (let x = 0; x < png.width; x++) {
      if (png.alpha[y * png.width + x] <= 200) continue;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }
  assert.deepEqual([minX, minY, maxX, maxY], [1, 128, 90, 241]);
});

test("standard base64 round-trips bytes", () => {
  const bytes = Uint8Array.from([0, 1, 2, 250, 251, 252, 253, 254, 255]);
  assert.equal(base64Encode(bytes), "AAEC+vv8/f7/");
  assert.deepEqual([...base64Decode(base64Encode(bytes))], [...bytes]);
  assert.throws(() => base64Decode("not base64!"), /xidian_captcha_image_invalid/);
});

test("truncated or unsupported images fail with stable local codes", () => {
  assert.throws(() => decodeJpegGray(BACKGROUND.subarray(0, 100)), /xidian_captcha_/);
  assert.throws(() => decodePngAlpha(PIECE.subarray(0, 40)), /xidian_captcha_/);
  assert.throws(() => decodePngAlpha(Uint8Array.from(PIECE).fill(0, 12, 20)), /xidian_captcha_/);
});
