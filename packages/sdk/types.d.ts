/** Trusted school script SDK 1 (unified baseline). Values include actual secrets.
 * Default credential namespace is the stable scriptId; namespace is not an access grant.
 */
export interface CredentialAddress {
  /** Defaults to scriptId. */
  namespace?: string;
}
export interface CredentialRecord {
  /** Stable qualified identity; legacy ids include schoolId even when their stored ref is bare. */
  id: string;
  namespace: string;
  key: string;
  value: string;
  type: "token" | "cookie" | "header" | "query" | "password";
  scope: string[];
  expiresAt: number | null;
  expired: boolean;
}
export interface CredentialOptions extends CredentialAddress {
  type?: CredentialRecord["type"];
  /** Unix epoch milliseconds. Omit to preserve, null to clear. */
  expiresAt?: number | null;
  scope?: string[];
}
/** Standard Web Fetch `Response` returned by unified `fetch` / `ctx.fetch` / `ctx.files.uploadMultipart`. */
export type ScriptResponse = import("./globals.js").Response;
export interface ScriptBrowser {
  /** Visible foreground interaction. Closing returns to the script;
   * invocation revocation still throws. Page completion is not business proof.
   * Existing official-page network/platform limits apply; no APPTunnel. */
  interact<T = unknown>(options: ScriptBrowserInteraction): Promise<ScriptBrowserInteractionResult<T>>;
  setBusy(busy: boolean): Promise<void>;
  open(url: string): Promise<unknown>;
  evaluate(source: string | ((...args: unknown[]) => unknown), ...args: unknown[]): Promise<unknown>;
  text(selector: string): Promise<string | null>;
  exists(selector: string): Promise<boolean>;
  queryAll(selector: string, limit?: number): Promise<unknown[]>;
  waitFor(selector: string, timeout?: number): Promise<boolean>;
  cookies(url?: string): Promise<unknown[]>;
  /** Restore saved cookies for an explicitly allowed URL. */
  setCookies(url: string, cookies: Array<{
    name: string;
    value: string;
    domain?: string;
    path?: string;
    expiresDate?: number;
    isSecure?: boolean;
    isHttpOnly?: boolean;
    sameSite?: 'Lax' | 'Strict' | 'None';
  }>): Promise<void>;
}
export interface ScriptBrowserInteractionSnapshot {
  /** Why the host woke `onCheck`. */
  readonly trigger: "cookie" | "navigation" | "until" | "manual";
  /** Current main-frame URL (or empty string if unavailable). */
  readonly url: string;
  /** Result value returned by `until` when `trigger === "until"`, otherwise `null`. */
  readonly value: unknown;
  /** Current cookies captured for `cookieUrls` (includes HttpOnly cookies). */
  readonly cookies: Array<{ url: string; cookies: unknown[] }>;
  /** Real WebView `navigator.userAgent` observed on an allowed origin when available. */
  readonly userAgent?: string;
  /** Optional read-only JSON payload returned by `extract` on an allowed main-frame origin. */
  readonly extracted?: unknown;
  /** Optional `localStorage` key/value pairs captured via `extractStorage` on an allowed main-frame origin. */
  readonly storage?: Record<string, string>;
}
export type ScriptBrowserCheckResult<T = unknown> =
  | { readonly done: true; readonly value?: T }
  | { readonly done: false; readonly hint?: string }
  | boolean
  | null
  | undefined;
export interface ScriptRemoteBrowserInteraction {
  /** Omit to continue the current visible official document. */
  url?: string;
  title?: string;
  /** 1–16 exact origins admitted by the package; main frame only. */
  origins: string[];
  /** Function or function-expression source. No QuickJS closures. Once per document. */
  inject?: string | ((...args: any[]) => unknown);
  /** Read-only polling callback: null means waiting; {done:true,value} completes. */
  until?: string | ((...args: any[]) => unknown);
  /** Optional read-only page extractor run on allowed origins whenever a snapshot or completion is captured (e.g., to read `localStorage` device fingerprints). No QuickJS closures. */
  extract?: string | ((...args: any[]) => unknown);
  /** Declarative `localStorage` keys (1–32 unique keys) captured read-only into `snapshot.storage` / `result.storage` on allowed origins without writing inline page JS. */
  extractStorage?: string[];
  /** Transient JSON, <=64KiB, passed to inject/until/extract callbacks. */
  args?: unknown[];
  /** Up to16 declared HTTPS URLs; snapshots returned only to the calling script. */
  cookieUrls?: string[];
  /** Default180000, 1–600000ms; at most4 interactions and600000ms total/run. */
  timeoutMs?: number;
  /** Default750, 250–5000ms. */
  pollIntervalMs?: number;
  /** Optional stay-open QuickJS verification callback (may call `ctx.fetch` without closing the WebView).
   * Returning `{ done: true, value }` or `true` completes and closes the WebView; `{ done: false, hint? }` /
   * `false` / `null` keeps the WebView mounted. */
  onCheck?: (
    snapshot: ScriptBrowserInteractionSnapshot,
  ) => Promise<ScriptBrowserCheckResult<any>> | ScriptBrowserCheckResult<any>;
  /** Optional top-bar action label (1–24 chars) letting the user manually trigger `onCheck`. */
  doneLabel?: string;
}
export interface ScriptAssetBrowserInteraction {
  /** Signed in-package HTML asset path (zero-egress local WebView). */
  asset: string;
  title?: string;
  /** Transient JSON, <=64KiB, exposed via frozen `window.eleconPage.args`. */
  args?: unknown[];
  /** Default180000, 1–600000ms; completes via `window.eleconPage.complete(value)`. */
  timeoutMs?: number;
}
export type ScriptBrowserInteraction =
  | ScriptRemoteBrowserInteraction
  | ScriptAssetBrowserInteraction;
