// 🔒 Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0
// ADR-034 §3/§5: the IDS slider images arrive as bytes. This module decodes only
// what the local matcher needs: JPEG luma and PNG alpha. It is a bounded,
// dependency-free codec subset (baseline sequential JPEG, non-interlaced PNG),
// not a general image library, and it never evaluates target content.

function codecError(code) {
  const error = new Error(code);
  error.code = code;
  return error;
}

const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** Strict standard-base64 decode; the school's JSON never uses the URL alphabet. */
export function base64Decode(text) {
  if (typeof text !== "string" || text.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(text))
    throw codecError("xidian_captcha_image_invalid");
  const padding = text.endsWith("==") ? 2 : text.endsWith("=") ? 1 : 0;
  const output = new Uint8Array((text.length / 4) * 3 - padding);
  let written = 0;
  for (let offset = 0; offset < text.length; offset += 4) {
    const value =
      (BASE64.indexOf(text[offset]) << 18) |
      (BASE64.indexOf(text[offset + 1]) << 12) |
      ((text[offset + 2] === "=" ? 0 : BASE64.indexOf(text[offset + 2])) << 6) |
      (text[offset + 3] === "=" ? 0 : BASE64.indexOf(text[offset + 3]));
    output[written++] = (value >> 16) & 255;
    if (written < output.length) output[written++] = (value >> 8) & 255;
    if (written < output.length) output[written++] = value & 255;
  }
  return output;
}

export function base64Encode(bytes) {
  let text = "";
  for (let offset = 0; offset < bytes.length; offset += 3) {
    const a = bytes[offset];
    const b = offset + 1 < bytes.length ? bytes[offset + 1] : 0;
    const c = offset + 2 < bytes.length ? bytes[offset + 2] : 0;
    const value = (a << 16) | (b << 8) | c;
    text +=
      BASE64[(value >> 18) & 63] +
      BASE64[(value >> 12) & 63] +
      (offset + 1 < bytes.length ? BASE64[(value >> 6) & 63] : "=") +
      (offset + 2 < bytes.length ? BASE64[value & 63] : "=");
  }
  return text;
}

/* ------------------------------------------------------------------ */
/* DEFLATE / zlib (RFC 1951/1950), used by the PNG piece strip.       */
/* ------------------------------------------------------------------ */

const LENGTH_BASE = [
  3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195,
  227, 258,
];
const LENGTH_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DISTANCE_BASE = [
  1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097,
  6145, 8193, 12289, 16385, 24577,
];
const DISTANCE_EXTRA = [
  0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13,
];
const CODE_LENGTH_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

function bitReader(bytes, start) {
  let position = start;
  let buffer = 0;
  let count = 0;
  return {
    bits(size) {
      while (count < size) {
        if (position >= bytes.length) throw codecError("xidian_captcha_image_truncated");
        buffer |= bytes[position++] << count;
        count += 8;
      }
      const value = buffer & ((1 << size) - 1);
      buffer >>>= size;
      count -= size;
      return value;
    },
    align() {
      buffer = 0;
      count = 0;
    },
  };
}

function huffmanTree(lengths) {
  const counts = new Uint16Array(16);
  for (const length of lengths) counts[length]++;
  counts[0] = 0;
  let total = 0;
  for (let length = 1; length <= 15; length++) total += counts[length];
  const offsets = new Uint16Array(16);
  for (let length = 1; length < 15; length++) offsets[length + 1] = offsets[length] + counts[length];
  const symbols = new Uint16Array(total);
  for (let symbol = 0; symbol < lengths.length; symbol++) {
    if (lengths[symbol]) symbols[offsets[lengths[symbol]]++] = symbol;
  }
  return { counts, symbols };
}

function huffmanSymbol(reader, tree) {
  let code = 0;
  let first = 0;
  let index = 0;
  for (let length = 1; length <= 15; length++) {
    code |= reader.bits(1);
    const count = tree.counts[length];
    if (code - count < first) return tree.symbols[index + (code - first)];
    index += count;
    first = (first + count) << 1;
    code <<= 1;
  }
  throw codecError("xidian_captcha_image_invalid");
}

