// Official offline test harness for `@elecon/sdk` school scripts.
// Faithfully mirrors host `EleconContext` semantics: Plan A Web-standard fetch/Response,
// scoped credentials with flush/entry/allowlist checks, strict JSON storage/cache
// (omitting undefined object properties, rejecting NaN/functions/symbols/cycles),
// package assets with SHA-256 stat + readBytes/readText/readJSON, logs & clock.
import { createHash } from "node:crypto";
import { errors } from "./runtime.js";

/** Validates a value under QuickJS host strict-JSON rules (matching runtime_bootstrap.dart). */
export function assertSerializableOutput(value, code = "non_json_output") {
  let nodes = 0;
  const seen = new Set();
  const walk = (v, depth) => {
    if (++nodes > 100000 || depth > 64) {
      throw Object.assign(new Error("output_limit"), { code: "output_limit" });
    }
    if (v === null || typeof v === "string" || typeof v === "boolean") return;
    if (typeof v === "number" && Number.isFinite(v)) return;
    if (typeof v === "object") {
      if (seen.has(v)) throw Object.assign(new Error(code), { code });
      seen.add(v);
      if (Array.isArray(v)) {
        for (let i = 0; i < v.length; i++) {
          if (!Object.hasOwn(v, i)) throw Object.assign(new Error(code), { code });
          walk(v[i], depth + 1);
        }
      } else {
        const proto = Object.getPrototypeOf(v);
        if (proto !== Object.prototype && proto !== null) {
          throw Object.assign(new Error(code), { code });
        }
        if (Object.getOwnPropertySymbols(v).length) {
          throw Object.assign(new Error(code), { code });
        }
        for (const k of Object.keys(v)) {
          const desc = Object.getOwnPropertyDescriptor(v, k);
          if (!desc || !("value" in desc)) throw Object.assign(new Error(code), { code });
          if (desc.value === undefined) continue;
          walk(desc.value, depth + 1);
        }
      }
      seen.delete(v);
      return;
    }
    throw Object.assign(new Error(code), { code });
  };
  walk(value, 0);
  return JSON.parse(JSON.stringify(value));
}

class MockHeaders {
  #values = new Map();

  constructor(init = {}) {
    if (init instanceof MockHeaders || (typeof Headers !== "undefined" && init instanceof Headers)) {
      for (const [k, v] of init.entries()) this.append(k, v);
      return;
    }
    if (init && typeof init === "object") {
      if (typeof init[Symbol.iterator] === "function") {
        for (const [k, v] of init) this.append(k, v);
        return;
      }
      for (const [rawKey, rawVal] of Object.entries(init)) {
        if (Array.isArray(rawVal)) {
          for (const item of rawVal) this.append(rawKey, String(item));
        } else if (rawVal !== undefined && rawVal !== null) {
          this.append(rawKey, String(rawVal));
        }
      }
    }
  }

  append(name, value) {
    const key = String(name).toLowerCase();
    const text = String(value);
    const list = this.#values.get(key) ?? [];
    list.push(text);
    this.#values.set(key, list);
  }

  set(name, value) {
    this.#values.set(String(name).toLowerCase(), [String(value)]);
  }

  delete(name) {
    this.#values.delete(String(name).toLowerCase());
  }

  get(name) {
    const list = this.#values.get(String(name).toLowerCase());
    return list ? list.join(", ") : null;
  }

  has(name) {
    return this.#values.has(String(name).toLowerCase());
  }

