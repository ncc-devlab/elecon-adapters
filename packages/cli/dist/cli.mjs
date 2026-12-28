#!/usr/bin/env node
var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __esm = (fn, res, err) => function __init() {
  if (err) throw err[0];
  try {
    return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
  } catch (e) {
    throw err = [e], e;
  }
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// tools/src/script/asset-paths.ts
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
function findPackagedAssetsDir() {
  const override = process.env.ELECON_CLI_ASSETS_DIR;
  if (override && existsSync(join(resolve(override), "contract", "script-capabilities.json"))) {
    return resolve(override);
  }
  const candidates = [resolve(moduleDir, "../assets"), resolve(moduleDir, "../../assets")];
  for (const dir of candidates) {
    if (existsSync(join(dir, "contract", "script-capabilities.json"))) {
      return dir;
    }
  }
  return null;
}
function resolveContractDir() {
  if (packagedAssetsDir) return join(packagedAssetsDir, "contract");
  return join(monorepoRoot, "contract");
}
function resolveContractPath(...segments) {
  return join(resolveContractDir(), ...segments);
}
function resolveStdlibDir() {
  if (packagedAssetsDir) return join(packagedAssetsDir, "stdlib");
  return join(monorepoRoot, "client", "assets", "stdlib");
}
function resolveStdlibModulePath(name) {
  return join(resolveStdlibDir(), `${name}.bundle.js`);
}
function resolveSdkDir() {
  if (!isCoreMonorepo) {
    try {
      const resolvedUrl = import.meta.resolve("@elecon/sdk");
      if (resolvedUrl.startsWith("file:")) {
        return dirname(fileURLToPath(resolvedUrl));
      }
    } catch {
    }
    if (packagedAssetsDir && existsSync(join(packagedAssetsDir, "sdk", "index.js"))) {
      return join(packagedAssetsDir, "sdk");
    }
  }
  return join(monorepoRoot, "contract", "script-sdk");
}
function resolveSdkPath(...segments) {
  return join(resolveSdkDir(), ...segments);
}
var moduleDir, packagedAssetsDir, monorepoRoot, isCoreMonorepo, coreMonorepoRoot;
var init_asset_paths = __esm({
  "tools/src/script/asset-paths.ts"() {
    "use strict";
    moduleDir = dirname(fileURLToPath(import.meta.url));
    packagedAssetsDir = findPackagedAssetsDir();
    monorepoRoot = resolve(moduleDir, "../../..");
    isCoreMonorepo = packagedAssetsDir === null && existsSync(join(monorepoRoot, "contract", "script-capabilities.json"));
    coreMonorepoRoot = isCoreMonorepo ? monorepoRoot : null;
  }
});

// tools/src/script/capability-policy.ts
import { readFileSync as readFileSync2 } from "node:fs";
var capabilityPolicy, sideEffectScriptCapabilities;
var init_capability_policy = __esm({
  "tools/src/script/capability-policy.ts"() {
    "use strict";
    init_asset_paths();
    capabilityPolicy = JSON.parse(readFileSync2(resolveContractPath("script-capabilities.json"), "utf8"));
    sideEffectScriptCapabilities = new Set(
      Object.entries(capabilityPolicy).filter(([, policy]) => policy.sideEffect).map(([id]) => id)
    );
  }
});

// tools/src/script/network.ts
import { isIP } from "node:net";
function invalid(code) {
  throw new Error(code);
}
function isValidDnsHost(host, maxLength = 253) {
  return host.length > 0 && host.length <= maxLength && !host.endsWith(".") && !/^[0-9.]+$/.test(host) && !/(^|\.)0x[0-9a-f]+($|\.)/i.test(host) && host.split(".").every((label) => DNS_LABEL.test(label));
}
function isAcademicOriginHost(host) {
  const normalized = host.startsWith("*.") ? host.slice(2).toLowerCase() : host.toLowerCase();
  if (isIP(normalized) !== 0 || !isValidDnsHost(normalized)) return false;
  const labels = normalized.split(".");
  if (labels.length >= 2 && labels.at(-1) === "edu") return true;
  if (labels.length >= 3 && /^[a-z]{2}$/.test(labels.at(-1)) && (labels.at(-2) === "edu" || labels.at(-2) === "ac")) {
    return true;
  }
  return false;
}
function parseScriptOriginRule(raw, options) {
  const allowWildcards = options?.allowWildcards ?? true;
  const match = /^(https?):\/\/(\[[^\]]+\]|(?:\*\.)?[^:/?#]+)(?::([0-9]+))?\/?$/.exec(raw);
  if (!match) invalid("script_package_origin_invalid");
  const scheme = match[1];
  const rawHost = match[2];
  const defaultPort = scheme === "https" ? 443 : 80;
  const parsedPort = match[3] === void 0 ? defaultPort : Number(match[3]);
  if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
    invalid("script_package_origin_invalid");
  }
  const port = parsedPort === defaultPort ? null : parsedPort;
  const wildcard = rawHost.startsWith("*.");
  if (wildcard) {
    if (!allowWildcards) invalid("script_package_origin_invalid");
    const base = rawHost.slice(2).toLowerCase();
    if (base.startsWith("[") || isIP(base) !== 0 || !isValidDnsHost(base, 251)) {
      invalid("script_package_origin_invalid");
    }
    const labels = base.split(".");
    if (labels.length < 2 || labels.length === 2 && /^[a-z]{2}$/.test(labels[1]) && SECOND_LEVEL_REGISTRY_LABELS.has(labels[0])) {
      invalid("script_package_origin_invalid");
    }
    return {
      scheme,
      host: base,
      port,
      wildcard: true,
      origin: `${scheme}://*.${base}${port === null ? "" : `:${port}`}`
    };
  }
  const bracketed = rawHost.startsWith("[");
  const candidate = bracketed ? rawHost.slice(1, -1) : rawHost.toLowerCase();
  const family = isIP(candidate);
  if (bracketed) {
    if (family !== 6) invalid("script_package_origin_invalid");
  } else if (family !== 4 && !isValidDnsHost(candidate)) {
    invalid("script_package_origin_invalid");
  }
  let parsedUrl;
  try {
    parsedUrl = new URL(`${scheme}://${rawHost}${port === null ? "" : `:${port}`}`);
  } catch {
    invalid("script_package_origin_invalid");
  }
  const canonicalHost = parsedUrl.hostname.startsWith("[") ? parsedUrl.hostname.slice(1, -1) : parsedUrl.hostname;
  return {
    scheme,
    host: canonicalHost,
    port,
    wildcard: false,
    origin: parsedUrl.origin
  };
}
function scriptNetworkAllowsUrl(network, targetUrl) {
  let rule;
  try {
    const parsed = new URL(targetUrl);
    if (parsed.username || parsed.password) return false;
    rule = parseScriptOriginRule(parsed.origin, { allowWildcards: false });
  } catch {
    return false;
  }
  const targetIsIp = isIP(rule.host) !== 0;
  const targetLabels = targetIsIp ? [] : rule.host.split(".");
  for (const raw of network.origins) {
    const entry = parseScriptOriginRule(raw);
    if (entry.scheme !== rule.scheme || entry.port !== rule.port) continue;
    if (!entry.wildcard) {
      if (entry.host === rule.host) return true;
      continue;
    }
    if (targetIsIp) continue;
    const baseLabels = entry.host.split(".");
    if (targetLabels.length > baseLabels.length && baseLabels.every((label, i) => targetLabels[targetLabels.length - baseLabels.length + i] === label)) {
      return true;
    }
  }
  return false;
}
function parseScriptTlsEndpointRule(raw) {
  const match = /^tls:\/\/(\[[^\]]+\]|(?:\*\.)?[^:/?#]+):([0-9]+)$/.exec(raw);
  if (!match) invalid("script_package_tunnel_endpoint_invalid");
  const rawHost = match[1];
  const rawPort = match[2];
  const parsedPort = Number(rawPort);
  if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535 || String(parsedPort) !== rawPort) {
    invalid("script_package_tunnel_endpoint_invalid");
  }
  const wildcard = rawHost.startsWith("*.");
  if (wildcard) {
    const base = rawHost.slice(2).toLowerCase();
    if (base.startsWith("[") || isIP(base) !== 0 || !isValidDnsHost(base, 251)) {
      invalid("script_package_tunnel_endpoint_invalid");
    }
    const labels = base.split(".");
    if (labels.length < 2 || labels.length === 2 && /^[a-z]{2}$/.test(labels[1]) && SECOND_LEVEL_REGISTRY_LABELS.has(labels[0])) {
      invalid("script_package_tunnel_endpoint_invalid");
    }
    return {
      host: base,
      port: parsedPort,
      wildcard: true,
      endpoint: `tls://*.${base}:${parsedPort}`
    };
  }
  const bracketed = rawHost.startsWith("[");
  const candidate = bracketed ? rawHost.slice(1, -1) : rawHost.toLowerCase();
  const family = isIP(candidate);
  if (bracketed) {
    if (family !== 6) invalid("script_package_tunnel_endpoint_invalid");
  } else if (family !== 4 && !isValidDnsHost(candidate)) {
    invalid("script_package_tunnel_endpoint_invalid");
  }
  let parsedUrl;
  try {
    parsedUrl = new URL(`https://${rawHost}:${parsedPort}`);
  } catch {
    invalid("script_package_tunnel_endpoint_invalid");
  }
  const canonicalHost = parsedUrl.hostname.startsWith("[") ? parsedUrl.hostname.slice(1, -1) : parsedUrl.hostname;
  const formattedHost = family === 6 ? `[${canonicalHost}]` : canonicalHost;
  return {
    host: canonicalHost,
    port: parsedPort,
    wildcard: false,
    endpoint: `tls://${formattedHost}:${parsedPort}`
  };
}
function validateScriptTlsPolicy(policy) {
  const cas = policy.pinnedCaAssets;
  const pins = policy.pinnedSha256;
  const hasCas = Array.isArray(cas) && cas.length > 0;
  const hasPins = Array.isArray(pins) && pins.length > 0;
  if (!hasCas && !hasPins) invalid("script_package_tls_policy_invalid");
  if (cas !== void 0) {
    if (!Array.isArray(cas) || cas.length < 1 || cas.length > 4) invalid("script_package_tls_policy_invalid");
    const seen = /* @__PURE__ */ new Set();
    for (const path of cas) {
      if (typeof path !== "string" || !TLS_CA_ASSET_PATTERN.test(path) || seen.has(path)) {
        invalid("script_package_tls_policy_invalid");
      }
      seen.add(path);
    }
  }
  if (pins !== void 0) {
    if (!Array.isArray(pins) || pins.length < 1 || pins.length > 8)
      invalid("script_package_tls_policy_invalid");
    const seen = /* @__PURE__ */ new Set();
    for (const hex of pins) {
      if (typeof hex !== "string" || !TLS_SHA256_PATTERN.test(hex) || seen.has(hex)) {
        invalid("script_package_tls_policy_invalid");
      }
      seen.add(hex);
    }
  }
  if (policy.allowExpired !== void 0 && typeof policy.allowExpired !== "boolean") {
    invalid("script_package_tls_policy_invalid");
  }
}
function scriptOriginRuleCoveredBy(network, candidate) {
  if (!candidate.wildcard) {
    return scriptNetworkAllowsUrl(network, candidate.origin);
  }
  const candidateLabels = candidate.host.split(".");
  for (const raw of network.origins) {
    const entry = parseScriptOriginRule(raw);
    if (!entry.wildcard || entry.scheme !== candidate.scheme || entry.port !== candidate.port) continue;
    const baseLabels = entry.host.split(".");
    if (candidateLabels.length >= baseLabels.length && baseLabels.every(
      (label, i) => candidateLabels[candidateLabels.length - baseLabels.length + i] === label
    )) {
      return true;
    }
  }
  return false;
}
function collectNonAcademicOrigins(network, websocketOrigins, tunnels) {
  const result = [];
  for (const raw of network.origins) {
    const rule = parseScriptOriginRule(raw);
    if (!isAcademicOriginHost(rule.host)) result.push(rule.origin);
  }
  for (const raw of websocketOrigins ?? []) {
    const rule = parseScriptOriginRule(raw.replace(/^wss:/, "https:"), { allowWildcards: false });
    if (!isAcademicOriginHost(rule.host)) result.push(rule.origin.replace(/^https:/, "wss:"));
  }
  for (const tunnel of tunnels ?? []) {
    for (const raw of tunnel.endpoints) {
      const rule = parseScriptTlsEndpointRule(raw);
      if (!isAcademicOriginHost(rule.host)) result.push(rule.endpoint);
    }
  }
  return result;
}
function validateScriptNetwork(network, options) {
  const origins = /* @__PURE__ */ new Set();
  for (const raw of network.origins) {
    const rule = parseScriptOriginRule(raw, options);
    if (origins.has(rule.origin)) invalid("script_package_origin_duplicate");
    origins.add(rule.origin);
  }
  for (const raw of network.ipAllow ?? []) {
    const parts = raw.split("/");
    if (parts.length > 2 || raw.trim() !== raw || raw.includes("%")) {
      invalid("script_package_ip_allow_invalid");
    }
    const family = isIP(parts[0]);
    if (family !== 4 && family !== 6) invalid("script_package_ip_allow_invalid");
    if (parts[1] !== void 0 && (!/^(0|[1-9][0-9]*)$/.test(parts[1]) || Number(parts[1]) > (family === 4 ? 32 : 128))) {
      invalid("script_package_ip_allow_invalid");
    }
  }
  if (network.tls !== void 0) {
    if (network.tls.length > 16) invalid("script_package_tls_policy_invalid");
    const seenTlsOrigins = /* @__PURE__ */ new Set();
    for (const rule of network.tls) {
      const parsed = parseScriptOriginRule(rule.origin, options);
      if (parsed.scheme !== "https") invalid("script_package_tls_policy_invalid");
      if (seenTlsOrigins.has(parsed.origin)) invalid("script_package_tls_policy_duplicate");
      seenTlsOrigins.add(parsed.origin);
      if (!scriptOriginRuleCoveredBy(network, parsed)) invalid("script_package_tls_origin_not_allowed");
      validateScriptTlsPolicy(rule);
    }
  }
}
var SECOND_LEVEL_REGISTRY_LABELS, DNS_LABEL, TLS_CA_ASSET_PATTERN, TLS_SHA256_PATTERN;
var init_network = __esm({
  "tools/src/script/network.ts"() {
    "use strict";
    SECOND_LEVEL_REGISTRY_LABELS = /* @__PURE__ */ new Set([
      "edu",
      "ac",
      "com",
      "net",
      "org",
      "gov",
      "mil",
      "co",
      "ne",
      "or",
      "go",
      "sch"
    ]);
    DNS_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
    TLS_CA_ASSET_PATTERN = /^assets\/(?:[A-Za-z0-9._-]+\/)*[A-Za-z0-9._-]+\.(?:pem|crt)$/;
    TLS_SHA256_PATTERN = /^[a-f0-9]{64}$/;
  }
});

// tools/src/script/localization.ts
function object(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function wellFormed(value) {
  for (let i = 0; i < value.length; i++) {
    const unit = value.charCodeAt(i);
    if (unit < 32 && ![9, 10, 13].includes(unit) || unit >= 127 && unit <= 159) return false;
    if (unit >= 55296 && unit <= 56319) {
      if (++i >= value.length || value.charCodeAt(i) < 56320 || value.charCodeAt(i) > 57343) return false;
    } else if (unit >= 56320 && unit <= 57343) return false;
  }
  return true;
}
function validateScriptLocalization(value) {
  const invalid3 = () => {
    throw new Error("script_package_localization_invalid");
  };
  if (!object(value) || Object.keys(value).length !== 2 || !Object.hasOwn(value, "defaultLocale") || !Object.hasOwn(value, "messages") || Buffer.byteLength(JSON.stringify(value), "utf8") > MAX_SCRIPT_LOCALIZATION_BYTES)
    return invalid3();
  const { defaultLocale, messages } = value;
  if (typeof defaultLocale !== "string" || !locale.test(defaultLocale) || !object(messages) || Object.keys(messages).length < 1 || Object.keys(messages).length > 32 || !Object.hasOwn(messages, defaultLocale))
    return invalid3();
  const placeholders = /* @__PURE__ */ new Map();
  for (const [language, dictionary] of Object.entries(messages)) {
    if (!locale.test(language) || !object(dictionary) || Object.keys(dictionary).length < 1 || Object.keys(dictionary).length > 1024)
      return invalid3();
    const names = /* @__PURE__ */ new Map();
    for (const [key, message] of Object.entries(dictionary)) {
      if (!keyPattern.test(key) || typeof message !== "string" || Array.from(message).length > 4096 || !wellFormed(message) || /[{}]/.test(message.replace(placeholder, "")))
        return invalid3();
      names.set(key, new Set([...message.matchAll(placeholder)].map((match) => match[1])));
    }
    placeholders.set(language, names);
  }
  const defaults = placeholders.get(defaultLocale);
  for (const language of placeholders.values()) {
    for (const [key, names] of language) {
      const expected = defaults.get(key);
      if (!expected || expected.size !== names.size || [...names].some((name) => !expected.has(name)))
        return invalid3();
    }
  }
}
var MAX_SCRIPT_LOCALIZATION_BYTES, locale, keyPattern, placeholder;
var init_localization = __esm({
  "tools/src/script/localization.ts"() {
    "use strict";
    MAX_SCRIPT_LOCALIZATION_BYTES = 256 * 1024;
    locale = /^[a-z]{2,3}(?:-[A-Z][a-z]{3})?(?:-[A-Z]{2}|-[0-9]{3})?$(?![\s\S])/;
    keyPattern = /^[A-Za-z][A-Za-z0-9_.-]{0,127}$(?![\s\S])/;
    placeholder = /\{([A-Za-z][A-Za-z0-9_]{0,63})\}/g;
  }
});

// tools/src/script/package-zip.ts
import { deflateRawSync, inflateRawSync } from "node:zlib";
function crc32(bytes) {
  let crc = 4294967295;
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 255] ^ crc >>> 8;
  return (crc ^ 4294967295) >>> 0;
}
function invalid2() {
  throw new Error("script_package_corrupt");
}
function writeZip(files, compress = true) {
  const parts = [];
  const central = [];
  let offset = 0;
  let directorySize = 0;
  for (const [name, bytes] of files) {
    const filename = Buffer.from(name, "ascii");
    const candidate = compress && isBlob(name) ? deflateRawSync(bytes) : bytes;
    const data = candidate.length < bytes.length ? candidate : bytes;
    const local = Buffer.alloc(30 + filename.length);
    local.writeUInt32LE(67324752);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(data === bytes ? 0 : 8, 8);
    local.writeUInt16LE(33, 12);
    local.writeUInt32LE(crc32(bytes), 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(bytes.length, 22);
    local.writeUInt16LE(filename.length, 26);
    filename.copy(local, 30);
    const record = Buffer.alloc(46 + filename.length);
    record.writeUInt32LE(33639248);
    record.writeUInt16LE(20, 4);
    local.copy(record, 6, 4, 30);
    record.writeUInt32LE(offset, 42);
    filename.copy(record, 46);
    parts.push(local, data);
    central.push(record);
    directorySize += record.length;
    offset += local.length + data.length;
    if (offset + directorySize + 22 > ZIP_LIMIT) throw new Error("script_package_too_large");
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(101010256);
  end.writeUInt16LE(files.size, 8);
  end.writeUInt16LE(files.size, 10);
  end.writeUInt32LE(directorySize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, ...central, end]);
}
function zipIndex(zip) {
  if (zip.length > ZIP_LIMIT || zip.length < 22) invalid2();
  const end = zip.length - 22;
  const u16 = (offset) => zip.readUInt16LE(offset);
  const u32 = (offset) => zip.readUInt32LE(offset);
  const count = u16(end + 10);
  const start = u32(end + 16);
  if (u32(end) !== 101010256 || u32(end + 4) !== 0 || u16(end + 8) !== count || u16(end + 20) !== 0 || count < 3 || count > FILE_LIMIT + 2 || start + u32(end + 12) !== end)
    invalid2();
  const entries = /* @__PURE__ */ new Map();
  const spans = [];
  let cursor = start;
  for (let index = 0; index < count; index++) {
    if (cursor + 46 > end || u32(cursor) !== 33639248) invalid2();
    const nameLength = u16(cursor + 28);
    const local = u32(cursor + 42);
    const method = u16(cursor + 10);
    const flags = u16(cursor + 8);
    const crc = u32(cursor + 16);
    const compressedSize = u32(cursor + 20);
    const size = u32(cursor + 24);
    const attrs = u32(cursor + 38);
    const type = attrs >>> 16 & 61440;
    if (cursor + 46 + nameLength > end || local + 30 + nameLength > start || u16(cursor + 30) !== 0 || u16(cursor + 32) !== 0 || u16(cursor + 34) !== 0 || flags !== 0 && flags !== 2048 || method !== 0 && method !== 8 || type !== 0 && type !== 32768 || (attrs & 24) !== 0 || u16(cursor + 6) > 20 || u32(local) !== 67324752 || u16(local + 28) !== 0 || !zip.subarray(local + 4, local + 28).equals(zip.subarray(cursor + 6, cursor + 30)))
      invalid2();
    const nameBytes = zip.subarray(cursor + 46, cursor + 46 + nameLength);
    const name = nameBytes.toString("latin1");
    const dataStart = local + 30 + nameLength;
    const dataEnd = dataStart + compressedSize;
    if (!nameBytes.equals(zip.subarray(local + 30, dataStart)) || dataEnd > start || entries.has(name) || method === 0 && compressedSize !== size)
      invalid2();
    if (name === "package.json") {
      if (method !== 0 || size > METADATA_LIMIT) invalid2();
    } else if (name === "signature.ed25519") {
      if (method !== 0 || size !== 64) invalid2();
    } else if (!isBlob(name) || size > ASSET_LIMIT) invalid2();
    entries.set(name, { method, crc, size, compressed: zip.subarray(dataStart, dataEnd) });
    spans.push([local, dataEnd]);
    cursor += 46 + nameLength;
  }
  let covered = 0;
  for (const [offset, limit] of spans.sort((a, b) => a[0] - b[0])) {
    if (offset !== covered) invalid2();
    covered = limit;
  }
  if (cursor !== end || covered !== start || !entries.has("package.json") || !entries.has("signature.ed25519"))
    invalid2();
  return entries;
}
function unzip(entry, expectedSize) {
  if (!entry || expectedSize !== void 0 && entry.size !== expectedSize) invalid2();
  let bytes = entry.compressed;
  if (entry.method === 8) {
    const result = inflateRawSync(bytes, {
      info: true,
      maxOutputLength: Math.max(1, entry.size)
    });
    if (result.engine.bytesWritten !== bytes.length) invalid2();
    bytes = result.buffer;
  }
  if (bytes.length !== entry.size || crc32(bytes) !== entry.crc) invalid2();
  return bytes;
}
var MiB, ZIP_LIMIT, ASSET_LIMIT, ENTRY_LIMIT, METADATA_LIMIT, FILE_LIMIT, crcTable, isBlob;
var init_package_zip = __esm({
  "tools/src/script/package-zip.ts"() {
    "use strict";
    MiB = 1024 * 1024;
    ZIP_LIMIT = 256 * MiB;
    ASSET_LIMIT = 64 * MiB;
    ENTRY_LIMIT = 32 * MiB;
    METADATA_LIMIT = MiB;
    FILE_LIMIT = 1024;
    crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
      let crc = index;
      for (let bit = 0; bit < 8; bit++) crc = crc >>> 1 ^ (crc & 1 ? 3988292384 : 0);
      return crc >>> 0;
    });
    isBlob = (name) => /^blobs\/[0-9a-f]{64}$/.test(name);
  }
});