function inflateCodes(reader, literalTree, distanceTree, output) {
  for (;;) {
    const symbol = huffmanSymbol(reader, literalTree);
    if (symbol < 256) {
      output.push(symbol);
      continue;
    }
    if (symbol === 256) return;
    const index = symbol - 257;
    if (index >= LENGTH_BASE.length) throw codecError("xidian_captcha_image_invalid");
    const length = LENGTH_BASE[index] + reader.bits(LENGTH_EXTRA[index]);
    const distanceIndex = huffmanSymbol(reader, distanceTree);
    if (distanceIndex >= DISTANCE_BASE.length) throw codecError("xidian_captcha_image_invalid");
    const distance = DISTANCE_BASE[distanceIndex] + reader.bits(DISTANCE_EXTRA[distanceIndex]);
    if (distance > output.length) throw codecError("xidian_captcha_image_invalid");
    for (let copy = 0; copy < length; copy++) output.push(output[output.length - distance]);
  }
}

const FIXED_LITERAL = huffmanTree([
  ...Array.from({ length: 144 }, () => 8),
  ...Array.from({ length: 112 }, () => 9),
  ...Array.from({ length: 24 }, () => 7),
  ...Array.from({ length: 8 }, () => 8),
]);
const FIXED_DISTANCE = huffmanTree(Array.from({ length: 30 }, () => 5));

/** Inflate a zlib stream (2-byte header, deflate blocks, Adler-32 trailer). */
function inflate(bytes) {
  if (bytes.length < 6) throw codecError("xidian_captcha_image_invalid");
  if ((bytes[0] & 15) !== 8 || bytes[0] >> 4 > 7 || ((bytes[0] << 8) | bytes[1]) % 31 !== 0)
    throw codecError("xidian_captcha_image_invalid");
  const reader = bitReader(bytes, 2);
  const output = [];
  for (;;) {
    const final = reader.bits(1);
    const type = reader.bits(2);
    if (type === 0) {
      reader.align();
      const length = reader.bits(16);
      if ((length ^ 0xffff) !== reader.bits(16)) throw codecError("xidian_captcha_image_invalid");
      for (let index = 0; index < length; index++) output.push(reader.bits(8));
    } else if (type === 1) {
      inflateCodes(reader, FIXED_LITERAL, FIXED_DISTANCE, output);
    } else if (type === 2) {
      const literals = reader.bits(5) + 257;
      const distances = reader.bits(5) + 1;
      const codeLengths = reader.bits(4) + 4;
      if (literals > 286 || distances > 30) throw codecError("xidian_captcha_image_invalid");
      const lengths = new Array(19).fill(0);
      for (let index = 0; index < codeLengths; index++) lengths[CODE_LENGTH_ORDER[index]] = reader.bits(3);
      const lengthTree = huffmanTree(lengths);
      const table = [];
      while (table.length < literals + distances) {
        const symbol = huffmanSymbol(reader, lengthTree);
        if (symbol < 16) {
          table.push(symbol);
          continue;
        }
        let repeat;
        let value = 0;
        if (symbol === 16) {
          if (!table.length) throw codecError("xidian_captcha_image_invalid");
          value = table[table.length - 1];
          repeat = 3 + reader.bits(2);
        } else if (symbol === 17) repeat = 3 + reader.bits(3);
        else if (symbol === 18) repeat = 11 + reader.bits(7);
        else throw codecError("xidian_captcha_image_invalid");
        if (table.length + repeat > literals + distances) throw codecError("xidian_captcha_image_invalid");
        for (let index = 0; index < repeat; index++) table.push(value);
      }
      inflateCodes(reader, huffmanTree(table.slice(0, literals)), huffmanTree(table.slice(literals)), output);
    } else {
      throw codecError("xidian_captcha_image_invalid");
    }
    if (final) break;
  }
  return Uint8Array.from(output);
}

/* ------------------------------------------------------------------ */
/* PNG: only the 8-bit, non-interlaced alpha channel is consumed.     */
/* ------------------------------------------------------------------ */

function readUint32(bytes, offset) {
  return (
    ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0
  );
}

function paeth(a, b, c) {
  const estimate = a + b - c;
  const da = Math.abs(estimate - a);
  const db = Math.abs(estimate - b);
  const dc = Math.abs(estimate - c);
  return da <= db && da <= dc ? a : db <= dc ? b : c;
}