export interface ScriptBrowserInteractionResult<T = unknown> {
  status: 'completed' | 'closed' | 'timedOut';
  value: T | null;
  cookies: Array<{url: string; cookies: unknown[]}>;
  /** Real WebView `navigator.userAgent` observed on an allowed origin when available. */
  readonly userAgent?: string;
  /** Optional read-only JSON payload returned by `extract` when captured. */
  readonly extracted?: unknown;
  /** Optional `localStorage` key/value pairs captured via `extractStorage` when captured. */
  readonly storage?: Record<string, string>;
}
/** Read-only files in the current approved package, relative to its root. */
export interface PackageAssets {
  stat(path: string): Promise<{size: number; sha256: string}>;
  /** Exact byte range, inclusive offset and exclusive end. At most 1 MiB per read. */
  readBytes(path: string, range?: {offset: number; length: number}): Promise<Uint8Array>;
  /** Decode an in-package asset (or byte range) strictly as UTF-8 text. */
  readText(path: string, range?: {offset: number; length: number}): Promise<string>;
  /** Read and parse a UTF-8 JSON asset from the approved package. */
  readJSON<T = unknown>(path: string): Promise<T>;
}
export interface ScriptErrors {
  /** Target account or session expired / signed out; host triggers exchange or login prompt. */
  authRequired(options?: {
    account?: string | { id: string };
    session?: string | ScriptRequiredSession | { id: string; accountId?: string; sessionId?: string };
    /** Optional script-local diagnostic reason recorded in sanitized logs (never crosses the host envelope). */
    reason?: string;
  }): Error & {
    readonly code: 'authentication_required';
    readonly accountId?: string;
    readonly sessionKey?: string;
  };
  /** User setting is unconfigured; background preload skips silently, UI guides to settings. */
  configRequired(options?: { setting?: string | { id: string } }): Error & {
    readonly code: 'configuration_required';
    readonly settingId?: string;
  };
  /** Upstream maintenance / 502 / rate limit; host retains stale cache and backs off. */
  unavailable(options?: { retryAfter?: number; reason?: string }): Error & {
    readonly code: 'source_unavailable';
    readonly retryAfterSeconds?: number;
  };
  /** Upstream markup/API changed; retains stale cache and records sanitized detail in dev logs. */
  invalidResponse(detail?: string): Error & { readonly code: 'source_response_invalid' };
  /** Caller-supplied capability parameters are invalid or unsupported for this school adapter. */
  invalidInput(detail?: string): Error & { readonly code: 'input_invalid_request' };
  /** Script-managed operation exceeded its own protocol or polling deadline. */
  timeout(detail?: string): Error & { readonly code: 'script_timeout' };
  /** Interactive login / MFA verification timed out waiting for user completion. */
  authTimeout(detail?: string): Error & { readonly code: 'authentication_timeout' };
  /** Target URL or redirect was denied by declared origin / network policy. */
  networkDenied(detail?: string): Error & { readonly code: 'network_denied' };
  /** Interactive user input prompt is unavailable in the current background context. */
  inputUnavailable(detail?: string): Error & { readonly code: 'input_unavailable' };
  /** School business rule rejection (`locales` `"error.<code>"` overrides inline plain-text `message`, sanitized & clamped to 160 chars). */
  business(localCode: string, message?: string): Error & {
    readonly code: 'script_business_error';
    readonly businessCode: string;
    readonly businessMessage?: string;
  };
  /** User closed or dismissed an interactive prompt, scanner, device input, or web sheet. */
  cancelled(options?: {
    /** Optional script-local diagnostic reason recorded in sanitized logs (never crosses the host envelope). */
    reason?: string;
  }): Error & { readonly code: 'input_cancelled' };
  /** True when `error` originated from a host bridge failure (e.g. `credentials.flush()`, cancellation, permission). */
  isHostError(error: unknown): boolean;
  /** True when `error` represents invocation, input, or browser cancellation (`AbortError` or `*_cancelled`). */
  isCancelled(error: unknown): boolean;
  /** True when `error` represents an authentication, network, device input, or script timeout (`*_timeout`). */
  isTimeout(error: unknown): boolean;
}
export interface ScriptContext {
  /** Excludes the JS entry. Reads consume host calls and up to 256 MiB per invocation. */
  readonly assets?: PackageAssets;
  /** Bound stores. Host owns identity, serialization, commit and capacity. */
  readonly storage?: { open(dataset: string): ScriptPersistentStore };
  readonly cache?: { open(dataset: string): ScriptCache };
  /** Shorten this standard result's TTL within the manifest limit. */
  readonly query?: { cache: { configure(options: {ttlSeconds: number}): Promise<void> } };
  /** Protected P-256 address, current school/Profile; namespace is not a sandbox.
   * binding includes the verified subject and intended service. A changed binding
   * replaces the key only through publicKey. Signatures are SHA-256/P1363 base64url. */
  readonly signing?: {
    publicKey(key: string, options: {namespace: string; binding: string}): Promise<{kty: "EC"; crv: "P-256"; x: string; y: string}>;
    sign(key: string, message: string, options: {namespace: string; binding: string}): Promise<string>;
  };
  /** Remaining invocation/transport/process requests; observation, not reservation. */
  readonly budget?: { remaining(): Promise<{requests: number}> };
  /** Typed error constructors and host error guards. */
  readonly errors: ScriptErrors;
  /** Declared account only, bound to this invocation and approved source.
   * Manual input is allowed only from the declared foreground login binding.
   * Choosing web fallback throws account_interactive_fallback; null is cancel.
   * Automatic attempts require an available declared silent presenter; currently
   * unavailable. Never replay a command after authentication recovery. */
  readonly accounts?: {
    password(accountId: string, options: { mode: "manual" | "automatic" }): Promise<{
      attemptId: string; username: string; password: string;
    } | null>;
    /** Report success only after a real service probe. New saved credentials are
     * published only after validation and protected storage succeeds. */
    completePassword(accountId: string, result: {
      attemptId: string; outcome: ScriptPasswordOutcome;
    }): Promise<void>;
    report(accountId: string, event: {
      status: "authenticated" | "signedOut" | "expired" | "unknown";
      reason: ScriptAccountReason;
    }): Promise<void>;
  };
  /** Canonical requested locale, independent of the host's translated UI languages. */
  readonly locale?: string;
  /** Requires manifest.localization. Package-owned plain text; no network or evaluation. */
  readonly i18n?: {
    /** Selected package language after exact/script/language/default fallback. */
    readonly locale: string;
    readonly supportedLocales: readonly string[];
    /** Missing keys fall back to the package default. Unknown keys or missing,
     * extra or invalid values throw fixed errors. Supports {name} only, no ICU. */
    t(key: string, values?: Record<string, string | number>): string;
  };
  /** Fixed transient native form; no automatic persistence/retry. */
  readonly ui?: {
    requestInput(request: ScriptInputRequest): Promise<Record<string, string> | null>;
    /** Requires manifest.scanner=true; foreground only. Cancel returns null.
     * QR text ≤4096 UTF-8 bytes; max 3 serial calls/run. No image, navigation,
     * persistence or check-in submission.
     */
    scanQRCode?(): Promise<{ text: string; format: "qrCode" } | null>;
    /** Requires camera permission: explicit native photo capture, not liveness verification. */
    capturePhoto?(): Promise<ScriptImage | null>;
    /** Requires image permission: one explicitly selected image, no directory/file access. */
    pickImage?(): Promise<ScriptImage | null>;
    /** Requires location permission: one current foreground WGS84 observation. */
    getCurrentPosition?(): Promise<ScriptPosition | null>;
    /** Requires file permission: one user-selected local file as an opaque single-run handle (no local paths). */
    pickFile?(): Promise<ScriptPickedFile | null>;
  };
  /** Requires file permission; foreground interactive runs only. Streams through host network policy without exposing local paths. */
  readonly files?: {
    /** Read a bounded byte slice (`length <= 1 MiB`, cumulative `<= 4 MiB`/run) from a picked handle. */
    readSlice(handleId: string, range: { offset: number; length: number }): Promise<Uint8Array>;
    /** Stream a picked file handle as `multipart/form-data` directly to a declared origin. */
    uploadMultipart(request: ScriptFileUploadRequest): Promise<ScriptResponse>;
    /** Stream a declared-origin file to a temporary host file and open the OS save dialog. */
    downloadFile(request: ScriptFileDownloadRequest): Promise<ScriptFileDownloadResult>;
  };
  /** ADR-052: separately declared websocketOrigins, foreground only.
   * One TLS connection/run, 30s lifetime, 64KiB/message, 1MiB and 128 frames
   * per direction. No compression, redirects, automatic auth or reconnect. */
  readonly websocket?: {
    open(url: string): Promise<void>;
    send(bytes: Uint8Array): Promise<void>;
    /** 1–5000ms, default 1000. Null means timeout, closure throws. */
    receive(timeoutMs?: number): Promise<Uint8Array | null>;
    close(): Promise<void>;
  };
  /** ADR-145: foreground zero-network TLSNotary Proxy proof primitive.
   * Requires manifest.tlsNotary=true, exact verifierUrl in websocketOrigins,
   * and https://<targetHost> in network.origins. Cookie/Authorization headers
   * are always redacted natively; responses containing Set-Cookie or non-2xx
   * status are refused before proving. */
  readonly tlsNotary?: {
    proveProxy(request: ScriptTlsNotaryProxyRequest): Promise<ScriptTlsNotaryProxyResult>;
  };
  /** Current authorized school only; revoked sessions are unavailable.
   * list retains every namespace; get(record.key,{namespace:record.namespace}) round-trips.
   * set/delete resolve after in-memory acceptance; the host awaits storage at run end.
   */
  readonly credentials: {
    /** Scoped address; this is not a new namespace permission sandbox. */
    open?(namespace?: string): ScriptCredentialObject;
    get(key: string, address?: CredentialAddress): Promise<CredentialRecord | null>;
    /**
     * Only available when the capability has unrestricted credential access
     * (`exclusive: true` or a host-exclusive capability without explicit
     * `credentials`); otherwise the host rejects it with `credential_scope_mismatch`.
     */
    list(): Promise<CredentialRecord[]>;
    set(key: string, value: string, options?: CredentialOptions): Promise<void>;
    delete(key: string, address?: CredentialAddress): Promise<void>;
    /** Wait for protected persistence before an external side effect. */
    flush?(): Promise<void>;
  };
  /** Unified Web-standard Fetch (identical to global `fetch`) with optional Elecon `{ tunnel, timeoutMs }` extensions. */
  fetch(
    input: string | import("./globals.js").URL | import("./globals.js").Request,
    init?: import("./globals.js").EleconFetchInit,
  ): Promise<import("./globals.js").Response>;
  /** Present only when browser=true; host platform limitations still apply. */
  readonly browser?: ScriptBrowser;
  now(): number;
  log(level: "debug" | "info" | "warn" | "error", message: string): void;
}