// tools/src/script/package-input.ts
import {
  closeSync,
  constants,
  existsSync as existsSync2,
  fstatSync,
  lstatSync,
  openSync,
  readSync,
  realpathSync
} from "node:fs";
import { isAbsolute, relative, resolve as resolve2, sep } from "node:path";
function readBounded(path, limit, projectFile = false) {
  const fd = openSync(
    path,
    constants.O_RDONLY | (constants.O_NONBLOCK ?? 0) | (projectFile ? constants.O_NOFOLLOW ?? 0 : 0)
  );
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > limit) throw new Error("script_input_size");
    const bytes = Buffer.alloc(stat.size);
    let received = 0;
    while (received < bytes.length) {
      const count = readSync(fd, bytes, received, bytes.length - received, null);
      if (!count) throw new Error("script_input_changed");
      received += count;
    }
    if (readSync(fd, Buffer.alloc(1), 0, 1, null)) throw new Error("script_input_changed");
    return bytes;
  } finally {
    closeSync(fd);
  }
}
function utf8(bytes) {
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw new Error("script_package_utf8_invalid");
  }
}
function parseJson(bytes, signedDescriptor = false) {
  const text = utf8(bytes);
  const parsed = JSON.parse(text);
  const scopes = [];
  const integer = /\s*-?(?:0|[1-9][0-9]*)\s*(?=[,}])/y;
  let rootKey = "";
  for (const match of text.matchAll(/"(?:\\[\s\S]|[^"\\])*"(\s*:)?|[{}[\]]/g)) {
    if (match[0] === "{" || match[0] === "[") {
      if (scopes.length >= 128) throw new Error("script_json_depth");
      scopes.push(match[0] === "{" ? /* @__PURE__ */ new Set() : null);
    } else if (match[0] === "}" || match[0] === "]") {
      scopes.pop();
    } else if (match[1]) {
      const key = JSON.parse(match[0].slice(0, -match[1].length));
      const current = scopes[scopes.length - 1];
      if (current.has(key)) throw new Error("script_duplicate_json_key");
      current.add(key);
      if (scopes.length === 1) rootKey = key;
      if (signedDescriptor && (rootKey === "files" && scopes.length === 3 && key === "size" || rootKey === "manifest" && scopes.length === 2 && key === "sdkVersion")) {
        integer.lastIndex = match.index + match[0].length;
        if (!integer.test(text)) throw new Error("script_package_manifest_invalid");
      }
    }
  }
  return parsed;
}
function logicalPath(name) {
  return typeof name === "string" && name.length > 0 && name.length <= 255 && name.split("/").every((part) => {
    if (part.length === 0 || /[^A-Za-z0-9._-]/.test(part)) return false;
    if (part.startsWith(".") || part.endsWith(".")) return false;
    const stem = part.split(".")[0];
    return !WINDOWS_RESERVED_STEM.test(stem);
  });
}
function hasValidLogicalTree(paths) {
  const seenFiles = /* @__PURE__ */ new Set();
  const seenDirs = /* @__PURE__ */ new Set();
  for (const path of paths) {
    if (!logicalPath(path)) return false;
    const lower = path.toLowerCase();
    if (seenFiles.has(lower) || seenDirs.has(lower)) return false;
    seenFiles.add(lower);
    let slash = lower.indexOf("/");
    while (slash !== -1) {
      const dir = lower.slice(0, slash);
      if (seenFiles.has(dir)) return false;
      seenDirs.add(dir);
      slash = lower.indexOf("/", slash + 1);
    }
  }
  return true;
}
function projectPath(root2, file) {
  const path = resolve2(file);
  const rel = relative(root2, path);
  if (!rel || rel === ".." || rel.startsWith(".." + sep) || isAbsolute(rel))
    throw new Error("script_path_outside_project");
  let current = root2;
  for (const part of rel.split(sep)) {
    current = resolve2(current, part);
    if (lstatSync(current).isSymbolicLink()) throw new Error("script_input_link");
  }
  return path;
}
function readProjectJson(root2, path) {
  return parseJson(readBounded(projectPath(realpathSync(root2), path), METADATA_LIMIT, true));
}
function projectFiles(source, rootDir, entry, assetsPath, excluded = []) {
  const root2 = realpathSync(rootDir);
  const name = entry ?? relative(root2, source).split(sep).join("/");
  if (!logicalPath(name)) throw new Error("script_asset_path");
  const map = assetsPath ? readProjectJson(root2, assetsPath) : {};
  if (!map || typeof map !== "object" || Array.isArray(map) || Object.keys(map).length >= FILE_LIMIT)
    throw new Error("script_asset_map");
  const excludedPaths = new Set(
    excluded.flatMap((path) => existsSync2(path) ? [path, realpathSync(path)] : [path])
  );
  const files = /* @__PURE__ */ new Map();
  let total = 0;
  function add(path, input, limit) {
    if (!logicalPath(path) || files.has(path)) throw new Error("script_asset_path");
    const resolved = projectPath(root2, input);
    if (excludedPaths.has(resolved)) throw new Error("script_package_output_is_input");
    const data = readBounded(resolved, Math.min(limit, ZIP_LIMIT - total), true);
    total += data.length;
    files.set(path, data);
  }
  add(name, source, ENTRY_LIMIT);
  for (const [logical, file] of Object.entries(map)) {
    if (typeof file !== "string" || isAbsolute(file) || file.split(/[\\/]/).includes(".."))
      throw new Error("script_asset_map");
    add(logical, resolve2(root2, file), ASSET_LIMIT);
  }
  if (!hasValidLogicalTree(files.keys())) throw new Error("script_asset_path");
  return { entry: name, files };
}
var WINDOWS_RESERVED_STEM;
var init_package_input = __esm({
  "tools/src/script/package-input.ts"() {
    "use strict";
    init_package_zip();
    WINDOWS_RESERVED_STEM = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
  }
});

