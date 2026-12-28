// Pure, zero-side-effect runtime descriptors & helpers for `@elecon/sdk`.

export const ELECON_ADAPTER = Symbol.for("elecon.sdk.adapter");
export const ELECON_VARIANTS = Symbol.for("elecon.sdk.variants");
export const ELECON_CREDENTIAL = Symbol.for("elecon.sdk.credential");
export const ELECON_SESSION = Symbol.for("elecon.sdk.session");
export const ELECON_ACCOUNT = Symbol.for("elecon.sdk.account");
export const ELECON_DATASET = Symbol.for("elecon.sdk.dataset");
export const ELECON_SETTING = Symbol.for("elecon.sdk.setting");
export const ELECON_TUNNEL = Symbol.for("elecon.sdk.tunnel");

const credentialNamespacePattern = /^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/;
const credentialKeyPattern = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/;

function resolveCreds(ctx) {
  const target = ctx ?? globalThis.elecon;
  if (!target?.credentials) throw new TypeError("Missing elecon credentials context");
  return target.credentials;
}

function resolveDatasetStore(ctx, id, kind) {
  const target = ctx ?? globalThis.elecon;
  const bucket = kind === "cache" ? target?.cache : target?.storage;
  if (!bucket || typeof bucket.open !== "function") {
    throw new TypeError(`Missing elecon ${kind} context for dataset "${id}"`);
  }
  return bucket.open(id);
}

const defaultAccountReasons = Object.freeze({
  authenticated: "verified",
  signedOut: "signedOut",
  expired: "primaryExpired",
  unknown: "networkUnknown",
});

function tagAndFreeze(target, symbol, value = true) {
  Object.defineProperty(target, symbol, { value, enumerable: false });
  return Object.freeze(target);
}

export function defineCredential(namespace, key) {
  if (typeof namespace !== "string" || namespace.length > 128 || !credentialNamespacePattern.test(namespace)) {
    throw new TypeError(`Invalid credential namespace: ${String(namespace)}`);
  }
  if (typeof key !== "string" || !credentialKeyPattern.test(key)) {
    throw new TypeError(`Invalid credential key: ${String(key)}`);
  }
  const address = `${namespace}/${key}`;
  const scope = { namespace };
  return tagAndFreeze(
    {
      namespace,
      key,
      address,
      toString: () => address,
      entry: (ctx) => resolveCreds(ctx).get(key, scope),
      get: async (ctx) => {
        const saved = await resolveCreds(ctx).get(key, scope);
        return saved === null || saved === undefined ? null : saved.value;
      },
      getJSON: async (ctx) => {
        const saved = await resolveCreds(ctx).get(key, scope);
        return saved === null || saved === undefined ? null : JSON.parse(saved.value);
      },
      set: (ctx, value, options) => resolveCreds(ctx).set(key, value, { ...(options ?? {}), namespace }),
      setJSON: (ctx, value, options) => {
        const creds = resolveCreds(ctx);
        if (typeof creds.open === "function") return creds.open(namespace).setJSON(key, value, options);
        return creds.set(key, JSON.stringify(value), { ...(options ?? {}), namespace });
      },
      delete: (ctx) => resolveCreds(ctx).delete(key, scope),
    },
    ELECON_CREDENTIAL,
  );
}

export function defineTunnel(spec) {
  const connect = typeof spec?.connect === "function" ? spec.connect : spec?.driver;
  if (!spec || typeof spec !== "object" || typeof spec.id !== "string" || typeof connect !== "function") {
    throw new TypeError("defineTunnel requires { id, endpoints, connect }");
  }
  return tagAndFreeze(
    {
      ...spec,
      connect,
      toString: () => spec.id,
    },
    ELECON_TUNNEL,
  );
}