export type ScriptStateValue = null | boolean | number | string | ScriptStateValue[] | { [key: string]: ScriptStateValue };
export interface ScriptDataRecord {
  readonly key: string;
  readonly value: ScriptStateValue;
  /** Original host acquisition time, Unix milliseconds; staged new values use
   * the current invocation's staging time until committed. */
  readonly fetchedAt: number;
  readonly freshUntil: number | null;
}
/** Session verification/acquisition and tunnel handlers exported by the module. */
export type ScriptHandlers = Record<string, (ctx: ScriptContext) => Promise<unknown>>;
/** ADR-037: 1–8 fields; request ≤32 KiB; up to 8 serial requests per run. */
export interface ScriptInputRequest {
  title: string;
  message?: string;
  fields: Array<{
    id: string;
    label: string;
    type?: "text" | "password" | "select";
    /** Defaults to true. */
    required?: boolean;
    /** Defaults to 128; maximum 4096 UTF-16 code units. */
    maxLength?: number;
    /** Forbidden for password. For select it must be one declared value. */
    initialValue?: string;
    /** Required for select, forbidden otherwise; 1–20 unique values. */
    options?: Array<{ label: string; value: string }>;
  }>;
}
export type CapabilityHandler = (ctx: ScriptContext, params: Record<string, unknown>) => Promise<unknown>;
export interface CapabilityModule {
  capabilities: Record<string, CapabilityHandler>;
}