/** Decode the alpha plane of the school's piece strip. */
export function decodePngAlpha(bytes) {
  if (bytes.length < 33 || ![137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => bytes[index] === value))
    throw codecError("xidian_captcha_image_invalid");
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  const chunks = [];
  for (let offset = 8; offset + 12 <= bytes.length; ) {
    const length = readUint32(bytes, offset);
    if (offset + 12 + length > bytes.length) throw codecError("xidian_captcha_image_invalid");
    const type = String.fromCharCode(
      bytes[offset + 4],
      bytes[offset + 5],
      bytes[offset + 6],
      bytes[offset + 7],
    );
    const data = bytes.subarray(offset + 8, offset + 8 + length);
    if (type === "IHDR") {
      if (length !== 13) throw codecError("xidian_captcha_image_invalid");
      width = readUint32(data, 0);
      height = readUint32(data, 4);
      bitDepth = data[8];
      colorType = data[9];
      if (data[10] !== 0 || data[11] !== 0) throw codecError("xidian_captcha_image_invalid");
      interlace = data[12];
    } else if (type === "IDAT") {
      chunks.push(data);
    } else if (type === "IEND") {
      break;
    }
    offset += 12 + length;
  }
  if (!width || !height || bitDepth !== 8 || interlace !== 0 || ![4, 6].includes(colorType) || !chunks.length)
    throw codecError("xidian_captcha_piece_unsupported");
  const compressed = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.length, 0));
  let written = 0;
  for (const chunk of chunks) {
    compressed.set(chunk, written);
    written += chunk.length;
  }
  const raw = inflate(compressed);
  const bytesPerPixel = colorType === 6 ? 4 : 2;
  const stride = width * bytesPerPixel;
  if (raw.length < height * (stride + 1)) throw codecError("xidian_captcha_image_invalid");
  const alpha = new Uint8Array(width * height);
  let previous = new Uint8Array(stride);
  let line = new Uint8Array(stride);
  let offset = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[offset++];
    if (filter > 4) throw codecError("xidian_captcha_image_invalid");
    for (let index = 0; index < stride; index++) {
      const value = raw[offset++];
      const left = index >= bytesPerPixel ? line[index - bytesPerPixel] : 0;
      const up = previous[index];
      const upLeft = index >= bytesPerPixel ? previous[index - bytesPerPixel] : 0;
      line[index] =
        filter === 0
          ? value
          : filter === 1
            ? (value + left) & 255
            : filter === 2
              ? (value + up) & 255
              : filter === 3
                ? (value + ((left + up) >> 1)) & 255
                : (value + paeth(left, up, upLeft)) & 255;
    }
    for (let x = 0; x < width; x++) alpha[y * width + x] = line[x * bytesPerPixel + bytesPerPixel - 1];
    [previous, line] = [line, previous];
  }
  return { width, height, alpha };
}

/* ------------------------------------------------------------------ */
/* JPEG: baseline sequential, Huffman, 8-bit; luma only.              */
/* ------------------------------------------------------------------ */

const ZIGZAG = [
  0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7,
  14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46,
  53, 60, 61, 54, 47, 55, 62, 63,
];

const COSINE = Array.from({ length: 8 }, (_, x) =>
  Float64Array.from({ length: 8 }, (_, u) => Math.cos(((2 * x + 1) * u * Math.PI) / 16)),
);
const SCALE = Float64Array.from({ length: 8 }, (_, index) => (index === 0 ? 1 / Math.SQRT2 : 1));

function jpegBitReader(bytes, start) {
  let position = start;
  let buffer = 0;
  let count = 0;
  const nextByte = () => {
    if (position >= bytes.length) throw codecError("xidian_captcha_image_truncated");
    const value = bytes[position++];
    if (value !== 0xff) return value;
    const stuffed = bytes[position++];
    if (stuffed === 0x00) return 0xff;
    throw codecError("xidian_captcha_image_truncated");
  };
  return {
    bit() {
      if (!count) {
        buffer = nextByte();
        count = 8;
      }
      count--;
      return (buffer >> count) & 1;
    },
    bits(size) {
      let value = 0;
      for (let index = 0; index < size; index++) value = (value << 1) | this.bit();
      return value;
    },
  };
}

function jpegExtend(value, size) {
  return value < 1 << (size - 1) ? value - (1 << size) + 1 : value;
}

function jpegHuffman(counts, symbols) {
  const firstCode = new Uint16Array(17);
  const firstIndex = new Uint16Array(17);
  let code = 0;
  let index = 0;
  for (let length = 1; length <= 16; length++) {
    firstCode[length] = code;
    firstIndex[length] = index;
    code = (code + counts[length]) << 1;
    index += counts[length];
  }
  return { counts, symbols, firstCode, firstIndex };
}