export function defineDataset(spec) {
  if (!spec || typeof spec !== "object" || (spec.kind !== "storage" && spec.kind !== "cache")) {
    throw new TypeError('defineDataset requires explicit kind: "storage" | "cache"');
  }
  const kind = spec.kind;
  const id = spec.id;
  const open = (ctx) => resolveDatasetStore(ctx, id, kind);
  const handle = {
    ...spec,
    kind,
    version: spec.version ?? 1,
    ttlSeconds: kind === "storage" ? null : (spec.ttlSeconds ?? 300),
    toString: () => id,
    open,
    entry: (ctx, key) => open(ctx).entry(key),
    get: (ctx, key) => open(ctx).get(key),
    set: (ctx, key, value, options) => {
      const store = open(ctx);
      return kind === "cache" && options !== undefined ? store.set(key, value, options) : store.set(key, value);
    },
    delete: (ctx, key) => open(ctx).delete(key),
    list: (ctx, options) => open(ctx).list(options),
  };
  if (kind === "storage") {
    handle.save = (ctx, key, value) => {
      const store = open(ctx);
      if (typeof store.save !== "function") {
        throw new TypeError(`Immediate save is unavailable for dataset "${id}"`);
      }
      return store.save(key, value);
    };
    handle.remove = (ctx, key) => {
      const store = open(ctx);
      if (typeof store.remove !== "function") {
        throw new TypeError(`Immediate remove is unavailable for dataset "${id}"`);
      }
      return store.remove(key);
    };
  } else {
    handle.getOrLoad = (ctx, key, load, options) => open(ctx).getOrLoad(key, load, options);
  }
  return tagAndFreeze(handle, ELECON_DATASET);
}

export function defineSetting(spec) {
  const dataset = typeof spec.dataset === "object" && spec.dataset !== null ? spec.dataset.id : spec.dataset;
  const datasetRef =
    typeof spec.dataset === "object" && spec.dataset !== null && ELECON_DATASET in spec.dataset
      ? spec.dataset
      : undefined;
  const key = spec.key ?? spec.id;
  const open = (ctx) => resolveDatasetStore(ctx, dataset, "storage");
  const handle = {
    ...spec,
    dataset,
    ...(datasetRef ? { datasetRef } : {}),
    key,
    toString: () => spec.id,
    get: async (ctx) => {
      const saved = await open(ctx).get(key);
      return typeof saved === "string" ? saved : null;
    },
    require: async (ctx) => {
      const saved = await handle.get(ctx);
      if (saved === null || saved.trim().length === 0) {
        throw errors.configRequired({ setting: value });
      }
      return saved;
    },
    set: (ctx, nextValue) => {
      if (typeof nextValue !== "string") {
        throw new TypeError(`Setting "${spec.id}" expects a string value`);
      }
      return open(ctx).set(key, nextValue);
    },
    delete: (ctx) => open(ctx).delete(key),
  };
  const value = tagAndFreeze(handle, ELECON_SETTING);
  return value;
}

const sessionAccountOwners = new WeakMap();
let compiledSessionOwnersById = null;
let compiledSessionOwnersBySig = null;

/** Internal compiler hook used by the QuickJS bundle wrapper to resolve lazy-chunk session owners. */
export function __setCompiledSessionOwners(byId, bySig) {
  compiledSessionOwnersById = byId ? Object.assign(Object.create(null), byId) : null;
  compiledSessionOwnersBySig = bySig ? Object.assign(Object.create(null), bySig) : null;
}

export function defineSession(spec) {
  const sig = `${spec.id}\0${(spec.credentials ?? [])
    .map((c) => (typeof c === "string" ? c : c.address))
    .slice()
    .sort()
    .join(",")}`;
  const target = {
    ...spec,
    sessionId: spec.id,
    get accountId() {
      return (
        spec.accountId ??
        sessionAccountOwners.get(target) ??
        compiledSessionOwnersById?.[spec.id] ??
        compiledSessionOwnersBySig?.[sig]
      );
    },
    toString() {
      const owner = target.accountId;
      return owner ? `${owner}/${spec.id}` : spec.id;
    },
    authRequired(options = {}) {
      return errors.authRequired({ ...options, session: target });
    },
  };
  return tagAndFreeze(target, ELECON_SESSION);
}