// tools/src/script/sign.ts
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  randomBytes,
  sign,
  verify,
  X509Certificate
} from "node:crypto";
import {
  closeSync as closeSync2,
  existsSync as existsSync3,
  fsyncSync,
  linkSync,
  mkdirSync,
  openSync as openSync2,
  rmSync,
  writeFileSync
} from "node:fs";
import { dirname as dirname2, resolve as resolve3 } from "node:path";
import { fileURLToPath as fileURLToPath2 } from "node:url";
function canonicalBase64(value, size) {
  if (typeof value !== "string") throw new Error("script_signature_encoding");
  const bytes = Buffer.from(value, "base64");
  if (bytes.toString("base64") !== value || size !== void 0 && bytes.length !== size)
    throw new Error("script_signature_encoding");
  return bytes;
}
function publisherKey(key) {
  const pub = key.type === "private" ? createPublicKey(key) : key;
  if (pub.asymmetricKeyType !== "ed25519") throw new Error("script_key_algorithm");
  const jwk = pub.export({ format: "jwk" });
  return { algorithm: "ed25519", value: Buffer.from(jwk.x, "base64url").toString("base64") };
}
function publicObject(key) {
  if (!key || Object.keys(key).sort().join() !== "algorithm,value" || key.algorithm !== "ed25519")
    throw new Error("script_key_algorithm");
  return createPublicKey({
    key: { kty: "OKP", crv: "Ed25519", x: canonicalBase64(key.value, 32).toString("base64url") },
    format: "jwk"
  });
}
function writeExclusive(path, bytes) {
  mkdirSync(dirname2(path), { recursive: true });
  const temporary = `${path}.${randomBytes(12).toString("hex")}.tmp`;
  let fd;
  try {
    fd = openSync2(temporary, "wx", 384);
    writeFileSync(fd, bytes);
    fsyncSync(fd);
    closeSync2(fd);
    fd = void 0;
    linkSync(temporary, path);
  } finally {
    if (fd !== void 0) closeSync2(fd);
    rmSync(temporary, { force: true });
  }
}
function loadKey(path, generate) {
  try {
    return createPrivateKey(readBounded(path, 16 * 1024));
  } catch (error) {
    if (!generate || error.code !== "ENOENT")
      throw new Error("script_private_key_invalid");
    const key = generateKeyPairSync("ed25519").privateKey;
    writeExclusive(path, key.export({ type: "pkcs8", format: "pem" }).toString());
    return key;
  }
}
function developmentKeyPath(directory) {
  const daily = resolve3(directory, ".elecon/keys/daily-test.pem");
  return process.env.ELECON_SCRIPT_KEY ? resolve3(directory, process.env.ELECON_SCRIPT_KEY) : existsSync3(daily) ? daily : resolve3(directory, ".elecon/keys/publisher.pem");
}
function collectPinnedCaAssets(manifest) {
  const assets = /* @__PURE__ */ new Set();
  const network = manifest.network;
  for (const rule of network?.tls ?? []) {
    if (Array.isArray(rule.pinnedCaAssets)) {
      for (const path of rule.pinnedCaAssets) {
        if (typeof path === "string") assets.add(path);
      }
    }
  }
  const tunnels = Array.isArray(manifest.tunnels) ? manifest.tunnels : [];
  for (const tunnel of tunnels) {
    const cas = tunnel.tls?.pinnedCaAssets;
    if (Array.isArray(cas)) {
      for (const path of cas) {
        if (typeof path === "string") assets.add(path);
      }
    }
  }
  return assets;
}
function validatePemCaAsset(bytes) {
  if (bytes.length < 1 || bytes.length > TLS_CA_ASSET_LIMIT) {
    throw new Error("script_package_tls_ca_invalid");
  }
  const text = utf8(bytes);
  const blocks = text.match(PEM_CERT_BLOCK);
  if (!blocks || blocks.length === 0 || blocks.length > 16) {
    throw new Error("script_package_tls_ca_invalid");
  }
  for (const block of blocks) {
    try {
      new X509Certificate(block);
    } catch {
      throw new Error("script_package_tls_ca_invalid");
    }
  }
}
function parsePayload(bytes) {
  if (bytes.length > METADATA_LIMIT) throw new Error("script_package_too_large");
  const desc = parseJson(bytes, true);
  if (!Array.isArray(desc?.files) || desc.files.length > FILE_LIMIT || !validateDescriptorSchema(desc))
    throw new ScriptPackageError("script_package_manifest_invalid");
  publicObject(desc.publicKey);
  validateManifest(desc.manifest);
  let total = 0;
  let previous = "";
  const sizes = /* @__PURE__ */ new Map();
  for (const file of desc.files) {
    total += file.size;
    if (!logicalPath(file.path) || file.path <= previous || total > ZIP_LIMIT || sizes.has(file.sha256) && sizes.get(file.sha256) !== file.size || file.path === desc.entry && (file.size < 1 || file.size > ENTRY_LIMIT))
      throw new Error("script_package_files");
    previous = file.path;
    sizes.set(file.sha256, file.size);
  }
  if (!hasValidLogicalTree(desc.files.map((file) => file.path))) {
    throw new Error("script_package_files");
  }
  if (!desc.files.some((file) => file.path === desc.entry)) throw new Error("script_package_entry_missing");
  const pages = Array.isArray(desc.manifest.pages) ? desc.manifest.pages : [];
  for (const declared of pages) {
    if (declared.asset === void 0) continue;
    const page = desc.files.find((file) => file.path === declared.asset);
    if (!page || page.path === desc.entry || page.size < 1 || page.size > 256 * 1024)
      throw new Error("script_package_page_asset_invalid");
  }
  for (const caPath of collectPinnedCaAssets(desc.manifest)) {
    const caFile = desc.files.find((file) => file.path === caPath);
    if (!caFile || caFile.path === desc.entry || caFile.size < 1 || caFile.size > TLS_CA_ASSET_LIMIT) {
      throw new Error("script_package_tls_ca_invalid");
    }
  }
  return desc;
}
function sourceText(bytes) {
  const text = utf8(bytes);
  if (!text.trim() || text.includes("\0")) throw new ScriptPackageError("script_package_source_invalid");
  return text;
}
function packageInfo(desc, payload) {
  return {
    packageId: desc.manifest.id,
    version: desc.manifest.version,
    publicKey: desc.publicKey,
    fingerprint: hash(canonicalBase64(desc.publicKey.value, 32)),
    digest: hash(payload),
    entry: desc.entry,
    files: desc.files
  };
}
function preparePackageDetailed(manifest, project, publicKey) {
  validateManifest(manifest);
  if (project.files.size > FILE_LIMIT) throw new Error("script_package_files");
  const entry = project.files.get(project.entry);
  if (!entry) throw new Error("script_package_entry_missing");
  if (entry.length > ENTRY_LIMIT) throw new Error("script_package_too_large");
  sourceText(entry);
  let total = 0;
  const blobs = /* @__PURE__ */ new Map();
  const files = [...project.files.keys()].sort().map((path) => {
    const bytes = project.files.get(path);
    total += bytes.length;
    if (bytes.length > ASSET_LIMIT || total > ZIP_LIMIT) throw new Error("script_package_too_large");
    const sha256 = hash(bytes);
    blobs.set("blobs/" + sha256, bytes);
    return { path, size: bytes.length, sha256 };
  });
  const key = { algorithm: publicKey.algorithm, value: publicKey.value };
  const payload = Buffer.from(
    `{"format":"elecon-script/1","publicKey":${JSON.stringify(key)},"manifest":${sortedJson(manifest)},"entry":${JSON.stringify(project.entry)},"files":${JSON.stringify(files)}}`
  );
  const desc = parsePayload(payload);
  for (const caPath of collectPinnedCaAssets(desc.manifest)) {
    const bytes = project.files.get(caPath);
    if (!bytes) throw new Error("script_package_tls_ca_invalid");
    validatePemCaAsset(bytes);
  }
  return { payload, desc, blobs };
}
function preparePackage(manifest, project, publicKey) {
  return preparePackageDetailed(manifest, project, publicKey).payload;
}
function verifySignature(payload, key, signature) {
  if (signature.length !== 64 || !verify(null, signingMessage(payload), publicObject(key), signature))
    throw new Error("script_signature_invalid");
}
function assembleSignedPackageDetailed(payload, signature, project) {
  const desc = parsePayload(payload);
  verifySignature(payload, desc.publicKey, signature);
  if (desc.files.length !== project.files.size || project.entry !== desc.entry)
    throw new Error("script_package_files");
  const physical = /* @__PURE__ */ new Map([
    ["package.json", payload],
    ["signature.ed25519", signature]
  ]);
  const pinnedCaPaths = collectPinnedCaAssets(desc.manifest);
  for (const { path, size, sha256 } of desc.files) {
    const bytes = project.files.get(path);
    if (!bytes || bytes.length !== size || hash(bytes) !== sha256) throw new Error("script_package_corrupt");
    if (path === desc.entry) sourceText(bytes);
    if (pinnedCaPaths.has(path)) validatePemCaAsset(bytes);
    physical.set("blobs/" + sha256, bytes);
  }
  return { desc, output: writeZip(physical) };
}
function signPreparedDetailed(manifest, project, key) {
  const { payload, desc, blobs } = preparePackageDetailed(manifest, project, publisherKey(key));
  const signature = sign(null, signingMessage(payload), key);
  const physical = new Map([
    ["package.json", payload],
    ["signature.ed25519", signature],
    ...blobs
  ]);
  return { payload, desc, output: writeZip(physical) };
}
function signPrepared(manifest, project, key) {
  return signPreparedDetailed(manifest, project, key).output;
}
function verifyPackage(bytes) {
  const index = zipIndex(bytes);
  const payload = unzip(index.get("package.json"));
  const signature = unzip(index.get("signature.ed25519"), 64);
  const desc = parsePayload(payload);
  verifySignature(payload, desc.publicKey, signature);
  const unique = new Map(desc.files.map((f) => [f.sha256, f.size]));
  if (index.size !== unique.size + 2) throw new Error("script_package_files");
  const entryDigest = desc.files.find((f) => f.path === desc.entry).sha256;
  const pinnedCaDigests = new Set(
    [...collectPinnedCaAssets(desc.manifest)].map((p) => desc.files.find((f) => f.path === p).sha256)
  );
  let source = "";
  for (const [digest, size] of unique) {
    const content = unzip(index.get("blobs/" + digest), size);
    if (hash(content) !== digest) throw new Error("script_package_corrupt");
    if (digest === entryDigest) source = sourceText(content);
    if (pinnedCaDigests.has(digest)) validatePemCaAsset(content);
  }
  return { desc, payload, signature, source };
}
function inspectSignedPackage(bytes) {
  const { desc, payload } = verifyPackage(bytes);
  return packageInfo(desc, payload);
}
function signingCli(args) {
  const command = args[0];
  const required = {
    keygen: ["key", "out"],
    sign: ["manifest", "source", "key", "out"],
    prepare: ["manifest", "source", "public-key", "out", "message"],
    assemble: ["payload", "signature", "source", "out"],
    inspect: ["package"]
  };
  if (!command || !Object.hasOwn(required, command)) throw new Error("script_sign_usage");
  const cwd = process.env.npm_lifecycle_event === "scripts:sign" && process.env.INIT_CWD ? process.env.INIT_CWD : process.cwd();
  const allowed = new Set(required[command]);
  if (["sign", "prepare", "assemble"].includes(command)) {
    allowed.add("root");
    allowed.add("assets");
    if (command !== "assemble") allowed.add("entry");
  }
  const options = /* @__PURE__ */ new Map();
  for (let i = 1; i < args.length; i += 2) {
    const name = args[i]?.slice(2);
    const value = args[i + 1];
    if (!args[i]?.startsWith("--") || !name || !allowed.has(name) || options.has(name) || !value || value.startsWith("--"))
      throw new Error("script_sign_usage");
    options.set(name, name === "entry" ? value : resolve3(cwd, value));
  }
  if (required[command].some((k) => !options.has(k))) throw new Error("script_sign_usage");
  const io = [...options].filter(([k]) => k !== "root" && k !== "entry").map(([, v]) => v);
  if (new Set(io).size !== io.length) throw new Error("script_sign_usage");
  const path = (name) => options.get(name);
  if (command === "inspect") return inspectSignedPackage(readBounded(path("package"), ZIP_LIMIT));
  if (command === "keygen") {
    const key = generateKeyPairSync("ed25519").privateKey;
    writeExclusive(path("key"), key.export({ type: "pkcs8", format: "pem" }).toString());
    writeExclusive(path("out"), JSON.stringify(publisherKey(key), null, 2) + "\n");
    return { created: true, publicKey: publisherKey(key) };
  }
  const assembling = command === "assemble";
  const frozen = assembling ? readBounded(path("payload"), METADATA_LIMIT) : void 0;
  const root2 = options.get("root") ?? dirname2(assembling ? path("source") : path("manifest"));
  const project = projectFiles(
    path("source"),
    root2,
    frozen ? parsePayload(frozen).entry : options.get("entry"),
    options.get("assets"),
    ["key", "out", "message", "public-key", "signature", "payload", "manifest"].filter((k) => options.has(k)).map(path)
  );
  let output;
  let info;
  if (frozen) {
    const assembled = assembleSignedPackageDetailed(frozen, readBounded(path("signature"), 64), project);
    output = assembled.output;
    info = packageInfo(assembled.desc, frozen);
  } else {
    const manifest = readProjectJson(root2, path("manifest"));
    if (command === "prepare") {
      const key = parseJson(readBounded(path("public-key"), METADATA_LIMIT));
      const payload = preparePackage(manifest, project, key);
      writeExclusive(path("out"), payload);
      writeExclusive(path("message"), signingMessage(payload));
      return { prepared: true, digest: hash(payload) };
    }
    const signed = signPreparedDetailed(manifest, project, loadKey(path("key"), true));
    output = signed.output;
    info = packageInfo(signed.desc, signed.payload);
  }
  writeExclusive(path("out"), output);
  return info;
}
var signingMessage, hash, TLS_CA_ASSET_LIMIT, PEM_CERT_BLOCK;
var init_sign = __esm({
  "tools/src/script/sign.ts"() {
    "use strict";
    init_package();
    init_package_input();
    init_package_zip();
    signingMessage = (payload) => Buffer.concat([
      Buffer.from("elecon.script-package/1:ed25519:sha256\0", "utf8"),
      createHash("sha256").update(payload).digest()
    ]);
    hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
    TLS_CA_ASSET_LIMIT = 64 * 1024;
    PEM_CERT_BLOCK = /-----BEGIN CERTIFICATE-----[\r\n]+[\s\S]+?-----END CERTIFICATE-----/g;
    if (process.argv[1] && resolve3(process.argv[1]) === fileURLToPath2(import.meta.url)) {
      try {
        if (process.argv.length === 2 || process.argv[2] === "--help") {
          process.stdout.write(`elecon-script/1
sign --manifest manifest.json --source dist/adapter.mjs --key publisher.pem --out release.eleconpkg
keygen --key publisher.pem --out public-key.json
inspect --package release.eleconpkg
prepare --manifest manifest.json --source dist/adapter.mjs --public-key public-key.json --out package.json --message message.bin
assemble --payload package.json --signature signature.bin --source dist/adapter.mjs --out release.eleconpkg
sign and prepare accept --entry <logical path>. All build commands accept --root <directory> and
--assets <JSON file mapping logical paths to project-relative source files>. For assemble, use
the same project root and assets as prepare. External signers sign the 71-byte message.bin
with ordinary Ed25519 and return the raw 64-byte signature. Existing output files are preserved.
`);
        } else process.stdout.write(JSON.stringify(signingCli(process.argv.slice(2)), null, 2) + "\n");
      } catch (error) {
        const message = error instanceof ScriptPackageError || error instanceof Error && /^script_[a-z0-9_]+$/.test(error.message) ? error.message : "script_sign_failed";
        process.stderr.write(`${message}
`);
        process.exitCode = 1;
      }
    }
  }
});

// tools/src/script/surfaces.g.ts
var pageRequiredCapabilities;
var init_surfaces_g = __esm({
  "tools/src/script/surfaces.g.ts"() {
    "use strict";
    pageRequiredCapabilities = {
      notice: [["notice.list"]],
      schedule: [["schedule.week"]],
      grades: [["grades.list"]],
      card: [["card.balance"], ["card.transactions"], ["card.qr"]],
      library: [["library.loans"]],
      exam: [["exam.list"]],
      classroom: [["classroom.buildings", "classroom.available"]],
      energy: [["energy.meters", "energy.usage"]],
      climate: [["climate.devices", "climate.status"]],
      generic: [["generic.section"]],
      directory: [["directory.phones"]],
      faculty: [["faculty.search"]],
      forum: [["forum.session"]],
      messages: [["messages.conversations"], ["messages.list"]],
      package: [[]]
    };
  }
});