/** ADR-038 / ADR-138: optional manifest.home cache/preload override. Host timestamps successful data.
 * Entries are unique by capability, at most 32; capability must be declared and cacheable.
 * Cache identity includes selected school, installed digest and canonical params.
 */
export interface ScriptHomeEntry {
  capability: string;
  /** Optional override (30–86400 seconds); defaults to capability policy TTL when omitted. */
  ttlSeconds?: number;
  /** Default query, at most 4096 encoded UTF-8 bytes. */
  params?: Record<string, unknown>;
  /** Defaults to capability policy preload; background runs cannot present browser/input/storage UI. */
  preload?: boolean;
}

/** ADR-043 §3 / ADR-138 §3: optional manifest.cards entry (unique by type).
 * Suggestions never override saved user layout. The host owns geometry,
 * rendering and stable business-type card identity; this is not a runtime JS
 * layout API. Each type requires its corresponding standard capabilities and
 * grants no additional access.
 */
export type ScriptCardEntry =
  | {
      type: import("./generated/ts/surfaces.js").ResizableScriptCardType;
      defaultVariant: "compact" | "regular" | "expanded";
    }
  | {
      type: import("./generated/ts/surfaces.js").FixedScriptCardType;
      defaultVariant: "regular";
    };

/** ADR-043 §2.2: optional manifest presentation metadata.
 * homeTitle is single-line plain text, at most 80 Unicode code points, without
 * control/bidi characters. Omission uses the school name. Approved digest
 * covers this field; it does not execute code or change package.name.
 */
export interface ScriptHomePresentation {
  homeTitle?: string;
}

/** Optional manifest localization resource. Authors select any supported language(s),
 * independently of core UI languages. Entire content is covered by package digest.
 * Canonical language[-Script][-REGION] profile; default dictionary is complete,
 * other dictionaries may omit keys but cannot add keys or change placeholders.
 * Max 32 languages, 1024 keys each, 4096 code points/message, 256 KiB UTF-8 JSON.
 */