export function defineAccount(spec) {
  const statusFn = typeof spec.status === "function" ? spec.status : undefined;
  const loginFn = typeof spec.login === "function" ? spec.login : undefined;
  const logoutFn = typeof spec.logout === "function" ? spec.logout : undefined;
  const rootSession = Array.isArray(spec.sessions) && spec.sessions.length > 0 ? spec.sessions[0] : undefined;
  const handle = {
    ...spec,
    ...(statusFn ? { status: statusFn } : {}),
    ...(loginFn ? { login: loginFn } : {}),
    ...(logoutFn ? { logout: logoutFn } : {}),
    toString: () => spec.id,
    authRequired: (options = {}) => errors.authRequired({ ...options, account: value }),
    report: async (ctx, state, reason) => {
      const target = ctx ?? globalThis.elecon;
      if (target?.accounts && typeof target.accounts.report === "function") {
        await target.accounts.report(spec.id, {
          status: state.status,
          reason: reason ?? defaultAccountReasons[state.status] ?? "networkUnknown",
        });
      }
      return state;
    },
    dispatchSession: async (ctx, params = {}) => {
      const target = ctx ?? globalThis.elecon;
      if (params?.account !== undefined && params.account !== spec.id) {
        throw errors.invalidInput("unsupported_account");
      }
      const operation = params?.operation ?? "status";
      if (operation === "status") {
        if (statusFn) return statusFn(target);
        if (rootSession && typeof rootSession.verify === "function") return rootSession.verify(target);
        return { status: "signedOut", checkedAt: new Date(target.now()).toISOString() };
      }
      if (operation === "login") {
        if (loginFn) return loginFn(target);
        if (rootSession && typeof rootSession.acquire === "function") return rootSession.acquire(target);
        throw errors.invalidInput("unsupported_account_operation");
      }
      if (operation === "logout") {
        if (logoutFn) return logoutFn(target);
        if (rootSession && typeof rootSession.logout === "function") return rootSession.logout(target);
        throw errors.invalidInput("unsupported_account_operation");
      }
      throw errors.invalidInput("unsupported_account_operation");
    },
  };
  const value = tagAndFreeze(handle, ELECON_ACCOUNT);
  for (const session of spec.sessions ?? []) {
    if (session && typeof session === "object") {
      sessionAccountOwners.set(session, spec.id);
    }
  }
  return value;
}

export function defineAdapter(spec) {
  if (!spec || typeof spec !== "object" || Array.isArray(spec)) {
    throw new TypeError("defineAdapter requires an adapter specification object");
  }
  return tagAndFreeze({ ...spec }, ELECON_ADAPTER);
}

export function defineVariants(entries) {
  if (!Array.isArray(entries) || entries.length === 0 || !entries.every((e) => typeof e === "string" && e.length > 0)) {
    throw new TypeError("defineVariants requires a non-empty array of relative adapter module paths");
  }
  return tagAndFreeze([...entries], ELECON_VARIANTS);
}

/**
 * Safely decodes `params.input` JSON for `page.action` / `page.query` handlers.
 * Empty/missing inputs return `fallback`; malformed JSON or non-object values
 * (when `expectObject` is true) throw `errors.invalidInput("invalid_json_input")`.
 */
export function parseJsonInput(input, fallback = {}, { expectObject = true } = {}) {
  if (input === undefined || input === null) return fallback;
  if (typeof input !== "string") {
    throw errors.invalidInput("invalid_json_input");
  }
  const trimmed = input.trim();
  if (!trimmed) return fallback;
  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    throw errors.invalidInput("invalid_json_input");
  }
  if (expectObject && (parsed === null || typeof parsed !== "object" || Array.isArray(parsed))) {
    throw errors.invalidInput("invalid_json_input");
  }
  return parsed;
}

/**
 * Declarative multi-page router for `page.action` and `page.query` capabilities.
 */
export function definePageRouter(spec = {}) {
  const actionRoutes = new Map();
  const queryRoutes = new Map();
  const fallbackActions = new Map();
  const fallbackQueries = new Map();

  const registerMap = (target, entries, prefix = "") => {
    if (!entries) return;
    for (const [key, handler] of Object.entries(entries)) {
      if (typeof handler !== "function") continue;
      target.set(prefix ? `${prefix}.${key}` : key, handler);
    }
  };

  registerMap(actionRoutes, spec.actions);
  registerMap(queryRoutes, spec.queries);

  if (spec.pages) {
    for (const [pageId, page] of Object.entries(spec.pages)) {
      if (!page || typeof page !== "object") continue;
      registerMap(actionRoutes, page.actions, pageId);
      registerMap(queryRoutes, page.queries, pageId);
      if (typeof page.onAction === "function") fallbackActions.set(pageId, page.onAction);
      if (typeof page.onQuery === "function") fallbackQueries.set(pageId, page.onQuery);
    }
  }

  const autoJson = spec.json !== false;

  const dispatchAction = async (ctx, params = {}) => {
    const action = typeof params?.action === "string" ? params.action : "";
    if (!action) throw errors.invalidInput("unsupported_page_action");
    const exact = actionRoutes.get(action);
    if (exact) {
      const payload = autoJson ? parseJsonInput(params.input) : params.input;
      return exact(ctx, payload, params);
    }
    const dot = action.indexOf(".");
    if (dot > 0) {
      const prefix = action.slice(0, dot);
      const fallback = fallbackActions.get(prefix);
      if (fallback) return fallback(ctx, params);
    }
    if (typeof spec.defaultAction === "function") return spec.defaultAction(ctx, params);
    throw errors.invalidInput("unsupported_page_action");
  };

  const dispatchQuery = async (ctx, params = {}) => {
    const query = typeof params?.query === "string" ? params.query : "";
    if (!query) throw errors.invalidInput("unsupported_page_query");
    const exact = queryRoutes.get(query);
    if (exact) {
      const payload = autoJson ? parseJsonInput(params.input) : params.input;
      const result = await exact(ctx, payload, params);
      if (result && typeof result === "object" && Object.hasOwn(result, "data")) return result;
      return { data: result };
    }
    const dot = query.indexOf(".");
    if (dot > 0) {
      const prefix = query.slice(0, dot);
      const fallback = fallbackQueries.get(prefix);
      if (fallback) return fallback(ctx, params);
    }
    if (typeof spec.defaultQuery === "function") return spec.defaultQuery(ctx, params);
    throw errors.invalidInput("unsupported_page_query");
  };

  return Object.freeze({
    action: dispatchAction,
    query: dispatchQuery,
  });
}