// tools/src/script/package.ts
import { randomBytes as randomBytes2 } from "node:crypto";
import {
  closeSync as closeSync3,
  fsyncSync as fsyncSync2,
  mkdirSync as mkdirSync2,
  openSync as openSync3,
  readFileSync as readFileSync3,
  renameSync,
  rmSync as rmSync2,
  writeFileSync as writeFileSync2
} from "node:fs";
import { dirname as dirname3, join as join3, resolve as resolve4 } from "node:path";
import { fileURLToPath as fileURLToPath3 } from "node:url";
import { Ajv2020 as Ajv20202 } from "ajv/dist/2020.js";
function sortedJson(value) {
  if (Array.isArray(value)) return "[" + value.map(sortedJson).join(",") + "]";
  if (value !== null && typeof value === "object") {
    const record = value;
    return "{" + Object.keys(record).sort().map((key) => JSON.stringify(key) + ":" + sortedJson(record[key])).join(",") + "}";
  }
  const encoded = JSON.stringify(value);
  if (encoded === void 0 || typeof value === "number" && !Number.isFinite(value))
    throw new ScriptPackageError(
      "script_package_manifest_invalid",
      "manifest contains a value that is not JSON-serializable (undefined, function or non-finite number)"
    );
  return encoded;
}
function validateManifest(manifest) {
  if (!validate(manifest)) {
    throw new ScriptPackageError(
      "script_package_manifest_invalid",
      ajv.errorsText(validate.errors, { dataVar: "manifest" })
    );
  }
  const typed = manifest;
  function invalid3(detail) {
    throw new ScriptPackageError("script_package_manifest_invalid", detail);
  }
  const firstDuplicate = (values) => values.find((value, index) => values.indexOf(value) !== index);
  const hasControlOrBidi = (text) => {
    for (const ch of text) {
      const code = ch.codePointAt(0) ?? 0;
      if (code >= 0 && code <= 31 || code >= 127 && code <= 159 || code === 1564 || code === 8206 || code === 8207 || code >= 8232 && code <= 8238 || code >= 8294 && code <= 8297) {
        return true;
      }
    }
    return false;
  };
  const nameLength = Array.from(typed.name).length;
  if (hasControlOrBidi(typed.name) || typed.name.trim().length === 0 || nameLength > 160) {
    invalid3(`package name must be 1-160 plain-line Unicode characters (got ${nameLength})`);
  }
  if (typed.homeTitle !== void 0 && Array.from(typed.homeTitle).length > 80) {
    invalid3(`homeTitle must be at most 80 Unicode code points (got ${Array.from(typed.homeTitle).length})`);
  }
  const duplicateCapability = firstDuplicate(typed.capabilities.map((capability) => capability.id));
  if (duplicateCapability !== void 0)
    invalid3(`capability "${duplicateCapability}" is declared more than once`);
  const accounts = typed.accounts ?? [];
  const browser = typed.browser === true;
  for (const page of typed.pages ?? []) {
    if (page.template === "package") {
      if (typeof page.asset !== "string" || !logicalPath(page.asset) || !page.asset.endsWith(".html"))
        invalid3(`page "${page.id}" uses template "package" and needs a logical .html asset path`);
    } else if (page.asset !== void 0) {
      invalid3(`page "${page.id}" uses template "${page.template}" and must not declare asset`);
    }
  }
  const capabilityIds = new Set(typed.capabilities.map((capability) => capability.id));
  const accountIds = new Set(accounts.map((account) => account.id));
  const duplicateAccount = firstDuplicate(accounts.map((account) => account.id));
  if (duplicateAccount !== void 0) invalid3(`account "${duplicateAccount}" is declared more than once`);
  const sessions = new Map(
    accounts.flatMap(
      (account) => (account.sessions ?? []).map((session) => [String(`${account.id}/${session.id}`), session])
    )
  );
  const tunnels = typed.tunnels ?? [];
  const duplicateTunnel = firstDuplicate(tunnels.map((tunnel) => tunnel.id));
  if (duplicateTunnel !== void 0) invalid3(`tunnel "${duplicateTunnel}" is declared more than once`);
  const tunnelsById = new Map(tunnels.map((tunnel) => [tunnel.id, tunnel]));
  for (const tunnel of tunnels) {
    const seenEndpoints = /* @__PURE__ */ new Set();
    for (const rawEndpoint of tunnel.endpoints) {
      let parsed;
      try {
        parsed = parseScriptTlsEndpointRule(rawEndpoint);
      } catch {
        invalid3(`tunnel "${tunnel.id}" declares invalid endpoint "${rawEndpoint}"`);
      }
      if (seenEndpoints.has(parsed.endpoint)) {
        invalid3(`tunnel "${tunnel.id}" declares duplicate endpoint "${parsed.endpoint}"`);
      }
      seenEndpoints.add(parsed.endpoint);
    }
    if (tunnel.tls !== void 0) {
      try {
        validateScriptTlsPolicy(tunnel.tls);
      } catch {
        invalid3(`tunnel "${tunnel.id}" declares invalid tls policy`);
      }
    }
    if (tunnel.accountId !== void 0 || tunnel.sessionId !== void 0) {
      if (!tunnel.accountId || !tunnel.sessionId || !sessions.has(`${tunnel.accountId}/${tunnel.sessionId}`)) {
        invalid3(
          `tunnel "${tunnel.id}" references undeclared session "${tunnel.accountId ?? ""}/${tunnel.sessionId ?? ""}"`
        );
      }
    }
  }
  for (const account of accounts) {
    const sessionIds = (account.sessions ?? []).map((session) => session.id);
    const duplicateSession = firstDuplicate(sessionIds);
    if (duplicateSession !== void 0)
      invalid3(`account "${account.id}" declares session "${duplicateSession}" more than once`);
    if ((sessionIds.length > 0 || account.authentication !== void 0) && !capabilityIds.has("account.session"))
      invalid3(
        `account "${account.id}" declares sessions/authentication but the package does not provide the "account.session" capability`
      );
  }
  for (const capability of typed.capabilities) {
    if (capability.accountId !== void 0 && !accountIds.has(capability.accountId))
      invalid3(`capability "${capability.id}" references undeclared account "${capability.accountId}"`);
    for (const ref of capability.requiredSessions ?? []) {
      if (!sessions.has(`${ref.accountId}/${ref.sessionId}`))
        invalid3(
          `capability "${capability.id}" requires undeclared session "${ref.accountId}/${ref.sessionId}"`
        );
    }
  }
  const dependencies = typed.dependencies ?? [];
  const versionOrder = (a, b) => {
    const aa = a.split(".").map(BigInt), bb = b.split(".").map(BigInt);
    for (let i = 0; i < 3; i++) {
      if (aa[i] < bb[i]) return -1;
      if (aa[i] > bb[i]) return 1;
    }
    return 0;
  };
  if (new Set(dependencies.map((d) => d.packageId)).size !== dependencies.length || dependencies.some(
    (d) => d.packageId === typed.id || versionOrder(d.minVersion, d.maxVersionExclusive) >= 0 || Buffer.from(d.publicKey.value, "base64").toString("base64") !== d.publicKey.value
  )) {
    throw new ScriptPackageError("script_package_dependency_invalid");
  }
  const visited = /* @__PURE__ */ new Set(), visiting = /* @__PURE__ */ new Set();
  const visitSession = (key) => {
    if (visited.has(key)) return;
    const session = sessions.get(key);
    if (!session) invalid3(`session "${key}" is required but not declared`);
    if (visiting.has(key)) invalid3(`session dependency cycle through "${key}"`);
    visiting.add(key);
    const dependencyKeys = new Set(
      (session.acquisition.requires ?? []).map(
        (dependency) => `${dependency.packageId ?? "@self"}/${dependency.accountId}/${dependency.sessionId}`
      )
    );
    const owner = accounts.find((account) => key.startsWith(`${account.id}/`));
    if (owner?.tunnelId && !owner.tunnelPackageId) {
      const routeTunnel = tunnelsById.get(owner.tunnelId);
      if (!routeTunnel) {
        invalid3(`account "${owner.id}" references undeclared tunnel "${owner.tunnelId}"`);
      }
      if (routeTunnel.accountId && routeTunnel.sessionId) {
        const routeKey = `${routeTunnel.accountId}/${routeTunnel.sessionId}`;
        dependencyKeys.add(`@self/${routeKey}`);
        visitSession(routeKey);
      }
    }
    if (dependencyKeys.size > 8)
      invalid3(
        `session "${key}" resolves ${dependencyKeys.size} prerequisite sessions; the host allows at most 8`
      );
    for (const dependency of session.acquisition.requires ?? []) {
      if (dependency.packageId === typed.id)
        invalid3(
          `session "${key}" requires a session from its own package "${typed.id}"; use a local reference without packageId`
        );
      if (dependency.packageId && !dependencies.some((d) => d.packageId === dependency.packageId)) {
        throw new ScriptPackageError("script_package_dependency_invalid");
      }
      if (!dependency.packageId) visitSession(`${dependency.accountId}/${dependency.sessionId}`);
    }
    visiting.delete(key);
    visited.add(key);
  };
  for (const key of sessions.keys()) visitSession(key);
  const duplicateDataset = firstDuplicate((typed.datasets ?? []).map((item) => item.id));
  if (duplicateDataset !== void 0) invalid3(`dataset "${duplicateDataset}" is declared more than once`);
  const settings = typed.settings?.fields ?? [];
  const duplicateField = firstDuplicate(settings.map((field) => field.id));
  if (duplicateField !== void 0) invalid3(`settings field "${duplicateField}" is declared more than once`);
  const duplicateTarget = firstDuplicate(settings.map((field) => `${field.dataset}:${field.key}`));
  if (duplicateTarget !== void 0) invalid3(`settings fields target "${duplicateTarget}" more than once`);
  for (const field of settings) {
    if (!typed.datasets?.some((dataset) => dataset.id === field.dataset && dataset.kind === "storage"))
      invalid3(
        `settings field "${field.id}" must point at a declared dataset with kind "storage" (got "${field.dataset}")`
      );
  }
  for (const capability of typed.capabilities) {
    for (const id of capability.dataAccess ?? []) {
      if (!typed.datasets?.some((dataset) => dataset.id === id))
        invalid3(`capability "${capability.id}" declares dataAccess for undeclared dataset "${id}"`);
    }
  }
  if (typed.school && (!typed.school.name.trim() || !typed.school.type.name.trim()))
    invalid3("school.name and school.type.name must both be non-blank");
  try {
    validateScriptNetwork(typed.network);
    validateScriptNetwork(
      {
        origins: (typed.websocketOrigins ?? []).map((s) => s.replace(/^wss:/, "https:")),
        ...typed.network.ipAllow ? { ipAllow: typed.network.ipAllow } : {}
      },
      { allowWildcards: false }
    );
  } catch (error) {
    throw new ScriptPackageError(error instanceof Error ? error.message : "script_package_network_invalid");
  }
  if (typed.tlsNotary && (!typed.websocketOrigins || typed.websocketOrigins.length === 0)) {
    invalid3("tlsNotary requires at least one declared wss:// verifier origin in websocketOrigins");
  }
  const isExactHttpsOrigin = (value) => {
    try {
      const rule = parseScriptOriginRule(value, { allowWildcards: false });
      return rule.scheme === "https" && rule.origin === value;
    } catch {
      return false;
    }
  };
  for (const account of accounts) {
    if (account.directProbeOrigin && account.sessions?.length)
      invalid3(
        `account "${account.id}" cannot declare directProbeOrigin together with sessions; declare it on the capability instead`
      );
    if (account.tunnelMode && account.sessions?.length)
      invalid3(
        `account "${account.id}" cannot declare tunnelMode together with sessions; declare it on the capability instead`
      );
  }
  const tunnelItems = [
    ...typed.capabilities.map((capability) => ({
      label: `capability "${capability.id}"`,
      isCapability: true,
      item: capability
    })),
    ...accounts.map((account) => ({
      label: `account "${account.id}"`,
      isCapability: false,
      item: account
    }))
  ];
  for (const { label, isCapability, item } of tunnelItems) {
    if (item.tunnelMode && !item.tunnelId) {
      invalid3(`${label} declares tunnelMode without tunnelId`);
    }
    if (item.directProbeOrigin) {
      if (!item.tunnelId) invalid3(`${label} declares directProbeOrigin without tunnelId`);
      if (!isExactHttpsOrigin(item.directProbeOrigin))
        invalid3(`${label} directProbeOrigin must be an exact https origin (got "${item.directProbeOrigin}")`);
      if (!scriptNetworkAllowsUrl(typed.network, item.directProbeOrigin))
        invalid3(`${label} directProbeOrigin "${item.directProbeOrigin}" is not covered by network.origins`);
    }
    if (item.tunnelPackageId) {
      if (!item.tunnelId) invalid3(`${label} declares tunnelPackageId without tunnelId`);
      if (item.tunnelPackageId === typed.id)
        invalid3(
          `${label} references tunnelPackageId "${typed.id}" (its own package); omit tunnelPackageId for local tunnels`
        );
      if (!dependencies.some((d) => d.packageId === item.tunnelPackageId)) {
        throw new ScriptPackageError("script_package_dependency_invalid");
      }
    }
    if (item.tunnelId) {
      if (!item.tunnelPackageId && !tunnelsById.has(item.tunnelId))
        invalid3(`${label} references undeclared tunnel "${item.tunnelId}"`);
      if (isCapability && item.id === "account.session")
        invalid3(`capability "account.session" must not declare tunnelId`);
    }
  }
  if (typed.localization !== void 0) {
    try {
      validateScriptLocalization(typed.localization);
    } catch {
      throw new ScriptPackageError("script_package_localization_invalid");
    }
  }
  for (const account of accounts) {
    if (account.name !== void 0 && Array.from(account.name).length > 160)
      invalid3(
        `account "${account.id}" name must be at most 160 characters (got ${Array.from(account.name).length})`
      );
    if (account.instructions !== void 0 && Array.from(account.instructions).length > 2048)
      invalid3(
        `account "${account.id}" instructions must be at most 2048 characters (got ${Array.from(account.instructions).length})`
      );
    const auth = account.authentication;
    if (auth) {
      if (auth.namespace.includes("\n"))
        invalid3(`account "${account.id}" authentication.namespace must be a single line`);
      if (auth.interactiveWeb && !browser)
        invalid3(
          `account "${account.id}" declares authentication.interactiveWeb but the package does not declare browser: true`
        );
    }
  }
  const duplicateCard = firstDuplicate((typed.cards ?? []).map((card) => card.type));
  if (duplicateCard !== void 0) invalid3(`card type "${duplicateCard}" is declared more than once`);
  const pages = typed.pages ?? [];
  const duplicatePage = firstDuplicate(pages.map((page) => page.id));
  if (duplicatePage !== void 0) invalid3(`page "${duplicatePage}" is declared more than once`);
  for (const page of pages) {
    const alternatives = pageRequiredCapabilities[page.template];
    if (!alternatives) invalid3(`page "${page.id}" uses unknown template "${page.template}"`);
    if (!alternatives.some((ids) => ids.every((id) => capabilityIds.has(id))))
      invalid3(
        `page "${page.id}" uses template "${page.template}" and needs one of: ${alternatives.map((ids) => ids.join(" + ")).join(" | ")}`
      );
  }
  if (typed.home) {
    const duplicateHome = firstDuplicate(typed.home.map((entry) => entry.capability));
    if (duplicateHome !== void 0)
      invalid3(`home entry for capability "${duplicateHome}" is declared more than once`);
    for (const entry of typed.home) {
      if (capabilityPolicy[entry.capability]?.cacheable !== true)
        invalid3(
          `home entry references capability "${entry.capability}", which the host policy does not allow to be cached`
        );
      if (!typed.capabilities.some((cap) => cap.id === entry.capability))
        invalid3(`home entry references undeclared capability "${entry.capability}"`);
      if (Buffer.byteLength(JSON.stringify(entry.params ?? {}), "utf8") > 4096)
        invalid3(`home entry params for "${entry.capability}" exceed 4096 encoded UTF-8 bytes`);
    }
  }
}
function argumentsFor(args) {
  const allowed = /* @__PURE__ */ new Set(["--manifest", "--source", "--out", "--root", "--entry", "--assets"]);
  const values = /* @__PURE__ */ new Map();
  for (let index = 0; index < args.length; index++) {
    const argument = args[index];
    const equal = argument.indexOf("=");
    const key = equal < 0 ? argument : argument.slice(0, equal);
    const value = equal < 0 ? args[++index] : argument.slice(equal + 1);
    if (!allowed.has(key) || values.has(key) || !value || value.startsWith("--")) {
      throw new ScriptPackageError("script_package_usage");
    }
    values.set(key, value);
  }
  if (!["--manifest", "--source", "--out"].every((k) => values.has(k)))
    throw new ScriptPackageError("script_package_usage");
  return values;
}
function packageScriptFiles(args) {
  const values = argumentsFor(args);
  const callerDirectory = process.env.npm_lifecycle_event === "scripts:package" && process.env.INIT_CWD ? process.env.INIT_CWD : process.cwd();
  const manifestPath = resolve4(callerDirectory, values.get("--manifest"));
  const sourcePath = resolve4(callerDirectory, values.get("--source"));
  const output = resolve4(callerDirectory, values.get("--out"));
  if (output === manifestPath || output === sourcePath) {
    throw new ScriptPackageError("script_package_output_is_input");
  }
  const root2 = values.has("--root") ? resolve4(callerDirectory, values.get("--root")) : dirname3(manifestPath);
  let manifest;
  try {
    manifest = readProjectJson(root2, manifestPath);
  } catch (error) {
    if (error instanceof ScriptPackageError) throw error;
    if (error instanceof SyntaxError) throw new ScriptPackageError("script_package_json_invalid");
    throw error;
  }
  const keyPath = developmentKeyPath(callerDirectory);
  if ([output, manifestPath, sourcePath].includes(keyPath))
    throw new ScriptPackageError("script_package_output_is_input");
  const project = projectFiles(
    sourcePath,
    root2,
    values.get("--entry"),
    values.has("--assets") ? resolve4(callerDirectory, values.get("--assets")) : void 0,
    [keyPath, manifestPath, output]
  );
  const encoded = signPrepared(manifest, project, loadKey(keyPath, !process.env.ELECON_SCRIPT_KEY));
  const directory = dirname3(output);
  mkdirSync2(directory, { recursive: true });
  const temporary = join3(directory, `.elecon-script-${randomBytes2(12).toString("hex")}.tmp`);
  let descriptor;
  try {
    descriptor = openSync3(temporary, "wx", 384);
    writeFileSync2(descriptor, encoded);
    fsyncSync2(descriptor);
    closeSync3(descriptor);
    descriptor = void 0;
    renameSync(temporary, output);
  } finally {
    if (descriptor !== void 0) closeSync3(descriptor);
    rmSync2(temporary, { force: true });
  }
  const typed = manifest;
  const nonEdu = collectNonAcademicOrigins(typed.network, typed.websocketOrigins, typed.tunnels);
  if (nonEdu.length > 0) {
    console.warn(`[non-edu origins] ${nonEdu.join(", ")}`);
  }
}
var ScriptPackageError, schemaPath, schema, ajv, validate, validateDescriptorSchema, invokedPath;
var init_package = __esm({
  "tools/src/script/package.ts"() {
    "use strict";
    init_asset_paths();
    init_capability_policy();
    init_localization();
    init_network();
    init_package_input();
    init_sign();
    init_surfaces_g();
    ScriptPackageError = class extends Error {
      constructor(code, detail) {
        super(detail ? `${code}: ${detail}` : code);
        this.code = code;
        this.detail = detail;
        this.name = "ScriptPackageError";
      }
      code;
      detail;
    };
    schemaPath = resolveContractPath("script-package.schema.json");
    schema = JSON.parse(readFileSync3(schemaPath, "utf8"));
    ajv = new Ajv20202({ allErrors: true, strict: true });
    ajv.addSchema(schema);
    validate = ajv.compile({ $ref: "elecon.script-package#/properties/manifest" });
    validateDescriptorSchema = ajv.compile(
      JSON.parse(readFileSync3(resolveContractPath("signed-script-package.schema.json"), "utf8"))
    );
    invokedPath = process.argv[1];
    if (invokedPath && resolve4(invokedPath) === fileURLToPath3(import.meta.url)) {
      const cliArgs = process.argv.slice(2);
      if (cliArgs.includes("--project") || cliArgs.some((a) => a.startsWith("--project="))) {
        void (async () => {
          const callerDir = process.env.npm_lifecycle_event === "scripts:package" && process.env.INIT_CWD ? process.env.INIT_CWD : process.cwd();
          const allowed = /* @__PURE__ */ new Set(["--project", "--out", "--out-dir", "--key", "--config"]);
          const parsed = /* @__PURE__ */ new Map();
          try {
            for (let i = 0; i < cliArgs.length; i++) {
              const arg = cliArgs[i];
              const eq = arg.indexOf("=");
              const k = eq < 0 ? arg : arg.slice(0, eq);
              const v = eq < 0 ? cliArgs[++i] : arg.slice(eq + 1);
              if (!allowed.has(k) || parsed.has(k) || !v || v.startsWith("--")) {
                throw new ScriptPackageError("script_package_usage");
              }
              parsed.set(k, v);
            }
            if (!parsed.has("--project")) throw new ScriptPackageError("script_package_usage");
            const { buildPackageProject: buildPackageProject2 } = await Promise.resolve().then(() => (init_build(), build_exports));
            await buildPackageProject2(resolve4(callerDir, parsed.get("--project")), {
              ...parsed.has("--out-dir") ? { outDir: resolve4(callerDir, parsed.get("--out-dir")) } : {},
              ...parsed.has("--out") ? { outFile: resolve4(callerDir, parsed.get("--out")) } : {},
              ...parsed.has("--key") ? { keyPath: resolve4(callerDir, parsed.get("--key")) } : {},
              ...parsed.has("--config") ? { configPath: parsed.get("--config") } : {},
              quiet: true
            });
            console.log("script_package_created");
          } catch (error) {
            const code = error instanceof ScriptPackageError ? error.code : "script_package_failed";
            console.error(
              error instanceof ScriptPackageError && error.detail ? `${code}: ${error.detail}` : code
            );
            process.exitCode = 1;
          }
        })();
      } else {
        try {
          packageScriptFiles(cliArgs);
          console.log("script_package_created");
        } catch (error) {
          const code = error instanceof ScriptPackageError ? error.code : "script_package_failed";
          console.error(error instanceof ScriptPackageError && error.detail ? `${code}: ${error.detail}` : code);
          process.exitCode = 1;
        }
      }
    }
  }
});