export interface ScriptLocalizationDeclaration {
  defaultLocale: string;
  messages: Record<string, Record<string, string>>;
}

/** Manifest scanner permission; omitted/false denies scanning. Digest authorized. */
export interface ScriptScannerPermission { scanner?: boolean; }

/** ADR-047: card.qr uses elecon.card.qr 1.0 (generated from contract/schema/card.qr.schema.json). */
export type CardQr = import("./generated/ts/card.qr.js").CardQr;

/** ADR-050/114/121: faculty.search params (generated from contract/schema/params.faculty.search.schema.json). */
export type FacultySearchParams = import("./generated/ts/params.faculty.search.js").ParamsFacultySearch;

/** ADR-048/054/089/108: schedule.week (1.0) supports optional timeSegments,
 * weekPreviews and complete termWeeks; optional breakSegments name school-local
 * HH:mm rest intervals; optional timeZone names the school IANA zone (missing is unknown).
 * Breaks do not imply classroom availability or prohibit courses.
 * queryableWeeks explicitly lists candidates for standard term/week reads;
 * missing/empty disables automatic previews, never a term completeness claim. */
export type ScheduleWeek = import("./generated/ts/schedule.week.js").ScheduleWeek;

/** Up to eight exact wss origins; omission denies WebSocket use.
 * HTTP/browser network.origins grants no socket access. Digest authorized. */
export interface ScriptWebsocketPermission { websocketOrigins?: string[]; }

/** Manifest TLSNotary permission; omitted/false denies cryptographic proofs. Digest authorized. */
export interface ScriptTlsNotaryPermission { tlsNotary?: boolean; }

export interface ScriptTlsNotaryProxyRequest {
  /** Exact `wss://` Verifier endpoint matching `manifest.websocketOrigins`. */
  verifierUrl: string;
  /** Optional RFC 6455 `Sec-WebSocket-Protocol` subprotocol tokens (max 4). */
  verifierProtocols?: string[];
  /** Target HTTPS DNS hostname matching `manifest.network.origins`. */
  targetHost: string;
  /** Absolute HTTP/1.1 GET path starting with `/` (max 2048 ASCII bytes). */
  requestPath: string;
  /** Ordered `[name, value]` headers (max 32). `Cookie`/`Authorization`/`Proxy-Authorization` are always redacted natively. */
  headers?: ReadonlyArray<readonly [string, string]>;
  /** Additional header names whose values should be redacted in MPC-TLS. */
  redactHeaders?: string[];
  /** Optional short ASCII text frame sent after Prover closes its stream (e.g. `"eof"`). */
  eofTextFrame?: string;
  /** Proof timeout in milliseconds (`1000..90000`, default `60000`). */
  timeoutMs?: number;
}

export interface ScriptTlsNotaryProxyResult {
  readonly ok: true;
  readonly httpStatus: number;
  readonly closeCode: number | null;
  readonly closeReason: string;
  readonly sentBytes: number;
  readonly recvBytes: number;
  readonly redactedBytes: number;
}
/** ADR-052: these capabilities are foreground-only and forbidden in home. */
export interface ServiceSessionParams { operation?: "status" | "login" | "logout"; }
export type MessagesList = import("./generated/ts/messages.list.js").MessagesList;
/** ADR-061: foreground, account-bound chat; storage belongs to the host. */
/** ADR-098: avatarImages contains bounded inline PNG/JPEG bytes, never remote URLs. */
export type MessagesConversations = import("./generated/ts/messages.conversations.js").MessagesConversations;
export type MessagesHistory = import("./generated/ts/messages.history.js").MessagesHistory;
export type MessagesImage = import("./generated/ts/messages.image.js").MessagesImage;
export type MessagesImageParams = import("./generated/ts/params.messages.image.js").ParamsMessagesImage;
export type MessagesOpen = import("./generated/ts/messages.open.js").MessagesOpen;
export type MessagesOpenParams = import("./generated/ts/params.messages.open.js").ParamsMessagesOpen;
export type MessagesSend = import("./generated/ts/messages.send.js").MessagesSend;
export type MessagesConversationsParams = import("./generated/ts/params.messages.conversations.js").ParamsMessagesConversations;
export type MessagesHistoryParams = import("./generated/ts/params.messages.history.js").ParamsMessagesHistory;
export type MessagesSendParams = import("./generated/ts/params.messages.send.js").ParamsMessagesSend;
export type PageAction = import("./generated/ts/page.action.js").PageAction;
export type PageActionParams = import("./generated/ts/params.page.action.js").ParamsPageAction;
export type PageQuery = import("./generated/ts/page.query.js").PageQuery;
export type PageQueryParams = import("./generated/ts/params.page.query.js").ParamsPageQuery;