const idPart = /^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/;
function sanitizeBusinessMessage(message) {
  const raw = String(message).replace(/[\r\n\t]+/g, " ");
  let out = "";
  for (const ch of raw) {
    const code = ch.codePointAt(0) ?? 0;
    if (
      (code >= 0x00 && code <= 0x1f) ||
      (code >= 0x7f && code <= 0x9f) ||
      code === 0x061c ||
      code === 0x200e ||
      code === 0x200f ||
      (code >= 0x2028 && code <= 0x202e) ||
      (code >= 0x2066 && code <= 0x2069)
    ) {
      continue;
    }
    out += ch;
  }
  return out.replace(/ {2,}/g, " ").trim();
}

function makeFallbackError(code, msg, extra) {
  const err = new Error(msg || code);
  err.name = "EleconError";
  err.code = code;
  if (extra) Object.assign(err, extra);
  return err;
}

function normalizeFallbackAccountId(value) {
  if (value === undefined || value === null) return undefined;
  const id = typeof value === "object" && value !== null ? value.id : value;
  if (typeof id !== "string" || !idPart.test(id)) throw new TypeError("invalid_account_reference");
  return id;
}

function normalizeFallbackSessionKey(value, fallbackAccountId) {
  if (value === undefined || value === null) return undefined;
  if (typeof value === "string") {
    if (value.includes("/")) {
      const parts = value.split("/");
      if (parts.length !== 2 || !idPart.test(parts[0]) || !idPart.test(parts[1])) {
        throw new TypeError("invalid_session_reference");
      }
      return value;
    }
    if (fallbackAccountId && idPart.test(value)) return `${fallbackAccountId}/${value}`;
    throw new TypeError("invalid_session_reference");
  }
  if (typeof value === "object") {
    const sessId =
      typeof value.sessionId === "string"
        ? value.sessionId
        : typeof value.id === "string"
          ? value.id
          : undefined;
    const accId = typeof value.accountId === "string" ? value.accountId : fallbackAccountId;
    if (typeof accId === "string" && typeof sessId === "string" && idPart.test(accId) && idPart.test(sessId)) {
      return `${accId}/${sessId}`;
    }
  }
  throw new TypeError("invalid_session_reference");
}