// tools/src/script/school-packages.ts
import { createHash as createHash2 } from "node:crypto";
import { existsSync as existsSync4, readFileSync as readFileSync4 } from "node:fs";
import { join as join4, resolve as resolve5 } from "node:path";
import { fileURLToPath as fileURLToPath4 } from "node:url";
function schoolProject({ source, assets }) {
  const entry = "dist/adapter.mjs";
  return { entry, files: new Map([[entry, Buffer.from(source)], ...assets]) };
}
function publisherFingerprint(publicKeyBase64) {
  return createHash2("sha256").update(Buffer.from(publicKeyBase64, "base64")).digest("hex");
}
function schoolPackages(sources, artifactDirectory, options = {}) {
  const defaultKeyPath = options.defaultKeyPath ?? ".elecon/keys/daily-test.pem";
  const envKeyVar = options.envKeyVar ?? "ELECON_SCRIPT_KEY";
  const autoGenerateKey = options.autoGenerateKey ?? false;
  const pinnedFingerprint = options.pinnedFingerprint === void 0 && !autoGenerateKey ? XIDIAN_OFFICIAL_FINGERPRINT : options.pinnedFingerprint;
  const forbidden = new Set(options.forbidFingerprints ?? []);
  const local = join4(root, defaultKeyPath);
  const envPath = process.env[envKeyVar];
  const explicitKeyPath = envPath || (existsSync4(local) ? local : void 0);
  const inspectExisting = () => {
    const matched = /* @__PURE__ */ new Map();
    for (const [name, input] of sources) {
      const artifactPath = join4(root, artifactDirectory, name);
      if (!existsSync4(artifactPath)) return null;
      const artifact = readFileSync4(artifactPath);
      let verified;
      try {
        verified = verifyPackage(artifact);
      } catch {
        return null;
      }
      const fp = publisherFingerprint(verified.desc.publicKey.value);
      if (pinnedFingerprint && fp !== pinnedFingerprint) return null;
      if (forbidden.has(fp)) return null;
      const expected = preparePackage(input.manifest, schoolProject(input), verified.desc.publicKey);
      if (!verified.payload.equals(expected)) return null;
      matched.set(name, artifact);
    }
    return matched;
  };
  let key = explicitKeyPath ? loadKey(resolve5(explicitKeyPath), false) : null;
  if (!key) {
    const verifiedArtifacts = inspectExisting();
    if (verifiedArtifacts) return verifiedArtifacts;
    if (autoGenerateKey) {
      key = loadKey(resolve5(local), true);
    }
  }
  const result = /* @__PURE__ */ new Map();
  for (const [name, input] of sources) {
    const { manifest } = input;
    const project = schoolProject(input);
    const artifactPath = join4(root, artifactDirectory, name);
    const artifact = existsSync4(artifactPath) ? readFileSync4(artifactPath) : void 0;
    let verified;
    if (artifact) {
      try {
        verified = verifyPackage(artifact);
      } catch (error) {
        if (!key) throw error;
      }
    }
    const pub = key ? publisherKey(key) : verified?.desc.publicKey;
    const fp = pub ? publisherFingerprint(pub.value) : "";
    if (!pub || pinnedFingerprint && fp !== pinnedFingerprint || forbidden.has(fp) || !key && verified && pub.value !== verified.desc.publicKey.value) {
      throw new Error(`Publisher mismatch or missing signature for ${name}`);
    }
    const expected = preparePackage(manifest, project, pub);
    if (verified && pub.value === verified.desc.publicKey.value && verified.payload.equals(expected) && artifact) {
      result.set(name, artifact);
    } else if (key) {
      result.set(name, signPrepared(manifest, project, key));
    } else {
      throw new Error(`Changed school source requires a publisher signature: ${name}`);
    }
  }
  return result;
}
var XIDIAN_OFFICIAL_FINGERPRINT, root;
var init_school_packages = __esm({
  "tools/src/script/school-packages.ts"() {
    "use strict";
    init_sign();
    XIDIAN_OFFICIAL_FINGERPRINT = "12a963821823cb0b6ea862ee583ecbb8cabf5e099850b2c96e2c8b341cfa2baf";
    root = fileURLToPath4(new URL("../../../", import.meta.url));
  }
});