/** ADR-058: explicit manifest device input permissions; no implicit scanner extension. */
export interface ScriptDeviceInputPermissions { deviceInputs?: Array<"camera" | "image" | "location" | "file">; }
/** Opaque single-invocation handle to one user-selected local file; never carries a filesystem path. */
export interface ScriptPickedFile {
  readonly handleId: string;
  readonly name: string;
  readonly size: number;
  readonly mimeType: string;
}
export interface ScriptFileUploadRequest {
  handleId: string;
  url: string;
  method?: "POST" | "PUT";
  fieldName?: string;
  fields?: Record<string, string>;
  headers?: Record<string, string>;
  filename?: string;
  contentType?: string;
  timeoutMs?: number;
}
export interface ScriptFileDownloadRequest {
  url: string;
  filename: string;
  headers?: Record<string, string>;
  mimeType?: string;
  timeoutMs?: number;
}
export interface ScriptFileDownloadResult {
  readonly saved: boolean;
  readonly status: number;
  readonly bytes: number;
  readonly filename: string;
  readonly mimeType: string;
}
/** Re-encoded pixels without original filename/path/EXIF. At most 512KiB and 1280px per side.
 * Bytes are transient, never an authentication or liveness result. */
export interface ScriptImage { bytes: Uint8Array; mimeType: "image/png"; width: number; height: number; }
/** Current platform position; decimal degrees, accuracy in meters, UTC RFC3339.
 * Never substitute manual service coordinates for this observation. */
export interface ScriptPosition { latitude: number; longitude: number; accuracyMeters: number; capturedAt: string; coordinateSystem: "wgs84"; }
/** Device input errors: device_input_unavailable / permission_denied / invalid_request /
 * invalid_result / busy / limit / timeout (all prefixed device_input_), invocation_cancelled.
 * ADR-059 configuration_required denotes missing explicit service configuration,
 * independent of authentication; not a fabricated empty business result. */

/** Capability requiredSessions references a local account/session. */
export interface ScriptRequiredSession { accountId: string; sessionId: string; }
export type ScriptSessionPrerequisite = ScriptRequiredSession & { packageId?: string };
export interface ScriptAccountSessionDeclaration {
  id: string;
  /** Complete namespace/key addresses touched by BOTH handlers. */
  credentials: string[];
  verifyHandler: string;
  acquisition: {
    id: string;
    kind: "userInput" | "exchange";
    handler: string;
    /** exchange requires at least one explicitly bound source. */
    requires?: ScriptSessionPrerequisite[];
  };
}

/** ADR-146: Declarative custom TLS trust-anchor policy shared by `network.tls[]` and `tunnels[].tls`.
 * Requires at least one pinned CA asset or leaf SHA-256 fingerprint; never offers `insecureSkipVerify`.
 * TLSNotary (ADR-145) never reads this policy and always requires strict system PKI. */
export interface ScriptTlsPolicy {
  /** 1–4 signed package CA asset paths (`assets/*.pem` or `assets/*.crt`, <= 64 KiB each). */
  pinnedCaAssets?: string[];
  /** 1–8 lowercase 64-hex leaf certificate DER SHA-256 fingerprints. */
  pinnedSha256?: string[];
  /** Tolerate certificate expiry ONLY when verified against `pinnedCaAssets` or `pinnedSha256` (default: `false`). */
  allowExpired?: boolean;
}

export interface ScriptOriginTlsRule extends ScriptTlsPolicy {
  /** Exact or subdomain-wildcard HTTPS origin covered by `manifest.network.origins`. */
  origin: string;
}

/** ADR-146: Pull-based L4 byte stream shared by `ctx.socket.openTls(...)` and `driver.dial(...)`. */
export interface TunnelByteStream {
  /** Pull up to `maxBytes` (default 65536, max 65536). Returns `null` on clean EOF. */
  read(maxBytes?: number): Promise<Uint8Array | null>;
  /** Write up to 65536 bytes; resolves when accepted by the underlying transport. */
  write(chunk: Uint8Array): Promise<void>;
  /** Idempotent close. */
  close(): Promise<void> | void;
}

export interface TunnelOpenTlsOptions {
  /** Hostname or IP matching `manifest.tunnels[].endpoints` and `manifest.network.ipAllow`. */
  host: string;
  /** Target TCP port (1–65535) matching `manifest.tunnels[].endpoints`. */
  port: number;
  /** Omit ClientHello SNI by connecting via resolved IP while still verifying `pinnedSha256` or RFC 6125 hostname. */
  disableSni?: boolean;
  /** Optional runtime narrowing subset of manifest `tunnels[].tls.pinnedSha256`. */
  pinnedSha256?: string;
  /** Connect + TLS handshake timeout in milliseconds (1000–15000). */
  connectTimeoutMs?: number;
}

export interface TunnelDialTarget {
  /** Target hostname (or IP string) requested by the host HTTP/WS transport. */
  readonly host: string;
  /** Resolved IP string from `driver.resolve(host)`. */
  readonly address: string;
  /** Target TCP port (1–65535). */
  readonly port: number;
}