function jpegSymbol(reader, table) {
  let code = 0;
  for (let length = 1; length <= 16; length++) {
    code = (code << 1) | reader.bit();
    const count = table.counts[length];
    if (code - table.firstCode[length] < count)
      return table.symbols[table.firstIndex[length] + code - table.firstCode[length]];
  }
  throw codecError("xidian_captcha_image_invalid");
}

function readHuffmanTable(segment, offset) {
  if (offset + 16 > segment.length) throw codecError("xidian_captcha_image_invalid");
  const counts = new Uint8Array(17);
  for (let index = 1; index <= 16; index++) counts[index] = segment[offset + index - 1];
  let total = 0;
  for (let index = 1; index <= 16; index++) total += counts[index];
  const symbols = new Uint8Array(total);
  const start = offset + 16;
  if (start + total > segment.length) throw codecError("xidian_captcha_image_invalid");
  symbols.set(segment.subarray(start, start + total));
  return { table: jpegHuffman(counts, symbols), size: 16 + total };
}

/** Decode the luma plane of a baseline JPEG; chroma is parsed only to advance. */
export function decodeJpegGray(bytes) {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8)
    throw codecError("xidian_captcha_image_invalid");
  const quant = [];
  const huffman = [];
  let frame = null;
  let restartInterval = 0;
  let offset = 2;
  for (;;) {
    while (offset < bytes.length && bytes[offset] !== 0xff) offset++;
    if (offset + 1 >= bytes.length) throw codecError("xidian_captcha_image_truncated");
    let marker = bytes[offset + 1];
    offset += 2;
    while (marker === 0xff) {
      if (offset >= bytes.length) throw codecError("xidian_captcha_image_truncated");
      marker = bytes[offset++];
    }
    if (marker === 0xd9) throw codecError("xidian_captcha_image_invalid");
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 1 >= bytes.length) throw codecError("xidian_captcha_image_truncated");
    const length = (bytes[offset] << 8) | bytes[offset + 1];
    if (length < 2 || offset + length > bytes.length) throw codecError("xidian_captcha_image_truncated");
    const segment = bytes.subarray(offset + 2, offset + length);
    if (marker === 0xdb) {
      for (let position = 0; position < segment.length; ) {
        const precision = segment[position] >> 4;
        const id = segment[position] & 15;
        position++;
        if (precision > 1 || id > 3) throw codecError("xidian_captcha_image_invalid");
        const table = new Uint16Array(64);
        for (let index = 0; index < 64; index++) {
          table[index] = precision ? (segment[position] << 8) | segment[position + 1] : segment[position];
          position += precision ? 2 : 1;
        }
        quant[id] = table;
      }
    } else if (marker === 0xc4) {
      for (let position = 0; position < segment.length; ) {
        const key = segment[position++];
        const { table, size } = readHuffmanTable(segment, position);
        huffman[key] = table;
        position += size;
      }
    } else if (marker === 0xc0) {
      if (frame) throw codecError("xidian_captcha_image_invalid");
      if (segment[0] !== 8) throw codecError("xidian_captcha_jpeg_unsupported");
      const height = (segment[1] << 8) | segment[2];
      const width = (segment[3] << 8) | segment[4];
      const count = segment[5];
      const components = [];
      for (let index = 0; index < count; index++) {
        const base = 6 + index * 3;
        const h = segment[base + 1] >> 4;
        const v = segment[base + 1] & 15;
        if (!h || !v || h > 4 || v > 4) throw codecError("xidian_captcha_image_invalid");
        components.push({ id: segment[base], h, v, tq: segment[base + 2] });
      }
      if (!width || !height || count < 1 || count > 4) throw codecError("xidian_captcha_image_invalid");
      frame = { width, height, components };
    } else if (marker === 0xc2) {
      throw codecError("xidian_captcha_jpeg_unsupported");
    } else if (marker === 0xdd) {
      if (length < 4) throw codecError("xidian_captcha_image_invalid");
      restartInterval = (segment[0] << 8) | segment[1];
      if (restartInterval) throw codecError("xidian_captcha_jpeg_unsupported");
    } else if (marker === 0xda) {
      if (!frame) throw codecError("xidian_captcha_image_invalid");
      return decodeScan(bytes, offset + length, frame, segment, quant, huffman);
    }
    offset += length;
  }
}