const fallbackErrors = Object.freeze({
  authRequired(options = {}) {
    if (options !== null && typeof options !== "object") throw new TypeError("invalid_error_options");
    const accountId = normalizeFallbackAccountId(options?.account);
    const sessionKey = normalizeFallbackSessionKey(options?.session, accountId);
    const resolvedAccount = accountId ?? (sessionKey ? sessionKey.split("/")[0] : undefined);
    const reason = options?.reason != null ? String(options.reason) : undefined;
    return makeFallbackError("authentication_required", reason || "authentication_required", {
      ...(resolvedAccount ? { accountId: resolvedAccount } : {}),
      ...(sessionKey ? { sessionKey } : {}),
    });
  },
  configRequired(options = {}) {
    if (options !== null && typeof options !== "object") throw new TypeError("invalid_error_options");
    const raw = options?.setting;
    let settingId;
    if (raw !== undefined && raw !== null) {
      const id = typeof raw === "object" ? raw.id : raw;
      if (typeof id !== "string" || !/^[A-Za-z][A-Za-z0-9_.-]{0,127}$/.test(id)) {
        throw new TypeError("invalid_setting_reference");
      }
      settingId = id;
    }
    return makeFallbackError(
      "configuration_required",
      "configuration_required",
      settingId ? { settingId } : undefined,
    );
  },
  unavailable(options = {}) {
    if (options !== null && typeof options !== "object") throw new TypeError("invalid_error_options");
    const raw = options?.retryAfter;
    let retryAfterSeconds;
    if (raw !== undefined && raw !== null) {
      if (!Number.isInteger(raw) || raw < 1 || raw > 86400) throw new TypeError("invalid_retry_after");
      retryAfterSeconds = raw;
    }
    const reason = options?.reason != null ? String(options.reason) : undefined;
    return makeFallbackError(
      "source_unavailable",
      reason || "source_unavailable",
      retryAfterSeconds ? { retryAfterSeconds } : undefined,
    );
  },
  invalidResponse(detail) {
    return makeFallbackError(
      "source_response_invalid",
      detail !== undefined && detail !== null ? String(detail) : "source_response_invalid",
    );
  },
  invalidInput(detail) {
    return makeFallbackError(
      "input_invalid_request",
      detail !== undefined && detail !== null ? String(detail) : "input_invalid_request",
    );
  },
  timeout(detail) {
    return makeFallbackError(
      "script_timeout",
      detail !== undefined && detail !== null ? String(detail) : "script_timeout",
    );
  },
  authTimeout(detail) {
    return makeFallbackError(
      "authentication_timeout",
      detail !== undefined && detail !== null ? String(detail) : "authentication_timeout",
    );
  },
  networkDenied(detail) {
    return makeFallbackError(
      "network_denied",
      detail !== undefined && detail !== null ? String(detail) : "network_denied",
    );
  },
  inputUnavailable(detail) {
    return makeFallbackError(
      "input_unavailable",
      detail !== undefined && detail !== null ? String(detail) : "input_unavailable",
    );
  },
  business(localCode, message) {
    if (typeof localCode !== "string" || !/^[a-z][a-z0-9_]{0,63}$/.test(localCode)) {
      throw new TypeError("invalid_business_code");
    }
    let businessMessage;
    if (message !== undefined && message !== null) {
      const cleaned = sanitizeBusinessMessage(message);
      if (cleaned) {
        const chars = Array.from(cleaned);
        businessMessage = chars.length > 160 ? `${chars.slice(0, 159).join("")}…` : cleaned;
      }
    }
    return makeFallbackError("script_business_error", businessMessage || "script_business_error", {
      businessCode: `local:${localCode}`,
      ...(businessMessage ? { businessMessage } : {}),
    });
  },
  cancelled(options = {}) {
    if (options !== null && typeof options !== "object") throw new TypeError("invalid_error_options");
    const reason = options?.reason != null ? String(options.reason) : undefined;
    return makeFallbackError("input_cancelled", reason || "input_cancelled");
  },
  isHostError(error) {
    return Boolean(error && typeof error === "object" && "category" in error);
  },
  isCancelled(error) {
    return Boolean(
      error &&
        (error.name === "AbortError" ||
          [
            "invocation_cancelled",
            "script_cancelled",
            "input_cancelled",
            "browser_closed",
            "tlsn_cancelled",
            "app_tunnel_cancelled",
          ].includes(error.code) ||
          error.category === "cancelled"),
    );
  },
  isTimeout(error) {
    return Boolean(
      error &&
        (error.category === "timeout" || (typeof error.code === "string" && error.code.endsWith("_timeout"))),
    );
  },
});

function activeErrors() {
  const host = globalThis.elecon?.errors;
  return host && host !== errors ? host : fallbackErrors;
}

export const errors = Object.freeze({
  authRequired: (...args) => activeErrors().authRequired(...args),
  configRequired: (...args) => activeErrors().configRequired(...args),
  unavailable: (...args) => activeErrors().unavailable(...args),
  invalidResponse: (...args) => activeErrors().invalidResponse(...args),
  invalidInput: (...args) => activeErrors().invalidInput(...args),
  timeout: (...args) => activeErrors().timeout(...args),
  authTimeout: (...args) => activeErrors().authTimeout(...args),
  networkDenied: (...args) => activeErrors().networkDenied(...args),
  inputUnavailable: (...args) => activeErrors().inputUnavailable(...args),
  business: (...args) => activeErrors().business(...args),
  cancelled: (...args) => activeErrors().cancelled(...args),
  isHostError: (...args) => activeErrors().isHostError(...args),
  isCancelled: (...args) => activeErrors().isCancelled(...args),
  isTimeout: (...args) => activeErrors().isTimeout(...args),
});