/** Typed error helpers exposed inside `JsTunnelWorker` (auto-classified into `app_tunnel_*` codes). */
export interface TunnelDriverErrors {
  authRequired(detail?: string | { reason?: string }): Error & { readonly code: "app_tunnel_authentication_required" };
  timeout(detail?: string): Error & { readonly code: "app_tunnel_timeout" };
  unavailable(detail?: string | { reason?: string }): Error & { readonly code: "app_tunnel_unavailable" };
  cancelled(detail?: string | { reason?: string }): Error & { readonly code: "app_tunnel_cancelled" };
  invalidConfig(detail?: string): Error & { readonly code: "app_tunnel_invalid_configuration" };
  invalidInput(detail?: string): Error & { readonly code: "app_tunnel_invalid_configuration" };
  connectionFailed(detail?: string): Error & { readonly code: "app_tunnel_connection_failed" };
  dnsFailed(detail?: string): Error & { readonly code: "app_tunnel_dns_failed" };
  tlsFailed(detail?: string): Error & { readonly code: "app_tunnel_tls_failed" };
  notAuthorized(detail?: string): Error & { readonly code: "app_tunnel_not_authorized" };
  isCancelled(error: unknown): boolean;
  isTimeout(error: unknown): boolean;
}

/** Restricted runtime context injected into the dedicated `JsTunnelWorker` isolate (ADR-146). */
export interface TunnelDriverContext {
  /** Ergonomic string & JSON wrapper over `tunnel.sessionCredential`, fenced by `sessionEpoch`. */
  readonly state: {
    get(): Promise<string | null>;
    getJSON<T = unknown>(): Promise<T | null>;
    set(value: string): Promise<void>;
    setJSON(value: unknown): Promise<void>;
  };
  /** Typed `app_tunnel_*` error constructors and guards. */
  readonly errors: TunnelDriverErrors;
  /** Alias for `ctx.state.get()`. */
  getSessionState(): Promise<string | null>;
  /** Alias for `ctx.state.set(value)`. */
  saveSessionState(value: string): Promise<void>;
  /** Unified Web-standard Fetch (always direct, subject to `manifest.network`, `ipAllow`, and `TlsPolicy`). */
  fetch: ScriptContext["fetch"];
  /** Host-controlled outbound TLS socket factory bounded by `tunnel.endpoints` and `tunnel.tls`. */
  readonly socket: {
    openTls(options: TunnelOpenTlsOptions): Promise<TunnelByteStream>;
  };
  now(): number;
  log(level: "debug" | "info" | "warn" | "error", message: string): void;
}

/** Pure-JS L4 tunnel data-plane driver executed inside `JsTunnelWorker` (ADR-146). */
export interface JsTunnelDriver {
  start?(ctx: TunnelDriverContext): Promise<void>;
  resolve(host: string): Promise<string[]>;
  dial(target: TunnelDialTarget): Promise<TunnelByteStream>;
  onResume?(): Promise<void> | void;
  stop?(): Promise<void> | void;
}

export type TunnelDriverFactory = (ctx: TunnelDriverContext) => JsTunnelDriver | Promise<JsTunnelDriver>;

export interface ScriptTunnelDeclaration {
  id: string;
  endpoints: string[];
  handler: string;
  sessionCredential?: string;
  accountId?: string;
  sessionId?: string;
  tls?: ScriptTlsPolicy;
}

/** ADR-064/066/146: manifest account metadata; login/status implicitly bind to account.session. */
export interface ScriptAccountRequirement {
  /** Named sessions. First session is the account's connect/status entry.
   * Host pre-resolves all prerequisites and holds their complete credential
   * lease before calling handlers. Handlers return ScriptAccountState;
   * authenticated MUST include a server-verified accountId. No ctx.sessions
   * dynamic invocation exists. Silent preparation cannot use input/passwords. */
  sessions?: ScriptAccountSessionDeclaration[];
  id: string;
  name?: string;
  instructions?: string;
  /** Declared tunnel ID required before checking/login (same package or `tunnelPackageId`). */
  tunnelId?: string;
  /** Optional dependency package ID providing `tunnelId`. */
  tunnelPackageId?: string;
  /** Approved HTTPS origin to check before requiring the tunnel. */
  directProbeOrigin?: string;
  /** Tunnel activation policy (`"required"` by default; `"onDemand"` starts direct and lazily activates the tunnel on `ctx.fetch(..., { tunnel: "tunnel" })`). */
  tunnelMode?: "required" | "onDemand";
  /** This namespace is an address, not a minimum-privilege isolation sandbox. */
  authentication?: {
    namespace: string;
    interactiveWeb: boolean;
  };
}

export interface ScriptSchool { id:string;name:string;type:{id:string;name:string}; }
export interface ScriptPackageDependencySpec {
  packageId: string;
  publicKey: { algorithm: "ed25519"; value: string };
  minVersion: string;
  maxVersionExclusive: string;
}
export interface ScriptCapabilityTunnelRequirement {
  tunnelId?: string;
  tunnelPackageId?: string;
  directProbeOrigin?: string;
  tunnelMode?: "required" | "onDemand";
}

export type ScriptPasswordOutcome = "authenticated" | "interactionRequired" | "credentialsRejected" | "accountDisabled" | "unknown";
export type ScriptAccountReason = "verified" | "signedOut" | "primaryExpired" | "interactionRequired" | "credentialsRejected" | "accountDisabled" | "recoveryBlocked" | "networkUnknown";