function decodeScan(bytes, dataOffset, frame, segment, quant, huffman) {
  const count = segment[0];
  if (!count || count > frame.components.length) throw codecError("xidian_captcha_image_invalid");
  const scans = [];
  for (let index = 0; index < count; index++) {
    const id = segment[1 + index * 2];
    const component = frame.components.find((entry) => entry.id === id);
    if (!component) throw codecError("xidian_captcha_image_invalid");
    const selector = segment[2 + index * 2];
    const dc = huffman[selector >> 4];
    const ac = huffman[0x10 + (selector & 15)];
    if (!dc || !ac || !quant[component.tq]) throw codecError("xidian_captcha_image_invalid");
    scans.push({ component, dc, ac, quant: quant[component.tq] });
  }
  if (segment[1 + count * 2] !== 0 || segment[2 + count * 2] !== 63)
    throw codecError("xidian_captcha_jpeg_unsupported");
  let maxH = 1;
  let maxV = 1;
  for (const component of frame.components) {
    maxH = Math.max(maxH, component.h);
    maxV = Math.max(maxV, component.v);
  }
  const luma = scans.reduce((best, entry) =>
    entry.component.h * entry.component.v > best.component.h * best.component.v ? entry : best,
  );
  if (luma.component.h !== maxH || luma.component.v !== maxV)
    throw codecError("xidian_captcha_jpeg_unsupported");
  const mcusX = Math.ceil(frame.width / (8 * maxH));
  const mcusY = Math.ceil(frame.height / (8 * maxV));
  const planeWidth = mcusX * 8 * luma.component.h;
  const planeHeight = mcusY * 8 * luma.component.v;
  const plane = new Uint8Array(planeWidth * planeHeight);
  const reader = jpegBitReader(bytes, dataOffset);
  const predictors = new Map(scans.map((entry) => [entry, 0]));
  const coefficients = new Float64Array(64);
  const temporary = new Float64Array(64);
  for (let mcuY = 0; mcuY < mcusY; mcuY++) {
    for (let mcuX = 0; mcuX < mcusX; mcuX++) {
      for (const scan of scans) {
        const { component } = scan;
        for (let blockY = 0; blockY < component.v; blockY++) {
          for (let blockX = 0; blockX < component.h; blockX++) {
            coefficients.fill(0);
            const dcSize = jpegSymbol(reader, scan.dc);
            if (dcSize > 16) throw codecError("xidian_captcha_image_invalid");
            const difference = dcSize ? jpegExtend(reader.bits(dcSize), dcSize) : 0;
            const predictor = predictors.get(scan) + difference;
            predictors.set(scan, predictor);
            coefficients[0] = predictor * scan.quant[0];
            for (let index = 1; index < 64; ) {
              const symbol = jpegSymbol(reader, scan.ac);
              const run = symbol >> 4;
              const size = symbol & 15;
              if (!size) {
                if (run === 15) {
                  index += 16;
                  continue;
                }
                break;
              }
              index += run;
              if (index > 63) throw codecError("xidian_captcha_image_invalid");
              coefficients[ZIGZAG[index]] = jpegExtend(reader.bits(size), size) * scan.quant[index];
              index++;
            }
            if (scan === luma) {
              idct(
                coefficients,
                temporary,
                plane,
                planeWidth,
                (mcuX * component.h + blockX) * 8,
                (mcuY * component.v + blockY) * 8,
              );
            }
          }
        }
      }
    }
  }
  if (planeWidth < frame.width || planeHeight < frame.height)
    throw codecError("xidian_captcha_image_invalid");
  const gray = new Uint8Array(frame.width * frame.height);
  for (let y = 0; y < frame.height; y++)
    gray.set(plane.subarray(y * planeWidth, y * planeWidth + frame.width), y * frame.width);
  return { width: frame.width, height: frame.height, gray };
}

function idct(coefficients, temporary, plane, stride, originX, originY) {
  for (let v = 0; v < 8; v++) {
    for (let x = 0; x < 8; x++) {
      let sum = 0;
      for (let u = 0; u < 8; u++) {
        const value = coefficients[v * 8 + u];
        if (value) sum += value * COSINE[x][u] * SCALE[u];
      }
      temporary[v * 8 + x] = sum;
    }
  }
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      let sum = 0;
      for (let v = 0; v < 8; v++) sum += temporary[v * 8 + x] * COSINE[y][v] * SCALE[v];
      const value = Math.round(sum / 4 + 128);
      plane[(originY + y) * stride + originX + x] = value < 0 ? 0 : value > 255 ? 255 : value;
    }
  }
}