// tools/src/script/build.ts
var build_exports = {};
__export(build_exports, {
  buildPackageProject: () => buildPackageProject,
  collectHostApiCapabilities: () => collectHostApiCapabilities,
  compilePackageProject: () => compilePackageProject
});
import { execFileSync } from "node:child_process";
import { createHash as createHash3, randomBytes as randomBytes3 } from "node:crypto";
import { existsSync as existsSync5, readdirSync as readdirSync2, readFileSync as readFileSync5 } from "node:fs";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname as dirname4, join as join5, relative as relative2, resolve as resolve6 } from "node:path";
import { fileURLToPath as fileURLToPath5 } from "node:url";
import {
  ELECON_ADAPTER,
  ELECON_DATASET,
  ELECON_SESSION,
  ELECON_TUNNEL,
  ELECON_VARIANTS
} from "@elecon/sdk";
import { build } from "esbuild";
import ts from "typescript";
function resolveCredentialAddress(item) {
  return typeof item === "string" ? item : item.address;
}
function allocateHandlerName(used, prefix, parts) {
  const sanitized = parts.map((p) => p.replace(/[^A-Za-z0-9_]/g, "_")).join("_").replace(/^_+/, "");
  const plain = `${prefix}_${sanitized || "h"}`;
  if (plain.length <= 64 && !used.has(plain)) {
    used.add(plain);
    return plain;
  }
  const digest = createHash3("sha256").update(`${prefix}\0${parts.join("\0")}`).digest("hex").slice(0, 8);
  const maxStem = Math.max(1, 64 - prefix.length - 1 - 1 - digest.length);
  const candidate = `${prefix}_${(sanitized || "h").slice(0, maxStem)}_${digest}`;
  used.add(candidate);
  return candidate;
}
function createQuickjsSdkShimPlugin(sessionOwnersById, sessionOwnersBySig) {
  const runtimeImport = JSON.stringify(sdkRuntimePath);
  const contents = `
import { __setCompiledSessionOwners } from ${runtimeImport};
export {
  ELECON_ADAPTER,
  ELECON_VARIANTS,
  ELECON_CREDENTIAL,
  ELECON_SESSION,
  ELECON_ACCOUNT,
  ELECON_DATASET,
  ELECON_SETTING,
  ELECON_TUNNEL,
  defineAdapter,
  defineVariants,
  defineCredential,
  defineDataset,
  defineSetting,
  defineSession,
  defineAccount,
  defineTunnel,
  definePageRouter,
  parseJsonInput,
} from ${runtimeImport};
__setCompiledSessionOwners(${JSON.stringify(sessionOwnersById)}, ${JSON.stringify(sessionOwnersBySig)});
export const errors = /* @__PURE__ */ new Proxy({}, { get: (_, k) => globalThis.elecon.errors[k] });
`;
  return {
    name: "elecon-quickjs-sdk-shim",
    setup(pluginBuild) {
      pluginBuild.onResolve({ filter: /^@elecon\/sdk$/ }, () => ({
        path: "quickjs-sdk-shim",
        namespace: "elecon-shim",
        sideEffects: false
      }));
      pluginBuild.onLoad({ filter: /.*/, namespace: "elecon-shim" }, () => ({
        contents,
        resolveDir: dirname4(sdkRuntimePath),
        loader: "js"
      }));
    }
  };
}
function propertyChain(node) {
  const parts = [];
  let current = node;
  while (ts.isPropertyAccessExpression(current)) {
    parts.push(current.name.text);
    current = current.expression;
  }
  if (ts.isIdentifier(current)) {
    parts.push(current.text);
    parts.reverse();
    return parts;
  }
  return null;
}
function isContextRoot(parts) {
  if (parts.length === 1) return CONTEXT_RECEIVERS.has(parts[0]);
  return parts.length === 2 && parts[0] === "globalThis" && parts[1] === "elecon";
}
function bindingNames(pattern) {
  const names = /* @__PURE__ */ new Set();
  for (const el of pattern.elements) {
    if (el.propertyName && ts.isIdentifier(el.propertyName)) {
      names.add(el.propertyName.text);
    } else if (ts.isIdentifier(el.name)) {
      names.add(el.name.text);
    }
  }
  return names;
}
function collectHostApiCapabilities(source) {
  const result = {
    browser: false,
    scanner: false,
    tlsNotary: false,
    deviceInputs: /* @__PURE__ */ new Set()
  };
  const sf = ts.createSourceFile("bundle.js", source, ts.ScriptTarget.ES2022, false, ts.ScriptKind.JS);
  const recordUiMethod = (name) => {
    if (name === "scanQRCode") result.scanner = true;
    else if (name === "capturePhoto") result.deviceInputs.add("camera");
    else if (name === "pickImage") result.deviceInputs.add("image");
    else if (name === "getCurrentPosition") result.deviceInputs.add("location");
    else if (name === "pickFile") result.deviceInputs.add("file");
  };
  const recordFilesMethod = (name) => {
    if (name === "readSlice" || name === "uploadMultipart" || name === "downloadFile") {
      result.deviceInputs.add("file");
    }
  };
  const inspectContextBinding = (pattern) => {
    for (const el of pattern.elements) {
      const prop = el.propertyName && ts.isIdentifier(el.propertyName) ? el.propertyName.text : ts.isIdentifier(el.name) ? el.name.text : null;
      if (prop === "browser") result.browser = true;
      else if (prop === "tlsNotary") result.tlsNotary = true;
      else if (prop === "ui" && ts.isObjectBindingPattern(el.name)) {
        for (const n of bindingNames(el.name)) recordUiMethod(n);
      } else if (prop === "files" && ts.isObjectBindingPattern(el.name)) {
        for (const n of bindingNames(el.name)) recordFilesMethod(n);
      }
    }
  };
  const visit = (node) => {
    if (ts.isPropertyAccessExpression(node)) {
      const chain = propertyChain(node);
      if (chain && chain.length >= 2) {
        const last = chain[chain.length - 1];
        const parent = chain[chain.length - 2];
        if (last === "browser" && isContextRoot(chain.slice(0, -1))) {
          result.browser = true;
        } else if (last === "tlsNotary" && isContextRoot(chain.slice(0, -1))) {
          result.tlsNotary = true;
        } else if (parent === "tlsNotary" && last === "proveProxy") {
          result.tlsNotary = true;
        } else if (parent === "browser" && BROWSER_METHODS.has(last)) {
          result.browser = true;
        } else if (parent === "ui") {
          recordUiMethod(last);
        } else if (parent === "files") {
          recordFilesMethod(last);
        }
      }
    } else if (ts.isVariableDeclaration(node) && ts.isObjectBindingPattern(node.name) && node.initializer) {
      const chain = propertyChain(node.initializer);
      if (chain) {
        const tail = chain[chain.length - 1];
        if (isContextRoot(chain)) {
          inspectContextBinding(node.name);
        } else if (tail === "ui") {
          for (const n of bindingNames(node.name)) recordUiMethod(n);
        } else if (tail === "files") {
          for (const n of bindingNames(node.name)) recordFilesMethod(n);
        }
      }
    } else if ((ts.isArrowFunction(node) || ts.isFunctionExpression(node) || ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node)) && node.parameters.length > 0 && ts.isObjectBindingPattern(node.parameters[0].name)) {
      inspectContextBinding(node.parameters[0].name);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return result;
}
async function importBundledModule(projectRoot, entryPath) {
  const bundled = await build({
    absWorkingDir: projectRoot,
    entryPoints: [entryPath],
    bundle: true,
    write: false,
    format: "esm",
    platform: "neutral",
    target: "es2022",
    alias: { "@elecon/sdk": sdkIndexPath, ...stdlibModulePaths },
    logLevel: "silent"
  });
  const code = bundled.outputFiles[0].text;
  const nonce = `/*${randomBytes3(8).toString("hex")}*/`;
  const globals = globalThis;
  const hadElecon = "elecon" in globals;
  const previousElecon = globals.elecon;
  globals.elecon = TOP_LEVEL_ELECON_GUARD;
  try {
    return await import(`data:text/javascript;base64,${Buffer.from(code + nonce).toString("base64")}`);
  } finally {
    if (hadElecon) globals.elecon = previousElecon;
    else delete globals.elecon;
  }
}
function findDefaultFile(dir, candidates) {
  for (const rel of candidates) {
    const full = join5(dir, rel);
    if (existsSync5(full)) return full;
  }
  return null;
}
function readLocalesDirectory(projectRoot, preferredDefault) {
  const localesDir = join5(projectRoot, "locales");
  if (!existsSync5(localesDir)) return void 0;
  const files = readdirSync2(localesDir).filter((f) => f.endsWith(".json")).sort();
  if (files.length === 0) return void 0;
  const messages = {};
  for (const file of files) {
    const locale2 = file.slice(0, -".json".length);
    const parsed = JSON.parse(readFileSync5(join5(localesDir, file), "utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new ScriptPackageError("script_package_localization_invalid", file);
    }
    const dict = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v !== "string") {
        throw new ScriptPackageError("script_package_localization_invalid", `${file}:${k}`);
      }
      dict[k] = v;
    }
    if (Object.keys(dict).length > 0) messages[locale2] = dict;
  }
  const locales = Object.keys(messages);
  if (locales.length === 0) return void 0;
  const defaultLocale = preferredDefault && messages[preferredDefault] ? preferredDefault : messages.zh ? "zh" : locales[0];
  const defaultKeys = new Set(Object.keys(messages[defaultLocale]));
  const warnings = [];
  for (const locale2 of locales) {
    if (locale2 === defaultLocale) continue;
    const localeKeys = new Set(Object.keys(messages[locale2]));
    const missing = [...defaultKeys].filter((k) => !localeKeys.has(k)).sort();
    const extra = [...localeKeys].filter((k) => !defaultKeys.has(k)).sort();
    if (missing.length > 0) {
      const sample = missing.slice(0, 5).join(", ");
      const suffix = missing.length > 5 ? ` (+${missing.length - 5} more)` : "";
      warnings.push(
        `locales/${locale2}.json is missing ${missing.length} key(s) from default locale "${defaultLocale}": ${sample}${suffix}`
      );
    }
    if (extra.length > 0) {
      const sample = extra.slice(0, 5).join(", ");
      const suffix = extra.length > 5 ? ` (+${extra.length - 5} more)` : "";
      warnings.push(
        `locales/${locale2}.json defines ${extra.length} key(s) absent from default locale "${defaultLocale}": ${sample}${suffix}`
      );
    }
  }
  return { localization: { defaultLocale, messages }, warnings };
}
function collectStaticAssets(projectRoot, explicit, extra) {
  const assets = /* @__PURE__ */ new Map();
  if (explicit) {
    for (const [logical, rel] of Object.entries(explicit)) {
      assets.set(logical, readFileSync5(join5(projectRoot, rel)));
    }
  } else {
    if (existsSync5(join5(projectRoot, "LICENSE"))) {
      assets.set("licenses/LICENSE.txt", readFileSync5(join5(projectRoot, "LICENSE")));
    }
    const assetsDir = join5(projectRoot, "assets");
    if (existsSync5(assetsDir)) {
      const walk = (dir) => {
        for (const entry of readdirSync2(dir, { withFileTypes: true }).sort(
          (a, b) => a.name.localeCompare(b.name)
        )) {
          const full = join5(dir, entry.name);
          if (entry.isDirectory()) walk(full);
          else if (entry.isFile()) {
            const logical = `assets/${relative2(assetsDir, full).replaceAll("\\", "/")}`;
            assets.set(logical, readFileSync5(full));
          }
        }
      };
      walk(assetsDir);
    }
  }
  if (extra) {
    for (const [logical, rel] of Object.entries(extra)) {
      assets.set(logical, readFileSync5(join5(projectRoot, rel)));
    }
  }
  return assets;
}
function normalizeCapabilityEntry(id, raw) {
  if (typeof raw === "function") {
    return { id, options: {}, run: raw };
  }
  if (raw && typeof raw === "object" && typeof raw.run === "function") {
    return { id, options: raw, run: raw.run };
  }
  throw new ScriptPackageError(
    "script_package_manifest_invalid",
    `capability "${id}" must be an async function or { run: async (ctx, params) => ... }`
  );
}
async function compilePackageProject(projectDirectory, configPath) {
  const projectRoot = resolve6(projectDirectory);
  const resolvedConfig = (configPath ? resolve6(projectRoot, configPath) : null) ?? findDefaultFile(projectRoot, ["elecon.package.ts", "elecon.package.js", "elecon.package.mjs"]);
  if (!resolvedConfig || !existsSync5(resolvedConfig)) {
    throw new ScriptPackageError("script_package_config_missing", projectRoot);
  }
  const configNs = await importBundledModule(projectRoot, resolvedConfig);
  const rawConfig = configNs.default;
  const variants = [];
  if (rawConfig && typeof rawConfig === "object" && ELECON_ADAPTER in rawConfig) {
    variants.push({ entryFile: resolvedConfig, spec: rawConfig });
  } else if (rawConfig && typeof rawConfig === "object" && ELECON_VARIANTS in rawConfig) {
    const entries = rawConfig;
    const configDir = dirname4(resolvedConfig);
    for (const relEntry of entries) {
      const entryFile = resolve6(configDir, relEntry);
      if (!existsSync5(entryFile)) {
        throw new ScriptPackageError("script_package_entry_missing", relEntry);
      }
      const mod = await importBundledModule(projectRoot, entryFile);
      const adapter = mod.default;
      if (!adapter || typeof adapter !== "object" || !(ELECON_ADAPTER in adapter)) {
        throw new ScriptPackageError(
          "script_package_config_invalid",
          `Variant "${relEntry}" default export must use defineAdapter(...)`
        );
      }
      variants.push({ entryFile, spec: adapter });
    }
  } else {
    throw new ScriptPackageError(
      "script_package_config_invalid",
      "Default export must use defineAdapter(...) or defineVariants([...])"
    );
  }
  const summaries = [];
  for (const { entryFile, spec } of variants) {
    const warnings = [];
    const declaredCaps = /* @__PURE__ */ new Map();
    for (const [capId, rawEntry] of Object.entries(spec.capabilities ?? {})) {
      if (rawEntry === void 0) continue;
      declaredCaps.set(capId, normalizeCapabilityEntry(capId, rawEntry));
    }
    const accounts = [...spec.accounts ?? []];
    const accountsById = /* @__PURE__ */ new Map();
    accounts.forEach((account, index) => {
      if (accountsById.has(account.id)) {
        throw new ScriptPackageError("script_package_manifest_invalid", `duplicate account "${account.id}"`);
      }
      accountsById.set(account.id, { account, index });
    });
    const tunnels = [...spec.tunnels ?? []];
    const tunnelsById = /* @__PURE__ */ new Map();
    tunnels.forEach((tunnel, index) => {
      if (tunnelsById.has(tunnel.id)) {
        throw new ScriptPackageError("script_package_manifest_invalid", `duplicate tunnel "${tunnel.id}"`);
      }
      tunnelsById.set(tunnel.id, { tunnel, index });
    });
    const datasetMap = /* @__PURE__ */ new Map();
    const registerDataset = (ds) => {
      const existing = datasetMap.get(ds.id);
      if (existing && existing !== ds) {
        if (existing.kind !== ds.kind || existing.version !== ds.version || existing.ttlSeconds !== ds.ttlSeconds || existing.maxEntries !== ds.maxEntries || existing.maxBytes !== ds.maxBytes) {
          throw new ScriptPackageError(
            "script_package_manifest_invalid",
            `conflicting dataset definitions for "${ds.id}"`
          );
        }
        return;
      }
      datasetMap.set(ds.id, ds);
    };
    for (const ds of spec.datasets ?? []) registerDataset(ds);
    const settings = [...spec.settings ?? []];
    for (const s of settings) {
      if (s.datasetRef) registerDataset(s.datasetRef);
    }
    for (const cap of declaredCaps.values()) {
      for (const ds of cap.options.datasets ?? []) {
        if (typeof ds === "object" && ds !== null && ELECON_DATASET in ds) registerDataset(ds);
      }
    }
    for (const acc of accounts) {
      for (const ds of acc.datasets ?? []) {
        if (typeof ds === "object" && ds !== null && ELECON_DATASET in ds) registerDataset(ds);
      }
    }
    const originSet = new Set(spec.origins ?? []);
    for (const cap of declaredCaps.values()) {
      for (const o of cap.options.origins ?? []) originSet.add(o);
    }
    const sessionOwner = /* @__PURE__ */ new Map();
    const sessionByKey = /* @__PURE__ */ new Map();
    const sessionOwnerCounts = /* @__PURE__ */ new Map();
    const sessionSigCounts = /* @__PURE__ */ new Map();
    const sessionEntries = [];
    for (const account of accounts) {
      for (const s of account.sessions ?? []) {
        sessionOwner.set(s, account.id);
        sessionByKey.set(`${account.id}/${s.id}`, { accountId: account.id, session: s });
        const ownersForId = sessionOwnerCounts.get(s.id) ?? /* @__PURE__ */ new Set();
        ownersForId.add(account.id);
        sessionOwnerCounts.set(s.id, ownersForId);
        const sig = `${s.id}\0${(s.credentials ?? []).map(resolveCredentialAddress).sort().join(",")}`;
        const ownersForSig = sessionSigCounts.get(sig) ?? /* @__PURE__ */ new Set();
        ownersForSig.add(account.id);
        sessionSigCounts.set(sig, ownersForSig);
        sessionEntries.push({ accountId: account.id, session: s, sig });
      }
    }
    const uniqueSessionOwners = {};
    for (const [sessionId, ownerIds] of sessionOwnerCounts) {
      if (ownerIds.size === 1) uniqueSessionOwners[sessionId] = [...ownerIds][0];
    }
    const disambiguatedSessionOwners = {};
    for (const { accountId, session, sig } of sessionEntries) {
      if ((sessionOwnerCounts.get(session.id)?.size ?? 0) <= 1) continue;
      if ((sessionSigCounts.get(sig)?.size ?? 0) === 1) {
        disambiguatedSessionOwners[sig] = accountId;
      } else if (!Object.hasOwn(session, "accountId") || session.accountId === void 0) {
        warnings.push(
          `session "${session.id}" is declared on multiple accounts with identical credentials; pass explicit accountId in defineSession({ id: "${session.id}", accountId: "${accountId}", ... }) for reliable cross-chunk errors.authRequired({ session })`
        );
      }
    }
    const sessionCredentialClosure = (key, visiting = /* @__PURE__ */ new Set()) => {
      if (visiting.has(key)) return /* @__PURE__ */ new Set();
      visiting.add(key);
      const found = sessionByKey.get(key);
      if (!found) return /* @__PURE__ */ new Set();
      const creds = new Set(found.session.credentials.map(resolveCredentialAddress));
      for (const req of found.session.requires ?? []) {
        if (ELECON_SESSION in req) {
          const depSession = req;
          const depOwner = sessionOwner.get(depSession) ?? depSession.accountId;
          if (depOwner) {
            for (const c of sessionCredentialClosure(`${depOwner}/${depSession.id}`, new Set(visiting))) {
              creds.add(c);
            }
          }
        } else {
          const pre = req;
          if (!pre.packageId) {
            for (const c of sessionCredentialClosure(
              `${pre.accountId}/${pre.sessionId}`,
              new Set(visiting)
            )) {
              creds.add(c);
            }
          }
        }
      }
      return creds;
    };
    const resolveSessionRefs = (raw) => {
      if (!raw) return [];
      const list = Array.isArray(raw) ? raw : [raw];
      return list.map((item) => {
        if (ELECON_SESSION in item) {
          const s = item;
          const accountId = sessionOwner.get(s) ?? s.accountId;
          if (!accountId) {
            throw new ScriptPackageError(
              "script_package_manifest_invalid",
              `Session "${s.id}" is not listed in any account's sessions[] on defineAdapter({ accounts })`
            );
          }
          return { accountId, sessionId: s.id };
        }
        const ref = item;
        return { accountId: ref.accountId, sessionId: ref.sessionId };
      });
    };
    const resolveTunnelRef = (raw) => {
      if (!raw) return void 0;
      if (typeof raw === "string") return { tunnelId: raw };
      if (ELECON_TUNNEL in raw) return { tunnelId: raw.id };
      const cross = raw;
      return { tunnelId: cross.tunnelId, tunnelPackageId: cross.packageId };
    };
    const controlsTargets = [...declaredCaps.values()].filter(
      (c) => typeof c.options.controls === "function"
    );
    const classroomPrefetchTarget = declaredCaps.get("classroom.available");
    const queryPrefetchTargets = [...declaredCaps.values()].filter(
      (c) => c.id !== "classroom.available" && typeof c.options.prefetch === "function"
    );
    const hasCustomAccountHooks = (account) => typeof account.status === "function" || typeof account.login === "function" || typeof account.logout === "function";
    const needsManagedAccountSession = !declaredCaps.has("account.session") && accounts.some(
      (account) => (account.sessions?.length ?? 0) > 0 || account.authentication !== void 0 || hasCustomAccountHooks(account)
    );
    let relVariant = relative2(projectRoot, entryFile).replaceAll("\\", "/");
    if (!relVariant.startsWith(".")) relVariant = `./${relVariant}`;
    const virtualCapLines = [];
    const virtualHandlerLines = [];
    const usedHandlerNames = /* @__PURE__ */ new Set();
    for (const cap of declaredCaps.values()) {
      virtualCapLines.push(
        `  ${JSON.stringify(cap.id)}: async (ctx, params = {}) => __cap(await __load(), ${JSON.stringify(cap.id)})(ctx, params),`
      );
    }
    if (controlsTargets.length > 0 && !declaredCaps.has("query.controls")) {
      const branches = controlsTargets.map(
        (c) => `      case ${JSON.stringify(c.id)}: {
        const res = await (await __load()).capabilities[${JSON.stringify(c.id)}].controls(ctx, params);
        return { target: ${JSON.stringify(c.id)}, ...res };
      }`
      ).join("\n");
      virtualCapLines.push(
        `  "query.controls": async (ctx, params = {}) => {
    switch (params?.target) {
${branches}
      default: { const err = new Error("input_invalid_request"); err.code = "input_invalid_request"; throw err; }
    }
  },`
      );
    }
    if (typeof classroomPrefetchTarget?.options.prefetch === "function" && !declaredCaps.has("classroom.prefetch")) {
      virtualCapLines.push(
        `  "classroom.prefetch": async (ctx, params = {}) => (await __load()).capabilities["classroom.available"].prefetch(ctx, params),`
      );
    }
    if (queryPrefetchTargets.length > 0 && !declaredCaps.has("query.prefetch")) {
      const branches = queryPrefetchTargets.map(
        (c) => `      case ${JSON.stringify(c.id)}: return (await __load()).capabilities[${JSON.stringify(c.id)}].prefetch(ctx, params);`
      ).join("\n");
      virtualCapLines.push(
        `  "query.prefetch": async (ctx, params = {}) => {
    switch (params?.target) {
${branches}
      default: { const err = globalThis.elecon?.errors?.invalidInput ? globalThis.elecon.errors.invalidInput("unsupported_prefetch_target") : Object.assign(new Error("unsupported_prefetch_target"), { code: "input_invalid_request" }); throw err; }
    }
  },`
      );
    }
    if (needsManagedAccountSession) {
      const defaultAccExpr = accounts.length === 1 ? `params?.account ?? ${JSON.stringify(accounts[0].id)}` : `params?.account`;
      const invalidInputExpr = (detail) => `{ const err = globalThis.elecon?.errors?.invalidInput ? globalThis.elecon.errors.invalidInput(${JSON.stringify(detail)}) : Object.assign(new Error(${JSON.stringify(detail)}), { code: "input_invalid_request" }); throw err; }`;
      const branches = accounts.map(
        (account, idx) => `      case ${JSON.stringify(account.id)}: return (await __load()).accounts[${idx}].dispatchSession(ctx, params);`
      );
      virtualCapLines.push(
        `  "account.session": async (ctx, params = {}) => {
    const target = ${defaultAccExpr};
    switch (target) {
${branches.join("\n")}
      default: ${invalidInputExpr("unsupported_account")}
    }
  },`
      );
    }
    const sessionHandlerNames = /* @__PURE__ */ new Map();
    accounts.forEach((account, accIdx) => {
      account.sessions?.forEach((session, sessIdx) => {
        const verifyName = allocateHandlerName(usedHandlerNames, "verify", [account.id, session.id]);
        const acquireName = allocateHandlerName(usedHandlerNames, "acquire", [account.id, session.id]);
        sessionHandlerNames.set(session, { verify: verifyName, acquire: acquireName });
        virtualHandlerLines.push(
          `  ${JSON.stringify(verifyName)}: async (ctx) => (await __load()).accounts[${accIdx}].sessions[${sessIdx}].verify(ctx),`,
          `  ${JSON.stringify(acquireName)}: async (ctx) => (await __load()).accounts[${accIdx}].sessions[${sessIdx}].acquire(ctx),`
        );
      });
    });
    const tunnelHandlerNames = /* @__PURE__ */ new Map();
    tunnels.forEach((tunnel, tIdx) => {
      const handlerName = allocateHandlerName(usedHandlerNames, "tunnel", [tunnel.id]);
      tunnelHandlerNames.set(tunnel, handlerName);
      virtualHandlerLines.push(
        `  ${JSON.stringify(handlerName)}: async (ctx) => (await __load()).tunnels[${tIdx}].connect(ctx),`
      );
    });
    const virtualEntrySource = [
      `let __cached;`,
      `const __load = async () => (__cached ??= (await import(${JSON.stringify(relVariant)})).default);`,
      `const __cap = (adapter, id) => { const e = adapter.capabilities[id]; return typeof e === "function" ? e : e.run; };`,
      `export const capabilities = {
${virtualCapLines.join("\n")}
};`,
      virtualHandlerLines.length > 0 ? `export const handlers = {
${virtualHandlerLines.join("\n")}
};` : ""
    ].filter(Boolean).join("\n");
    const outdir = join5(projectRoot, "dist");
    const bundled = await build({
      absWorkingDir: projectRoot,
      stdin: {
        contents: virtualEntrySource,
        resolveDir: projectRoot,
        sourcefile: "__elecon_virtual_adapter.js",
        loader: "js"
      },
      outdir,
      bundle: true,
      splitting: true,
      entryNames: "adapter",
      chunkNames: "chunks/[name]-[hash]",
      outExtension: { ".js": ".mjs" },
      write: false,
      format: "esm",
      platform: "neutral",
      target: "es2020",
      external: Object.keys(stdlibModulePaths),
      legalComments: "inline",
      ...spec.banner ? { banner: { js: spec.banner } } : {},
      plugins: [createQuickjsSdkShimPlugin(uniqueSessionOwners, disambiguatedSessionOwners)],
      charset: "utf8",
      logLevel: "silent"
    });
    const assets = collectStaticAssets(projectRoot, spec.assets, spec.extraAssets);
    let compiledAdapterSource;
    let allBundledJs = "";
    for (const file of bundled.outputFiles) {
      const logical = `dist/${relative2(outdir, file.path).replaceAll("\\", "/")}`;
      allBundledJs += `${file.text}
`;
      if (logical === "dist/adapter.mjs") {
        compiledAdapterSource = file.text;
      } else {
        assets.set(logical, Buffer.from(file.contents));
      }
    }
    if (!compiledAdapterSource) {
      throw new ScriptPackageError("script_package_build_failed", "Missing dist/adapter.mjs");
    }
    const manifestCapabilities = [];
    const homeEntries = [];
    const addManifestCap = (id, opts) => {
      const reqSessions = resolveSessionRefs(opts.session);
      const boundAcc = typeof opts.account === "object" ? opts.account.id : opts.account;
      const extraCreds = [...new Set((opts.credentials ?? []).map(resolveCredentialAddress))].sort();
      const dataAccess = (opts.datasets ?? []).map((d) => typeof d === "string" ? d : d.id);
      const tunnelRef = resolveTunnelRef(opts.tunnel);
      const capPolicy = capabilityPolicy[id];
      const capObj = { id };
      if (boundAcc) capObj.accountId = boundAcc;
      if (opts.directProbeOrigin) capObj.directProbeOrigin = opts.directProbeOrigin;
      if (tunnelRef) {
        capObj.tunnelId = tunnelRef.tunnelId;
        if (tunnelRef.tunnelPackageId) capObj.tunnelPackageId = tunnelRef.tunnelPackageId;
        if (opts.tunnelMode) capObj.tunnelMode = opts.tunnelMode;
      } else if (opts.tunnelMode) {
        throw new ScriptPackageError(
          "script_package_manifest_invalid",
          `capability "${id}" declares tunnelMode without tunnel`
        );
      }
      if (extraCreds.length > 0) {
        capObj.credentials = extraCreds;
      } else if (reqSessions.length === 0 && !capPolicy?.exclusive && !opts.exclusive) {
        capObj.credentials = [];
      }
      if (reqSessions.length > 0) capObj.requiredSessions = reqSessions;
      if (dataAccess.length > 0) {
        capObj.dataAccess = dataAccess;
      } else if (datasetMap.size > 0 && (id !== "account.session" || !needsManagedAccountSession)) {
        capObj.dataAccess = [];
      }
      manifestCapabilities.push(capObj);
      if (opts.cache && capPolicy?.cacheable) {
        const entry = { capability: id };
        if (opts.cache.ttlSeconds !== void 0 && opts.cache.ttlSeconds !== capPolicy.defaultTtlSeconds) {
          entry.ttlSeconds = opts.cache.ttlSeconds;
        }
        if (opts.cache.params && Object.keys(opts.cache.params).length > 0) {
          entry.params = opts.cache.params;
        }
        if (opts.cache.preload !== void 0 && opts.cache.preload !== capPolicy.defaultPreload) {
          entry.preload = opts.cache.preload;
        }
        if (Object.keys(entry).length > 1) {
          homeEntries.push(entry);
        }
      } else if (opts.cache) {
        warnings.push(
          `capability "${id}" declares cache {${Object.keys(opts.cache).join(", ")}} but the host policy does not allow caching it; the override is ignored`
        );
      }
    };
    for (const cap of declaredCaps.values()) {
      addManifestCap(cap.id, cap.options);
    }
    if (controlsTargets.length > 0 && !declaredCaps.has("query.controls")) {
      const mergedCreds = /* @__PURE__ */ new Set();
      const mergedDatasets = /* @__PURE__ */ new Set();
      const perTargetSessions = [];
      const tunnelKeys = /* @__PURE__ */ new Set();
      const tunnelByKey = /* @__PURE__ */ new Map();
      const probeOrigins = /* @__PURE__ */ new Set();
      const tunnelModes = /* @__PURE__ */ new Set();
      for (const t of controlsTargets) {
        const refs = resolveSessionRefs(t.options.session);
        perTargetSessions.push(new Map(refs.map((r) => [`${r.accountId}/${r.sessionId}`, r])));
        for (const r of refs) {
          for (const c of sessionCredentialClosure(`${r.accountId}/${r.sessionId}`)) mergedCreds.add(c);
        }
        for (const c of t.options.credentials ?? []) mergedCreds.add(resolveCredentialAddress(c));
        for (const d of t.options.datasets ?? []) {
          mergedDatasets.add(typeof d === "string" ? d : d.id);
        }
        const resolved = resolveTunnelRef(t.options.tunnel);
        const tKey = resolved ? `${resolved.tunnelPackageId ?? "@self"}/${resolved.tunnelId}` : void 0;
        tunnelKeys.add(tKey);
        if (tKey && resolved) {
          tunnelByKey.set(
            tKey,
            resolved.tunnelPackageId ? { packageId: resolved.tunnelPackageId, tunnelId: resolved.tunnelId } : resolved.tunnelId
          );
        }
        probeOrigins.add(t.options.directProbeOrigin);
        tunnelModes.add(t.options.tunnelMode);
      }
      const firstSessions = perTargetSessions[0];
      const commonSessions = [...firstSessions.entries()].filter(([key]) => perTargetSessions.every((m) => m.has(key))).map(([, ref]) => ref);
      const unanimousKey = tunnelKeys.size === 1 ? [...tunnelKeys][0] : void 0;
      const unanimousTunnel = unanimousKey ? tunnelByKey.get(unanimousKey) : void 0;
      const unanimousProbeOrigin = unanimousTunnel && probeOrigins.size === 1 ? [...probeOrigins][0] : void 0;
      const unanimousTunnelMode = unanimousTunnel && tunnelModes.size === 1 ? [...tunnelModes][0] : void 0;
      addManifestCap("query.controls", {
        credentials: [...mergedCreds],
        ...commonSessions.length > 0 ? { session: commonSessions } : {},
        ...mergedDatasets.size > 0 ? { datasets: [...mergedDatasets] } : {},
        ...unanimousTunnel ? { tunnel: unanimousTunnel } : {},
        ...unanimousProbeOrigin ? { directProbeOrigin: unanimousProbeOrigin } : {},
        ...unanimousTunnelMode ? { tunnelMode: unanimousTunnelMode } : {}
      });
    }
    if (typeof classroomPrefetchTarget?.options.prefetch === "function" && !declaredCaps.has("classroom.prefetch")) {
      addManifestCap("classroom.prefetch", {});
    }
    if (queryPrefetchTargets.length > 0 && !declaredCaps.has("query.prefetch")) {
      addManifestCap("query.prefetch", {});
    }
    if (needsManagedAccountSession) {
      const mergedAccountCreds = /* @__PURE__ */ new Set();
      const mergedAccountDatasets = /* @__PURE__ */ new Set();
      for (const account of accounts) {
        for (const c of account.credentials ?? []) mergedAccountCreds.add(resolveCredentialAddress(c));
        for (const s of account.sessions ?? []) {
          for (const c of s.credentials ?? []) mergedAccountCreds.add(resolveCredentialAddress(c));
        }
        for (const d of account.datasets ?? []) {
          mergedAccountDatasets.add(typeof d === "string" ? d : d.id);
        }
      }
      addManifestCap("account.session", {
        ...mergedAccountCreds.size > 0 ? { credentials: [...mergedAccountCreds] } : {},
        ...mergedAccountDatasets.size > 0 ? { datasets: [...mergedAccountDatasets] } : {}
      });
    }
    const httpOrigins = /* @__PURE__ */ new Set();
    const wsOrigins = /* @__PURE__ */ new Set();
    for (const raw of originSet) {
      if (raw.startsWith("wss://")) {
        const parsed = parseScriptOriginRule(raw.replace(/^wss:/, "https:"), { allowWildcards: false });
        wsOrigins.add(parsed.origin.replace(/^https:/, "wss:"));
      } else {
        const parsed = parseScriptOriginRule(raw);
        httpOrigins.add(parsed.origin);
      }
    }
    const normalizeTlsPolicy = (policy) => ({
      ...policy.pinnedCaAssets?.length ? { pinnedCaAssets: [...policy.pinnedCaAssets] } : {},
      ...policy.pinnedSha256?.length ? { pinnedSha256: [...policy.pinnedSha256] } : {},
      ...policy.allowExpired !== void 0 ? { allowExpired: policy.allowExpired } : {}
    });
    const manifestNetworkTls = [];
    const seenNetworkTlsOrigins = /* @__PURE__ */ new Set();
    for (const rule of spec.tls ?? []) {
      const { origin: rawOrigin, ...policy } = rule;
      const parsed = parseScriptOriginRule(rawOrigin);
      if (seenNetworkTlsOrigins.has(parsed.origin)) {
        throw new ScriptPackageError(
          "script_package_manifest_invalid",
          `duplicate TLS policy for origin "${parsed.origin}"`
        );
      }
      seenNetworkTlsOrigins.add(parsed.origin);
      manifestNetworkTls.push({ origin: parsed.origin, ...normalizeTlsPolicy(policy) });
    }
    const manifestTunnels = [];
    let hasCustomTls = manifestNetworkTls.length > 0;
    for (const tunnel of tunnels) {
      const endpoints = tunnel.endpoints.map((ep) => parseScriptTlsEndpointRule(ep).endpoint);
      const handler = tunnelHandlerNames.get(tunnel);
      const tunnelObj = {
        id: tunnel.id,
        endpoints,
        handler
      };
      if (tunnel.sessionCredential !== void 0) {
        tunnelObj.sessionCredential = resolveCredentialAddress(tunnel.sessionCredential);
      }
      if (tunnel.session !== void 0) {
        const [ref] = resolveSessionRefs(tunnel.session);
        if (ref) {
          tunnelObj.accountId = ref.accountId;
          tunnelObj.sessionId = ref.sessionId;
        }
      }
      if (tunnel.tls !== void 0) {
        hasCustomTls = true;
        tunnelObj.tls = normalizeTlsPolicy(tunnel.tls);
      }
      manifestTunnels.push(tunnelObj);
    }
    const localeResult = readLocalesDirectory(projectRoot, spec.defaultLocale);
    const localization = localeResult?.localization;
    if (localeResult) warnings.push(...localeResult.warnings);
    const manifestAccounts = [];
    let interactiveWebDeclared = false;
    const defaultDict = localization ? localization.messages[localization.defaultLocale] : void 0;
    for (const account of accounts) {
      if (account.authentication?.interactiveWeb) interactiveWebDeclared = true;
      const explicitName = account.name ?? defaultDict?.[`account.${account.id}.name`];
      const explicitInstructions = account.instructions ?? defaultDict?.[`account.${account.id}.instructions`];
      const tunnelRef = resolveTunnelRef(account.tunnel);
      const accObj = {
        id: account.id,
        ...explicitName ? { name: explicitName } : {},
        ...explicitInstructions ? { instructions: explicitInstructions } : {}
      };
      if (account.authentication) {
        accObj.authentication = {
          namespace: account.authentication.namespace,
          interactiveWeb: account.authentication.interactiveWeb
        };
      }
      if (account.directProbeOrigin) accObj.directProbeOrigin = account.directProbeOrigin;
      if (tunnelRef) {
        accObj.tunnelId = tunnelRef.tunnelId;
        if (tunnelRef.tunnelPackageId) accObj.tunnelPackageId = tunnelRef.tunnelPackageId;
        if (account.tunnelMode) accObj.tunnelMode = account.tunnelMode;
      } else if (account.tunnelMode) {
        throw new ScriptPackageError(
          "script_package_manifest_invalid",
          `account "${account.id}" declares tunnelMode without tunnel`
        );
      }
      if (account.sessions && account.sessions.length > 0) {
        accObj.sessions = account.sessions.map((s) => {
          const names = sessionHandlerNames.get(s);
          const reqs = (s.requires ?? []).map((r) => {
            if (ELECON_SESSION in r) {
              const ds = r;
              return { accountId: sessionOwner.get(ds) ?? ds.accountId, sessionId: ds.id };
            }
            return r;
          });
          const acquisitionKind = s.acquisition ?? (reqs.length > 0 ? "exchange" : "userInput");
          return {
            id: s.id,
            credentials: s.credentials.map(resolveCredentialAddress),
            verifyHandler: names.verify,
            acquisition: {
              id: s.methodId ?? (acquisitionKind === "exchange" ? "session-exchange" : "official-web"),
              kind: acquisitionKind,
              handler: names.acquire,
              ...reqs.length > 0 ? { requires: reqs } : {}
            }
          };
        });
      }
      manifestAccounts.push(accObj);
    }
    const browser = spec.permissions?.browser === true;
    const scanner = spec.permissions?.scanner === true;
    const tlsNotary = spec.permissions?.tlsNotary === true;
    const declaredInputs = new Set(
      spec.permissions?.deviceInputs ?? []
    );
    const detectedCaps = collectHostApiCapabilities(allBundledJs);
    const missingPerms = [];
    if ((detectedCaps.browser || interactiveWebDeclared) && !browser) {
      missingPerms.push("browser: true");
    }
    if (detectedCaps.scanner && !scanner) {
      missingPerms.push("scanner: true");
    }
    if (detectedCaps.tlsNotary && !tlsNotary) {
      missingPerms.push("tlsNotary: true");
    }
    const missingInputs = [...detectedCaps.deviceInputs].filter((i) => !declaredInputs.has(i)).sort();
    if (missingInputs.length > 0) {
      missingPerms.push(`deviceInputs: [${missingInputs.map((i) => JSON.stringify(i)).join(", ")}]`);
    }
    if (missingPerms.length > 0) {
      throw new ScriptPackageError(
        "script_package_permission_undeclared",
        `adapter "${spec.id}" uses host APIs not declared in permissions: add permissions: { ${missingPerms.join(", ")} }`
      );
    }
    const datasetsList = [...datasetMap.values()].map(
      (d) => d.kind === "storage" ? {
        id: d.id,
        kind: "storage",
        version: d.version,
        ttlSeconds: null,
        maxEntries: d.maxEntries,
        maxBytes: d.maxBytes
      } : {
        id: d.id,
        kind: "cache",
        version: d.version,
        ttlSeconds: d.ttlSeconds ?? 300,
        maxEntries: d.maxEntries,
        maxBytes: d.maxBytes
      }
    );
    const settingsList = [...new Map(settings.map((s) => [s.id, s])).values()].map((s) => ({
      id: s.id,
      dataset: s.dataset,
      key: s.key,
      kind: s.kind,
      label: s.label,
      description: s.description,
      ...s.maxBytes !== void 0 ? { maxBytes: s.maxBytes } : {}
    }));
    const manifest = {
      sdkVersion: 1,
      id: spec.id,
      version: spec.version,
      schoolId: spec.schoolId,
      name: spec.name,
      ...spec.school ? { school: spec.school } : {},
      ...spec.homeTitle ? { homeTitle: spec.homeTitle } : {},
      ...spec.dependencies?.length ? { dependencies: spec.dependencies } : {},
      network: {
        origins: [...httpOrigins],
        ...spec.ipAllow ? { ipAllow: spec.ipAllow } : {},
        ...manifestNetworkTls.length > 0 ? { tls: manifestNetworkTls } : {}
      },
      ...manifestTunnels.length > 0 ? { tunnels: manifestTunnels } : {},
      ...wsOrigins.size > 0 ? { websocketOrigins: [...wsOrigins] } : {},
      ...browser ? { browser: true } : {},
      ...scanner ? { scanner: true } : {},
      ...tlsNotary ? { tlsNotary: true } : {},
      ...declaredInputs.size > 0 ? { deviceInputs: [...declaredInputs] } : {},
      capabilities: manifestCapabilities,
      ...manifestAccounts.length > 0 ? { accounts: manifestAccounts } : {},
      ...homeEntries.length > 0 ? { home: homeEntries } : {},
      ...spec.cards?.length ? { cards: spec.cards } : {},
      ...spec.pages?.length ? { pages: spec.pages } : {},
      ...datasetsList.length > 0 ? { datasets: datasetsList } : {},
      ...settingsList.length > 0 ? { settings: { fields: settingsList } } : {},
      ...localization ? { localization } : {}
    };
    validateManifest(manifest);
    const nonAcademicOrigins = collectNonAcademicOrigins(
      manifest.network,
      manifest.websocketOrigins,
      manifest.tunnels
    );
    const permissions = [
      ...browser ? ["browser"] : [],
      ...scanner ? ["scanner"] : [],
      ...tlsNotary ? ["tlsNotary"] : [],
      ...[...declaredInputs].map((i) => `device:${i}`),
      ...manifestTunnels.map((t) => `tunnel:${t.id}`),
      ...hasCustomTls ? ["tls:custom"] : []
    ];
    summaries.push({
      id: spec.id,
      fileName: `${spec.id}.eleconpkg`,
      source: { manifest, source: compiledAdapterSource, assets },
      nonAcademicOrigins,
      permissions,
      warnings
    });
  }
  return summaries;
}
async function buildPackageProject(projectDirectory, options) {
  const projectRoot = resolve6(projectDirectory);
  const summaries = await compilePackageProject(projectRoot, options?.configPath);
  if (options?.outFile && summaries.length !== 1) {
    throw new ScriptPackageError(
      "script_package_usage",
      "--out requires a single-variant package; use --out-dir for multi-variant packages"
    );
  }
  const outDirectory = options?.outFile ? dirname4(resolve6(options.outFile)) : options?.outDir ? resolve6(options.outDir) : join5(projectRoot, "dist");
  let signedMap;
  if (options?.artifactDir) {
    const sources = new Map(summaries.map((s) => [s.fileName, s.source]));
    signedMap = schoolPackages(sources, options.artifactDir);
  } else {
    const keyPath = options?.keyPath ? resolve6(options.keyPath) : developmentKeyPath(projectRoot);
    const key = loadKey(keyPath, !options?.keyPath && !process.env.ELECON_SCRIPT_KEY);
    signedMap = /* @__PURE__ */ new Map();
    for (const item of summaries) {
      signedMap.set(item.fileName, signPrepared(item.source.manifest, schoolProject(item.source), key));
    }
  }
  await mkdir(outDirectory, { recursive: true });
  const writtenPaths = [];
  for (const [name, payload] of signedMap) {
    const target = options?.outFile ? resolve6(options.outFile) : join5(outDirectory, name);
    const temp = join5(dirname4(target), `.elecon-build-${randomBytes3(10).toString("hex")}.tmp`);
    try {
      await writeFile(temp, payload, { flag: "wx", mode: 384 });
      await rename(temp, target);
      writtenPaths.push(target);
    } finally {
      await rm(temp, { force: true });
    }
  }
  if (!options?.quiet) {
    for (const item of summaries) {
      const capsCount = item.source.manifest.capabilities.length;
      const perms = item.permissions.length > 0 ? item.permissions.join(", ") : "none";
      console.log(`✓ ${item.fileName} (${capsCount} capabilities · permissions: ${perms})`);
      if (item.nonAcademicOrigins.length > 0) {
        console.warn(`  ⚠ 非教育网域名 (non-edu origins): ${item.nonAcademicOrigins.join(", ")}`);
      }
      for (const warning of item.warnings) {
        console.warn(`  ⚠ ${warning}`);
      }
    }
  }
  if (options?.sync) {
    const debugCli = process.env.ELECON_DEBUG_CLI ?? (coreMonorepoRoot ? join5(coreMonorepoRoot, "scripts", "elecon-debug.py") : "");
    if (!debugCli || !existsSync5(debugCli)) {
      throw new ScriptPackageError(
        "script_package_usage",
        `Missing debug CLI (${debugCli || "set ELECON_DEBUG_CLI=/path/to/elecon-debug.py"})`
      );
    }
    for (const pkgPath of writtenPaths) {
      const cliArgs = [debugCli, ...options.serial ? ["--serial", options.serial] : [], "put", pkgPath];
      if (!options.quiet) console.log(`↻ Syncing ${pkgPath} to debug device...`);
      execFileSync("python3", cliArgs, { stdio: "inherit" });
    }
  }
  return signedMap;
}
var sdkIndexPath, sdkRuntimePath, stdlibModulePaths, TOP_LEVEL_ELECON_GUARD, CONTEXT_RECEIVERS, BROWSER_METHODS, invokedPath2;
var init_build = __esm({
  "tools/src/script/build.ts"() {
    "use strict";
    init_asset_paths();
    init_capability_policy();
    init_network();
    init_package();
    init_school_packages();
    init_sign();
    sdkIndexPath = resolveSdkPath("index.js");
    sdkRuntimePath = resolveSdkPath("runtime.js");
    stdlibModulePaths = {
      "elecon:html": resolveStdlibModulePath("html"),
      "elecon:net": resolveStdlibModulePath("net"),
      "elecon:crypto": resolveStdlibModulePath("crypto")
    };
    TOP_LEVEL_ELECON_GUARD = new Proxy(
      {},
      {
        get(_target, prop) {
          throw new ScriptPackageError(
            "script_package_top_level_elecon",
            `禁止在模块顶层调用运行时 elecon 接口 (elecon.${String(prop)})，请移入能力处理函数内调用`
          );
        }
      }
    );
    CONTEXT_RECEIVERS = /* @__PURE__ */ new Set(["ctx", "context", "elecon"]);
    BROWSER_METHODS = /* @__PURE__ */ new Set([
      "open",
      "interact",
      "evaluate",
      "text",
      "exists",
      "queryAll",
      "cookies",
      "setCookies",
      "waitFor",
      "setBusy"
    ]);
    invokedPath2 = process.argv[1];
    if (invokedPath2 && resolve6(invokedPath2) === fileURLToPath5(import.meta.url)) {
      const args = process.argv.slice(2);
      const callerDir = process.env.npm_lifecycle_event === "scripts:build" && process.env.INIT_CWD ? process.env.INIT_CWD : process.cwd();
      let projectDir = callerDir;
      let outDir;
      let outFile;
      let keyPath;
      let configPath;
      let sync = false;
      let serial;
      for (let i = 0; i < args.length; i++) {
        const arg = args[i];
        if (arg === "--project" && args[i + 1]) projectDir = resolve6(callerDir, args[++i]);
        else if (arg === "--out-dir" && args[i + 1]) outDir = resolve6(callerDir, args[++i]);
        else if (arg === "--out" && args[i + 1]) outFile = resolve6(callerDir, args[++i]);
        else if (arg === "--key" && args[i + 1]) keyPath = resolve6(callerDir, args[++i]);
        else if (arg === "--config" && args[i + 1]) configPath = args[++i];
        else if (arg === "--sync") sync = true;
        else if (arg === "--serial" && args[i + 1]) serial = args[++i];
        else {
          console.error(
            `Usage: elecon-build [--project <dir>] [--out-dir <dir>] [--out <file>] [--key <pem>] [--config <file>] [--sync] [--serial <id>] (got ${arg})`
          );
          process.exitCode = 1;
          process.exit(1);
        }
      }
      buildPackageProject(projectDir, { outDir, outFile, keyPath, configPath, sync, serial }).catch((err) => {
        console.error(err instanceof Error ? err.message : "script_package_build_failed");
        process.exitCode = 1;
      });
    }
  }
});