export type ScriptAccountState = import("./generated/ts/account.session.js").AccountSession;

export type QueryControls = import("./generated/ts/query.controls.js").QueryControls;
export type QueryControlsParams = import("./generated/ts/params.query.controls.js").ParamsQueryControls;
export type QueryFilters = NonNullable<QueryControlsParams["current"]>;
export type QueryFilterValue = QueryFilters[string];
/** Query changes only on explicit submit. current/changed refresh dependent
 * metadata without submitting; preserve valid draft values and clear dependents.
 * timeRange is {start,end} in the field's required school IANA timeZone. */
export type GradesListParams = import("./generated/ts/params.grades.list.js").ParamsGradesList;
export type ClassroomAvailableParams = import("./generated/ts/params.classroom.available.js").ParamsClassroomAvailable;
/** Room capacities have distinct meanings; missing is unknown. coverage
 * refers to appliedFilters/query scope, never an implicit all-campus guarantee. */
export type ClassroomAvailable = import("./generated/ts/classroom.available.js").ClassroomAvailable;

/** ADR-084: read-only complete phone directory. Empty params; local search and
 * user-triggered system dialing belong to the host. No script launch API. */
export type PhoneDirectory = import("./generated/ts/directory.phones.js").DirectoryPhones;

/** ADR-086 / ADR-138 §3: host-owned detail pages; declarations do not grant execution.
 * At most 32 pages, with unique ids; up to three requested tabs are shown.
 * Same-school same-template pages are deduplicated by the host, except
 * `package` pages, which are listed per declaration.
 */
export type ScriptPageEntry =
  | {
      id: string;
      title: string;
      template: import("./generated/ts/surfaces.js").ScriptNativePageTemplate;
      tab?: boolean;
    }
  | {
      id: string;
      title: string;
      /** Generic secondary page rendered from a zero-egress in-package HTML asset. */
      template: "package";
      /** Packaged `.html` entry (at most 256 KiB); see `package-page.d.ts`. */
      asset: string;
      tab?: boolean;
    };

/** ADR-092: lists saved local bindings independently of live status.
 * Only deviceId/label/commands are required; optional fields enable finite
 * supported controls. bindingVerifiedAt is historical, never online proof. */
export type ClimateDevices = import("./generated/ts/climate.devices.js").ClimateDevices;

/** ADR-099/108: optional sparse metadata, never a complete directory or send grant.
 * fields selects text before avatars; lastMessageAt requires hasContent. */
export type MessagesEnrich = import("./generated/ts/messages.enrich.js").MessagesEnrich;
export type MessagesEnrichParams = import("./generated/ts/params.messages.enrich.js").ParamsMessagesEnrich;

/** ADR-107: optional same-source read-only plan, at most three candidates and
 * 16 KiB UTF-8. Validate an explicit building and preserve school conditions or
 * return no queries. Field widgets do not define cross-date reuse semantics.
 * The host supplies school today and checks dates/budgets; params are complete. */
export type QueryPrefetch = import("./generated/ts/query.prefetch.js").QueryPrefetch;
export type QueryPrefetchParams = import("./generated/ts/params.query.prefetch.js").ParamsQueryPrefetch;
export type ClassroomPrefetch = import("./generated/ts/classroom.prefetch.js").ClassroomPrefetch;
export type ClassroomPrefetchParams = import("./generated/ts/params.classroom.prefetch.js").ParamsClassroomPrefetch;

/** get returns null for absence; entry distinguishes a stored null. */
export interface ScriptStore {
  get(key: string): Promise<ScriptStateValue | null>;
  entry(key: string): Promise<ScriptDataRecord | null>;
  set(key: string, value: ScriptStateValue): Promise<void>;
  delete(key: string): Promise<void>;
  list(options?: {prefix?: string; afterKey?: string; limit?: number}): Promise<ScriptDataRecord[]>;
}
export interface ScriptPersistentStore extends ScriptStore {
  /** Commit just this key immediately; later invocation failure preserves the write. */
  save?(key: string, value: ScriptStateValue): Promise<void>;
  /** Commit removal immediately. Conflicts with staged changes to this key. */
  remove?(key: string): Promise<void>;
}
export interface ScriptCache extends ScriptStore {
  set(key: string, value: ScriptStateValue, options?: {ttlSeconds: number}): Promise<void>;
  getOrLoad<T extends ScriptStateValue>(key: string, load: () => Promise<T>, options?: {ttlSeconds: number}): Promise<T>;
}
export interface ScriptCredentialObject {
  get(key: string): Promise<string | null>;
  entry(key: string): Promise<CredentialRecord | null>;
  getJSON(key: string): Promise<ScriptStateValue | null>;
  set(key: string, value: string, options?: Omit<CredentialOptions, 'namespace'>): Promise<void>;
  setJSON(key: string, value: ScriptStateValue, options?: Omit<CredentialOptions, 'namespace'>): Promise<void>;
  delete(key: string): Promise<void>;
  flush(): Promise<void>;
}