  getSetCookie() {
    return [...(this.#values.get("set-cookie") ?? [])];
  }

  *entries() {
    for (const key of [...this.#values.keys()].sort()) {
      const list = this.#values.get(key);
      if (key === "set-cookie") {
        for (const item of list) yield [key, item];
      } else {
        yield [key, list.join(", ")];
      }
    }
  }

  *keys() {
    for (const [k] of this.entries()) yield k;
  }

  *values() {
    for (const [, v] of this.entries()) yield v;
  }

  [Symbol.iterator]() {
    return this.entries();
  }

  forEach(cb, thisArg) {
    for (const [k, v] of this) cb.call(thisArg, v, k, this);
  }
}

export function createMockResponse(spec = {}, fallbackUrl = "") {
  if (spec && typeof spec.text === "function" && typeof spec.json === "function" && typeof spec.clone === "function") {
    return spec;
  }
  const status = spec.status ?? 200;
  const statusText = spec.statusText ?? "";
  const headers = new MockHeaders(spec.headers ?? {});
  const url = spec.url ?? fallbackUrl;
  let bytes;
  if (spec.bytes instanceof Uint8Array) {
    bytes = new Uint8Array(spec.bytes);
  } else if (spec.json !== undefined) {
    const encoded = JSON.stringify(spec.json);
    if (!headers.has("content-type")) headers.append("content-type", "application/json");
    bytes = new TextEncoder().encode(encoded);
  } else {
    const textValue = typeof spec.body === "string" ? spec.body : "";
    bytes = new TextEncoder().encode(textValue);
  }
  const makeResp = (buf) => {
    let used = false;
    const consume = () => {
      if (used) throw new TypeError("Body already consumed");
      used = true;
      return buf.slice();
    };
    return {
      status,
      statusText,
      type: "basic",
      ok: status >= 200 && status < 300,
      url,
      headers,
      get bodyUsed() {
        return used;
      },
      async text() {
        return new TextDecoder().decode(consume());
      },
      async json() {
        return JSON.parse(await this.text());
      },
      async arrayBuffer() {
        return consume().buffer;
      },
      async bytes() {
        return consume();
      },
      clone() {
        if (used) throw new TypeError("Body already consumed");
        return makeResp(buf.slice());
      },
    };
  };
  return makeResp(bytes);
}

function createCredentialStore(initial = {}, nowFn = () => Date.now(), allowedCredentials = null, onFlush = null) {
  const entries = new Map();
  let flushCount = 0;
  const allowedSet = allowedCredentials
    ? new Set(allowedCredentials.map((c) => (typeof c === "string" ? c : c.address)))
    : null;
  const makeAddr = (key, namespace = "default") => `${namespace}/${key}`;
  const assertAllowed = (addr) => {
    if (allowedSet && !allowedSet.has(addr)) {
      throw Object.assign(new Error("credential_scope_mismatch"), { code: "credential_scope_mismatch" });
    }
  };

  for (const [address, raw] of Object.entries(initial)) {
    const slash = address.indexOf("/");
    const namespace = slash > 0 ? address.slice(0, slash) : "default";
    const key = slash > 0 ? address.slice(slash + 1) : address;
    const value = typeof raw === "string" ? raw : JSON.stringify(raw);
    entries.set(makeAddr(key, namespace), {
      id: makeAddr(key, namespace),
      namespace,
      key,
      value,
      type: "token",
      scope: [],
      expiresAt: null,
      expired: false,
      updatedAt: nowFn(),
    });
  }

  const credentials = {
    entries,
    get flushCount() {
      return flushCount;
    },
    async get(key, options = {}) {
      const addr = makeAddr(key, options?.namespace ?? "default");
      assertAllowed(addr);
      const rec = entries.get(addr);
      return rec ? { ...rec } : null;
    },
    async set(key, value, options = {}) {
      const namespace = options?.namespace ?? "default";
      const addr = makeAddr(key, namespace);
      assertAllowed(addr);
      const prev = entries.get(addr);
      entries.set(addr, {
        id: addr,
        namespace,
        key,
        value: String(value),
        type: options?.type ?? prev?.type ?? "token",
        scope: options?.scope ?? prev?.scope ?? [],
        expiresAt: options?.expiresAt !== undefined ? options.expiresAt : (prev?.expiresAt ?? null),
        expired: false,
        updatedAt: nowFn(),
      });
    },
    async delete(key, options = {}) {
      const addr = makeAddr(key, options?.namespace ?? "default");
      assertAllowed(addr);
      entries.delete(addr);
    },
    async list(options = {}) {
      if (allowedSet) {
        throw Object.assign(new Error("credential_scope_mismatch"), { code: "credential_scope_mismatch" });
      }
      const namespace = options?.namespace;
      const out = [];
      for (const rec of entries.values()) {
        if (!namespace || rec.namespace === namespace) out.push({ ...rec });
      }
      return out;
    },
    async flush() {
      flushCount++;
      if (typeof onFlush === "function") await onFlush();
    },
    open(namespace) {
      return {
        entry: (key) => credentials.get(key, { namespace }),
        get: async (key) => (await credentials.get(key, { namespace }))?.value ?? null,
        getJSON: async (key) => {
          const rec = await credentials.get(key, { namespace });
          return rec === null ? null : JSON.parse(rec.value);
        },
        set: (key, value, options) => credentials.set(key, value, { ...(options ?? {}), namespace }),
        setJSON: (key, value, options) =>
          credentials.set(
            key,
            JSON.stringify(assertSerializableOutput(value, "invalid_credential_value")),
            { ...(options ?? {}), namespace },
          ),
        delete: (key) => credentials.delete(key, { namespace }),
        flush: () => credentials.flush(),
      };
    },
  };
  return credentials;
}

function createDataStores(nowFn, initialStorage = {}, initialCache = {}) {
  const storageRecords = new Map();
  const cacheRecords = new Map();

  for (const [id, map] of Object.entries(initialStorage)) {
    for (const [key, value] of Object.entries(map ?? {})) {
      storageRecords.set(`${id}:${key}`, {
        key,
        value: assertSerializableOutput(value, "data_invalid_request"),
        fetchedAt: nowFn(),
        freshUntil: null,
      });
    }
  }
  for (const [id, map] of Object.entries(initialCache)) {
    for (const [key, value] of Object.entries(map ?? {})) {
      cacheRecords.set(`${id}:${key}`, {
        key,
        value: assertSerializableOutput(value, "data_invalid_request"),
        fetchedAt: nowFn(),
        freshUntil: nowFn() + 300_000,
      });
    }
  }

  const openBucket = (records, id, isCache) => ({
    async entry(key) {
      const row = records.get(`${id}:${key}`);
      if (!row) return null;
      if (row.freshUntil !== null && row.freshUntil <= nowFn()) {
        records.delete(`${id}:${key}`);
        return null;
      }
      return structuredClone(row);
    },
    async get(key) {
      return (await this.entry(key))?.value ?? null;
    },
    async set(key, value, options) {
      const sanitized = assertSerializableOutput(value, "data_invalid_request");
      const ttl = isCache ? (options?.ttlSeconds ?? 300) : null;
      records.set(`${id}:${key}`, {
        key,
        value: sanitized,
        fetchedAt: nowFn(),
        freshUntil: ttl === null ? null : nowFn() + ttl * 1000,
      });
    },
    async delete(key) {
      records.delete(`${id}:${key}`);
    },
    async list({ prefix = "", afterKey = "", limit = 32 } = {}) {
      const out = [];
      for (const [addr, row] of [...records].sort(([a], [b]) => a.localeCompare(b))) {
        if (!addr.startsWith(`${id}:`)) continue;
        if (!row.key.startsWith(prefix) || row.key <= afterKey) continue;
        const fresh = await this.entry(row.key);
        if (fresh) out.push(fresh);
      }
      return out.slice(0, limit);
    },
    ...(isCache
      ? {
          async getOrLoad(key, load, options) {
            const existing = await this.get(key);
            if (existing !== null) return existing;
            const loaded = await load();
            await this.set(key, loaded, options);
            return loaded;
          },
        }
      : {
          async save(key, value) {
            await this.set(key, value);
          },
          async remove(key) {
            await this.delete(key);
          },
        }),
  });

  return {
    storageRecords,
    cacheRecords,
    storage: { open: (id) => openBucket(storageRecords, id, false) },
    cache: { open: (id) => openBucket(cacheRecords, id, true) },
  };
}

/**
 * Creates a self-contained mock `EleconContext` for offline Node unit tests.
 */
export function createMockContext(options = {}) {
  let currentNow = typeof options.now === "number" ? options.now : 1_760_000_000_000;
  const nowFn = typeof options.now === "function" ? options.now : () => currentNow;
  const logs = [];
  const fetchCalls = [];
  const accountReports = [];

  const credentials = createCredentialStore(
    options.credentials ?? {},
    nowFn,
    options.allowedCredentials ?? null,
    options.onCredentialsFlush ?? null,
  );
  const data = createDataStores(nowFn, options.storage ?? {}, options.cache ?? {});

  const fetchImpl = async (input, init = {}) => {
    const isReq = input && typeof input === "object" && "url" in input && !(input instanceof URL);
    const urlStr = isReq ? String(input.url) : String(input);
    const mergedInit = isReq
      ? {
          method: input.method,
          headers: Object.fromEntries(input.headers?.entries?.() ?? []),
          redirect: input.redirect,
          signal: input.signal,
          ...init,
        }
      : init;
    if (mergedInit?.signal?.aborted) {
      throw mergedInit.signal.reason ?? Object.assign(new Error("The operation was aborted"), { name: "AbortError" });
    }
    if (
      mergedInit?.tunnel !== undefined &&
      !["default", "direct", "tunnel"].includes(mergedInit.tunnel)
    ) {
      throw Object.assign(new TypeError("Invalid tunnel option"), { code: "invalid_fetch" });
    }
    if (
      mergedInit?.timeoutMs !== undefined &&
      (!Number.isInteger(mergedInit.timeoutMs) || mergedInit.timeoutMs < 500 || mergedInit.timeoutMs > 30000)
    ) {
      throw Object.assign(new TypeError("Invalid timeoutMs option"), { code: "invalid_fetch" });
    }
    fetchCalls.push({ url: urlStr, init: mergedInit });
    if (typeof options.fetch === "function") {
      const raw = await options.fetch(urlStr, mergedInit);
      return createMockResponse(raw, urlStr);
    }
    if (options.routes && typeof options.routes === "object") {
      const hit = options.routes[urlStr];
      if (hit !== undefined) {
        const resolved = typeof hit === "function" ? await hit(urlStr, mergedInit) : hit;
        return createMockResponse(resolved, urlStr);
      }
    }
    throw new Error(`Unexpected mock fetch: ${mergedInit?.method ?? "GET"} ${urlStr}`);
  };

  const assetsMap = new Map();
  for (const [path, content] of Object.entries(options.assets ?? {})) {
    assetsMap.set(path, content instanceof Uint8Array ? content : new TextEncoder().encode(String(content)));
  }

  const readBytes = async (path, range) => {
    const bytes = assetsMap.get(path);
    if (!bytes) throw Object.assign(new Error("asset_not_found"), { code: "asset_not_found" });
    const offset = range?.offset ?? 0;
    const length = range?.length;
    const end = length === undefined ? bytes.byteLength : Math.min(bytes.byteLength, offset + length);
    return bytes.slice(offset, end);
  };
  const readText = async (path, range) => new TextDecoder("utf-8", { fatal: true }).decode(await readBytes(path, range));

  const ctx = {
    locale: options.locale ?? "zh",
    now: () => nowFn(),
    setNow(nextMs) {
      currentNow = nextMs;
    },
    advanceNow(deltaMs) {
      currentNow += deltaMs;
      return currentNow;
    },
    log(level, message) {
      logs.push({ level, message: String(message), at: nowFn() });
    },
    logs,
    fetchCalls,
    accountReports,
    fetch: fetchImpl,
    credentials,
    storage: data.storage,
    cache: data.cache,
    storageRecords: data.storageRecords,
    cacheRecords: data.cacheRecords,
    errors,
    accounts: {
      async report(accountId, payload) {
        accountReports.push({ accountId, ...payload });
      },
      ...(options.accounts ?? {}),
    },
    assets: {
      async stat(path) {
        const bytes = assetsMap.get(path);
        if (!bytes) throw Object.assign(new Error("asset_not_found"), { code: "asset_not_found" });
        const sha256 = createHash("sha256").update(bytes).digest("hex");
        return { size: bytes.byteLength, sha256 };
      },
      readBytes,
      readText,
      async readJSON(path) {
        return JSON.parse(await readText(path));
      },
    },
    ...(options.browser ? { browser: options.browser } : {}),
    ...(options.ui ? { ui: options.ui } : {}),
    ...(options.files ? { files: options.files } : {}),
  };

  return ctx;
}

/**
 * Runs `fn` with `globalThis.elecon` and `globalThis.fetch` bound to `ctx`,
 * cleanly restoring previous globals afterward.
 */
export async function withMockElecon(ctx, fn) {
  const globals = globalThis;
  const hadElecon = "elecon" in globals;
  const prevElecon = globals.elecon;
  const hadFetch = "fetch" in globals;
  const prevFetch = globals.fetch;
  globals.elecon = ctx;
  globals.fetch = ctx.fetch;
  try {
    return await fn(ctx);
  } finally {
    if (hadElecon) globals.elecon = prevElecon;
    else delete globals.elecon;
    if (hadFetch) globals.fetch = prevFetch;
    else delete globals.fetch;
  }
}