// tools/src/script/cli.ts
import { existsSync as existsSync7, readdirSync as readdirSync3, readFileSync as readFileSync6, realpathSync as realpathSync2, statSync } from "node:fs";
import { join as join7, resolve as resolve8 } from "node:path";
import { fileURLToPath as fileURLToPath7 } from "node:url";

// tools/src/schema/contract.ts
init_asset_paths();
import { readdirSync, readFileSync } from "node:fs";
import { join as join2 } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
var contractDir = resolveContractDir();
function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}
function loadContract() {
  const ajv2 = new Ajv2020({ allErrors: true, strict: false });
  addFormats(ajv2);
  const registryRaw = readJson(
    join2(contractDir, "capability", "registry.json")
  );
  const schemaDir = join2(contractDir, "schema");
  for (const file of readdirSync(schemaDir)) {
    if (!file.endsWith(".schema.json")) continue;
    const schema2 = readJson(join2(schemaDir, file));
    const id = typeof schema2.$id === "string" ? schema2.$id : void 0;
    if (id && !ajv2.getSchema(id)) {
      ajv2.addSchema(schema2);
    }
  }
  const schemaVersions = /* @__PURE__ */ new Map();
  for (const entry of Object.values(registryRaw.capabilities)) {
    for (const descriptor of [entry.emits, entry.params]) {
      if (!descriptor) continue;
      const current = ajv2.getSchema(descriptor.schema);
      if (current) schemaVersions.set(`${descriptor.schema}\0${descriptor.schemaVersion}`, current);
    }
  }
  return {
    registry: registryRaw.capabilities,
    schemaFor: (id, version) => version == null ? ajv2.getSchema(id) : schemaVersions.get(`${id}\0${version}`)
  };
}

// tools/src/script/cli.ts
init_asset_paths();
init_build();

// tools/src/script/init.ts
init_asset_paths();
import { existsSync as existsSync6, mkdirSync as mkdirSync3, writeFileSync as writeFileSync3 } from "node:fs";
import { join as join6, relative as relative3, resolve as resolve7 } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath as fileURLToPath6 } from "node:url";
var STUDENT_TYPE_LABELS = {
  undergraduate: "本科生",
  postgraduate: "研究生",
  general: "通用"
};
function scaffoldSchoolPackage(opts) {
  const dir = resolve7(opts.targetDir);
  const idPattern = /^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/;
  if (!idPattern.test(opts.schoolId)) {
    throw new Error(`Invalid schoolId: ${opts.schoolId}`);
  }
  const typeLabel = STUDENT_TYPE_LABELS[opts.studentTypeId];
  const fullSchoolId = opts.studentTypeId === "general" ? opts.schoolId : `${opts.schoolId}_${opts.studentTypeId}`;
  const packageId = opts.packageId ?? (opts.studentTypeId === "general" ? `school-${opts.schoolId}` : `school-${opts.schoolId}-${opts.studentTypeId}`);
  if (!idPattern.test(packageId)) {
    throw new Error(`Invalid packageId: ${packageId}`);
  }
  const displayName = opts.studentTypeId === "general" ? opts.schoolName : `${opts.schoolName}（${typeLabel}）`;
  const configPath = join6(dir, "elecon.package.ts");
  if (existsSync6(configPath)) {
    throw new Error(`Project already initialized: ${configPath}`);
  }
  mkdirSync3(join6(dir, "src"), { recursive: true });
  mkdirSync3(join6(dir, "locales"), { recursive: true });
  const portalOrigin = `https://www.${opts.schoolId}.edu.cn`;
  const packageTs = `import { defineAdapter } from "@elecon/sdk";

export default defineAdapter({
  id: ${JSON.stringify(packageId)},
  version: "0.1.0",
  schoolId: ${JSON.stringify(fullSchoolId)},
  name: ${JSON.stringify(displayName)},
  school: {
    id: ${JSON.stringify(opts.schoolId)},
    name: ${JSON.stringify(opts.schoolName)},
    type: { id: ${JSON.stringify(opts.studentTypeId)}, name: ${JSON.stringify(typeLabel)} },
  },
  origins: [${JSON.stringify(portalOrigin)}],
  capabilities: {
    "notice.list": async (ctx, params) => (await import("./src/notices.js")).listNotices(ctx, params),
  },
});
`;
  const toPosix = (p) => p.replaceAll("\\", "/");
  const sdkTypesAbs = resolveSdkPath("index.d.ts");
  const sdkTestingTypesAbs = resolveSdkPath("testing.d.ts");
  const compilerOptions = {
    target: "ES2022",
    module: "ESNext",
    moduleResolution: "Bundler",
    lib: ["ES2022"],
    types: [],
    strict: true,
    skipLibCheck: true,
    noEmit: true
  };
  if (coreMonorepoRoot !== null) {
    const insideCoreRepo = !relative3(coreMonorepoRoot, dir).startsWith("..");
    compilerOptions.paths = {
      "@elecon/sdk": [insideCoreRepo ? toPosix(relative3(dir, sdkTypesAbs)) : sdkTypesAbs],
      "@elecon/sdk/testing": [
        insideCoreRepo ? toPosix(relative3(dir, sdkTestingTypesAbs)) : sdkTestingTypesAbs
      ]
    };
  }
  const tsconfigJson = `${JSON.stringify(
    {
      compilerOptions,
      include: ["elecon.package.ts", "src/**/*.ts"]
    },
    null,
    2
  )}
`;
  const noticesTs = `import { type CapabilityFn, errors } from "@elecon/sdk";

const PORTAL_ORIGIN = ${JSON.stringify(portalOrigin)};

export const listNotices: CapabilityFn<"notice.list"> = async (_ctx, _params) => {
  const res = await fetch(\`\${PORTAL_ORIGIN}/\`);
  if (res.status >= 500) throw errors.unavailable({ retryAfter: 60 });
  if (!res.ok) throw errors.business("portal_closed", "当前无法读取通知列表");
  return { items: [] };
};
`;
  const zhJson = `${JSON.stringify(
    {
      "error.portal_closed": "当前无法读取学校通知列表，请稍后再试"
    },
    null,
    2
  )}
`;
  writeFileSync3(join6(dir, "tsconfig.json"), tsconfigJson, "utf8");
  writeFileSync3(configPath, packageTs, "utf8");
  writeFileSync3(join6(dir, "src", "notices.ts"), noticesTs, "utf8");
  writeFileSync3(join6(dir, "locales", "zh.json"), zhJson, "utf8");
  return {
    packageId,
    files: ["tsconfig.json", "elecon.package.ts", "src/notices.ts", "locales/zh.json"]
  };
}
async function runInitCli(args) {
  const caller = process.env.npm_lifecycle_event === "scripts:init" && process.env.INIT_CWD ? process.env.INIT_CWD : process.cwd();
  const allowedFlags = /* @__PURE__ */ new Set(["--dir", "--school-id", "--school-name", "--name", "--type", "--id"]);
  const flags = /* @__PURE__ */ new Map();
  let yes = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--yes" || arg === "-y") {
      yes = true;
    } else if (allowedFlags.has(arg) && args[i + 1] && !args[i + 1].startsWith("--")) {
      flags.set(arg, args[++i]);
    } else {
      throw new Error(
        "Usage: elecon-init [--dir <path>] [--school-id <id>] [--school-name|--name <name>] [--type undergraduate|postgraduate|general] [--id <packageId>] [--yes]"
      );
    }
  }
  let schoolId = flags.get("--school-id") ?? "";
  let schoolName = flags.get("--school-name") ?? flags.get("--name") ?? "";
  let rawType = flags.get("--type") ?? "";
  let packageId = flags.get("--id");
  let targetDir = flags.get("--dir");
  if (!yes && (!schoolId || !schoolName)) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    try {
      if (!schoolId) schoolId = (await rl.question("学校标识 (如 xidian): ")).trim() || "example";
      if (!schoolName) schoolName = (await rl.question("学校名称 (如 示例大学): ")).trim() || "示例大学";
      if (!rawType) {
        rawType = (await rl.question("培养类型 [undergraduate/postgraduate/general] (默认 undergraduate): ")).trim() || "undergraduate";
      }
      if (!packageId) {
        const suggested = rawType === "general" ? `school-${schoolId}` : `school-${schoolId}-${rawType}`;
        packageId = (await rl.question(`包标识 (默认 ${suggested}): `)).trim() || suggested;
      }
      if (!targetDir) {
        targetDir = (await rl.question(`目标目录 (默认 ./${schoolId}): `)).trim() || schoolId;
      }
    } finally {
      rl.close();
    }
  } else {
    schoolId ||= "example";
    schoolName ||= "示例大学";
    rawType ||= "undergraduate";
    targetDir ||= schoolId;
  }
  if (!["undergraduate", "postgraduate", "general"].includes(rawType)) {
    throw new Error(`Unsupported student type: ${rawType}`);
  }
  const resolvedDir = resolve7(caller, targetDir);
  const result = scaffoldSchoolPackage({
    targetDir: resolvedDir,
    schoolId,
    schoolName,
    studentTypeId: rawType,
    packageId
  });
  console.log(`✓ 已初始化 ${result.packageId} (${resolvedDir})`);
  for (const f of result.files) console.log(`  + ${f}`);
}
var invokedPath3 = process.argv[1];
if (invokedPath3 && resolve7(invokedPath3) === fileURLToPath6(import.meta.url)) {
  runInitCli(process.argv.slice(2)).catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  });
}

// tools/src/script/cli.ts
init_package();
init_school_packages();
init_sign();
var HELP = `elecon — Elecon script package CLI (elecon-script/1 · sdkVersion=1)

Usage:
  elecon init [options]                          Scaffold a new @elecon/sdk adapter project
  elecon check [--config <file>] [dir...]        Compile & statically verify adapter project(s) (no key required)
  elecon build [--project <dir>] [--out-dir <dir> | --out <file>] [--key <pem>] [--config <file>] [--sync]
  elecon package [--project <dir> | --manifest <file> --source <file>] ...
  elecon sign | keygen | prepare | assemble | inspect [options]
`;
function hasPackageEntry(dir) {
  return existsSync7(join7(dir, "elecon.package.ts")) || existsSync7(join7(dir, "elecon.package.mts")) || existsSync7(join7(dir, "elecon.package.js")) || existsSync7(join7(dir, "elecon.package.mjs"));
}
function discoverProjects(targets, cwd) {
  const inputs = targets.length > 0 ? targets : [cwd];
  const resolved = [];
  for (const target of inputs) {
    const abs = resolve8(cwd, target);
    if (!existsSync7(abs) || !statSync(abs).isDirectory()) {
      throw new ScriptPackageError("script_package_usage", `Project directory not found: ${target}`);
    }
    if (hasPackageEntry(abs)) {
      resolved.push(abs);
      continue;
    }
    const children = readdirSync3(abs, { withFileTypes: true }).filter((entry) => entry.isDirectory() && !entry.name.startsWith(".") && !entry.name.startsWith("_")).map((entry) => join7(abs, entry.name)).filter(hasPackageEntry).sort();
    if (children.length === 0) {
      throw new ScriptPackageError(
        "script_package_usage",
        `No elecon.package.{ts,js} found in ${target} or its immediate subdirectories`
      );
    }
    resolved.push(...children);
  }
  return resolved;
}
async function runCheck(args, cwd) {
  let configPath;
  let verifySigned = false;
  const targets = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--config" && args[i + 1]) {
      configPath = args[++i];
    } else if (arg === "--verify-signed") {
      verifySigned = true;
    } else if (arg === "--help" || arg === "-h") {
      console.log(HELP);
      return;
    } else if (arg.startsWith("--")) {
      throw new ScriptPackageError("script_package_usage", `Unknown option for check: ${arg}`);
    } else {
      targets.push(arg);
    }
  }
  const projects = discoverProjects(targets, cwd);
  const seenIds = /* @__PURE__ */ new Map();
  let totalVariants = 0;
  for (const projectDir of projects) {
    const summaries = await compilePackageProject(projectDir, configPath);
    for (const item of summaries) {
      totalVariants += 1;
      const id = item.source.manifest.id;
      const prev = seenIds.get(id);
      if (prev) {
        throw new ScriptPackageError(
          "script_package_duplicate_id",
          `Duplicate package id ${id} in ${prev} and ${projectDir}`
        );
      }
      seenIds.set(id, projectDir);
      const capsCount = item.source.manifest.capabilities.length;
      const perms = item.permissions.length > 0 ? item.permissions.join(", ") : "none";
      console.log(
        `✓ ${id}@${item.source.manifest.version} (${capsCount} capabilities · permissions: ${perms})`
      );
      if (item.nonAcademicOrigins.length > 0) {
        console.warn(`  ⚠ 非教育网域名 (non-edu origins): ${item.nonAcademicOrigins.join(", ")}`);
      }
      for (const warning of item.warnings) {
        console.warn(`  ⚠ ${warning}`);
      }
      if (verifySigned) {
        const signedPath = join7(projectDir, "signed", item.fileName);
        if (existsSync7(signedPath)) {
          const verified = verifyPackage(readFileSync6(signedPath));
          const expected = preparePackage(
            item.source.manifest,
            schoolProject(item.source),
            verified.desc.publicKey
          );
          if (!verified.payload.equals(expected)) {
            throw new ScriptPackageError(
              "script_package_signed_drift",
              `Signed artifact ${signedPath} does not match compiled source`
            );
          }
          console.log(`  ✓ signed artifact verified (${signedPath})`);
        }
      }
    }
  }
  console.log(`Checked ${projects.length} project(s), ${totalVariants} variant(s).`);
}
async function runBuild(args, cwd) {
  let projectDir = cwd;
  let outDir;
  let outFile;
  let keyPath;
  let configPath;
  let sync = false;
  let serial;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--project" && args[i + 1]) projectDir = resolve8(cwd, args[++i]);
    else if (arg === "--out-dir" && args[i + 1]) outDir = resolve8(cwd, args[++i]);
    else if (arg === "--out" && args[i + 1]) outFile = resolve8(cwd, args[++i]);
    else if (arg === "--key" && args[i + 1]) keyPath = resolve8(cwd, args[++i]);
    else if (arg === "--config" && args[i + 1]) configPath = args[++i];
    else if (arg === "--sync") sync = true;
    else if (arg === "--serial" && args[i + 1]) serial = args[++i];
    else if (arg === "--help" || arg === "-h") {
      console.log(HELP);
      return;
    } else {
      throw new ScriptPackageError("script_package_usage", `Unknown option for build: ${arg}`);
    }
  }
  await buildPackageProject(projectDir, { outDir, outFile, keyPath, configPath, sync, serial });
}
async function runEleconCli(argv, cwd = process.cwd()) {
  const [command, ...rest] = argv;
  if (!command || command === "--help" || command === "-h") {
    console.log(HELP);
    return;
  }
  if (command === "init") {
    await runInitCli(rest);
    return;
  }
  if (command === "check") {
    await runCheck(rest, cwd);
    return;
  }
  if (command === "build") {
    await runBuild(rest, cwd);
    return;
  }
  if (command === "package") {
    if (rest.includes("--project") || rest.some((a) => a.startsWith("--project="))) {
      await runBuild(rest, cwd);
    } else {
      packageScriptFiles(rest);
      console.log("script_package_created");
    }
    return;
  }
  if (["sign", "keygen", "prepare", "assemble", "inspect"].includes(command)) {
    const result = signingCli([command, ...rest]);
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  throw new ScriptPackageError("script_package_usage", `Unknown command: ${command}`);
}
function isMainInvocation() {
  const invoked = process.argv[1];
  if (!invoked) return false;
  try {
    return realpathSync2(invoked) === realpathSync2(fileURLToPath7(import.meta.url));
  } catch {
    return resolve8(invoked) === fileURLToPath7(import.meta.url);
  }
}
if (isMainInvocation()) {
  runEleconCli(process.argv.slice(2)).catch((error) => {
    const msg = error instanceof ScriptPackageError && error.detail ? `${error.code}: ${error.detail}` : error instanceof Error ? error.message : String(error);
    console.error(msg);
    process.exitCode = 1;
  });
}
export {
  ScriptPackageError,
  buildPackageProject,
  compilePackageProject,
  coreMonorepoRoot,
  inspectSignedPackage,
  isCoreMonorepo,
  loadContract,
  loadKey,
  packageScriptFiles,
  preparePackage,
  publisherKey,
  resolveContractDir,
  resolveContractPath,
  resolveSdkDir,
  resolveSdkPath,
  resolveStdlibDir,
  resolveStdlibModulePath,
  runEleconCli,
  scaffoldSchoolPackage,
  schoolProject,
  signPrepared,
  signingCli,
  validateManifest,
  verifyPackage
};
