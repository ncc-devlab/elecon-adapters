import type { ParamsQueryControls } from "./generated/ts/params.query.controls.js";
import type { QueryControls } from "./generated/ts/query.controls.js";
import type { AdapterCapabilityMap } from "./generated/ts/sdk_contract.js";
import type { EleconContext } from "./globals.js";
import type {
  CredentialOptions,
  CredentialRecord,
  ScriptAccountReason,
  ScriptAccountState,
  ScriptCache,
  ScriptCardEntry,
  ScriptContext,
  ScriptErrors,
  ScriptOriginTlsRule,
  ScriptPackageDependencySpec,
  ScriptPageEntry,
  ScriptPersistentStore,
  ScriptRequiredSession,
  ScriptSchool,
  ScriptSessionPrerequisite,
  ScriptStateValue,
  ScriptTlsPolicy,
  TunnelDriverFactory,
} from "./types.js";

export declare const ELECON_ADAPTER: unique symbol;
export declare const ELECON_VARIANTS: unique symbol;
export declare const ELECON_CREDENTIAL: unique symbol;
export declare const ELECON_SESSION: unique symbol;
export declare const ELECON_ACCOUNT: unique symbol;
export declare const ELECON_DATASET: unique symbol;
export declare const ELECON_SETTING: unique symbol;
export declare const ELECON_TUNNEL: unique symbol;

export type CredentialContextLike = Pick<ScriptContext, "credentials">;
export type StorageContextLike = Pick<ScriptContext, "storage">;
export type CacheContextLike = Pick<ScriptContext, "cache">;
export type AccountContextLike = Pick<ScriptContext, "accounts" | "now">;
export type DefinedCredentialWriteOptions = Omit<CredentialOptions, "namespace">;

/** Covariant reference accepted wherever a declared credential handle is expected. */
export interface DefinedCredentialRef {
  readonly namespace: string;
  readonly key: string;
  readonly address: string;
  readonly [ELECON_CREDENTIAL]: true;
}

/**
 * First-class `namespace/key` credential handle that keeps manifest declarations
 * and runtime reads/writes in sync without repeating string literals.
 */
export interface DefinedCredential<
  TNamespace extends string = string,
  TKey extends string = string,
  TValue = unknown,
> extends DefinedCredentialRef {
  readonly namespace: TNamespace;
  readonly key: TKey;
  readonly address: `${TNamespace}/${TKey}`;
  readonly [ELECON_CREDENTIAL]: true;
  toString(): `${TNamespace}/${TKey}`;
  entry(ctx: CredentialContextLike): Promise<CredentialRecord | null>;
  get(ctx: CredentialContextLike): Promise<string | null>;
  getJSON<T = TValue>(ctx: CredentialContextLike): Promise<T | null>;
  set(ctx: CredentialContextLike, value: string, options?: DefinedCredentialWriteOptions): Promise<void>;
  setJSON(ctx: CredentialContextLike, value: TValue, options?: DefinedCredentialWriteOptions): Promise<void>;
  delete(ctx: CredentialContextLike): Promise<void>;
}

export declare function defineCredential<TNamespace extends string, TKey extends string>(
  namespace: TNamespace,
  key: TKey,
): DefinedCredential<TNamespace, TKey, unknown>;
export declare function defineCredential<
  TValue,
  TNamespace extends string = string,
  TKey extends string = string,
>(namespace: TNamespace, key: TKey): DefinedCredential<TNamespace, TKey, TValue>;

export interface TunnelSpec {
  id: string;
  /** 1–16 declared outbound TLS endpoint rules (`tls://<host|*.domain|ip>:<port>`). */
  endpoints: string[];
  /** Optional `namespace/key` credential (or `defineCredential(...)` handle) readable/writable by the data-plane worker. */
  sessionCredential?: DefinedCredentialRef | string;
  /** Optional same-package named session prepared via the account session DAG before dialing. */
  session?: DefinedSession | ScriptRequiredSession;
  /** Optional custom TLS trust anchor policy for `ctx.socket.openTls(...)`. */
  tls?: ScriptTlsPolicy;
  /** Single-stage async connect factory returning `{ resolve, dial, onResume?, stop? }` inside `JsTunnelWorker`. */
  connect: TunnelDriverFactory;
}

export interface DefinedTunnel extends TunnelSpec {
  readonly [ELECON_TUNNEL]: true;
  toString(): string;
}

export declare function defineTunnel(spec: TunnelSpec): DefinedTunnel;

export type TunnelReference =
  | DefinedTunnel
  | string
  | { readonly packageId: string; readonly tunnelId: string };

/** Structured error helpers (delegates to `elecon.errors` in QuickJS, with a matching Node unit-test fallback). */
export declare const errors: ScriptErrors;

export interface DatasetListOptions {
  prefix?: string;
  afterKey?: string;
  limit?: number;
}

export interface StorageDatasetSpec {
  id: string;
  kind: "storage";
  version?: number;
  ttlSeconds?: null;
  maxEntries: number;
  maxBytes: number;
}

export interface CacheDatasetSpec {
  id: string;
  kind: "cache";
  version?: number;
  ttlSeconds?: number;
  maxEntries: number;
  maxBytes: number;
}

export type DatasetSpec = StorageDatasetSpec | CacheDatasetSpec;

/** Covariant metadata reference accepted wherever a declared dataset handle is expected. */
export interface DefinedDatasetRef {
  readonly id: string;
  readonly kind: "storage" | "cache";
  readonly version: number;
  readonly ttlSeconds: number | null;
  readonly maxEntries: number;
  readonly maxBytes: number;
  readonly [ELECON_DATASET]: true;
}

export interface TypedDataRecord<TValue extends ScriptStateValue = ScriptStateValue> {
  readonly key: string;
  readonly value: TValue;
  readonly fetchedAt: number;
  readonly freshUntil: number | null;
}

export interface DefinedStorageDataset<TValue extends ScriptStateValue = ScriptStateValue>
  extends DefinedDatasetRef {
  readonly kind: "storage";
  readonly ttlSeconds: null;
  toString(): string;
  open(ctx: StorageContextLike): ScriptPersistentStore;
  entry(ctx: StorageContextLike, key: string): Promise<TypedDataRecord<TValue> | null>;
  get(ctx: StorageContextLike, key: string): Promise<TValue | null>;
  set(ctx: StorageContextLike, key: string, value: TValue): Promise<void>;
  delete(ctx: StorageContextLike, key: string): Promise<void>;
  list(ctx: StorageContextLike, options?: DatasetListOptions): Promise<Array<TypedDataRecord<TValue>>>;
  /** Commit just this key immediately to persistent storage. */
  save(ctx: StorageContextLike, key: string, value: TValue): Promise<void>;
  /** Commit removal immediately to persistent storage. */
  remove(ctx: StorageContextLike, key: string): Promise<void>;
}

export interface DefinedCacheDataset<TValue extends ScriptStateValue = ScriptStateValue>
  extends DefinedDatasetRef {
  readonly kind: "cache";
  readonly ttlSeconds: number;
  toString(): string;
  open(ctx: CacheContextLike): ScriptCache;
  entry(ctx: CacheContextLike, key: string): Promise<TypedDataRecord<TValue> | null>;
  get(ctx: CacheContextLike, key: string): Promise<TValue | null>;
  set(
    ctx: CacheContextLike,
    key: string,
    value: TValue,
    options?: { ttlSeconds: number },
  ): Promise<void>;
  delete(ctx: CacheContextLike, key: string): Promise<void>;
  list(ctx: CacheContextLike, options?: DatasetListOptions): Promise<Array<TypedDataRecord<TValue>>>;
  getOrLoad<T extends TValue = TValue>(
    ctx: CacheContextLike,
    key: string,
    load: () => Promise<T>,
    options?: { ttlSeconds: number },
  ): Promise<T>;
}

export type DefinedDataset<TValue extends ScriptStateValue = ScriptStateValue> =
  | DefinedStorageDataset<TValue>
  | DefinedCacheDataset<TValue>;

export declare function defineDataset<TValue extends ScriptStateValue = ScriptStateValue>(
  spec: StorageDatasetSpec,
): DefinedStorageDataset<TValue>;
export declare function defineDataset<TValue extends ScriptStateValue = ScriptStateValue>(
  spec: CacheDatasetSpec,
): DefinedCacheDataset<TValue>;

export interface SettingFieldSpec {
  id: string;
  dataset: DefinedDatasetRef | string;
  key?: string;
  /** The contract and the host settings editor only support plain text fields. */
  kind: "text";
  label: Record<string, string>;
  description: Record<string, string>;
  /** 1-1024; the host defaults to 1024. */
  maxBytes?: number;
}
export interface DefinedSetting extends Omit<SettingFieldSpec, "dataset" | "key"> {
  readonly dataset: string;
  readonly datasetRef?: DefinedDatasetRef;
  readonly key: string;
  readonly [ELECON_SETTING]: true;
  toString(): string;
  /** Read the current string setting value, or `null` when unset. */
  get(ctx: StorageContextLike): Promise<string | null>;
  /** Read a non-blank string setting value or throw `errors.configRequired({ setting: this })`. */
  require(ctx: StorageContextLike): Promise<string>;
  /** Stage an updated string setting value in the backing storage dataset. */
  set(ctx: StorageContextLike, value: string): Promise<void>;
  /** Stage removal of this setting from the backing storage dataset. */
  delete(ctx: StorageContextLike): Promise<void>;
}
export declare function defineSetting(spec: SettingFieldSpec): DefinedSetting;

export interface SessionSpec {
  id: string;
  /** Account ID owning this session when referenced across capabilities before binding. */
  accountId?: string;
  /** Complete `namespace/key` credential addresses (or `defineCredential(...)` handles) touched by `verify`, `acquire`, and `logout`. */
  credentials: Array<DefinedCredentialRef | string>;
  verify: (ctx: EleconContext) => Promise<ScriptAccountState>;
  acquire: (ctx: EleconContext) => Promise<ScriptAccountState>;
  /** Optional logout handler invoked by synthesized `account.session` (`operation: "logout"`). */
  logout?: (ctx: EleconContext) => Promise<ScriptAccountState>;
  /** Prerequisite sessions (`exchange` mode by default when non-empty; `userInput` when omitted). */
  requires?: Array<DefinedSession | ScriptSessionPrerequisite>;
  /** Override acquisition mode (e.g. `"userInput"` for foreground-only proofs that still depend on a root session). */
  acquisition?: "userInput" | "exchange";
  methodId?: string;
}
export interface DefinedSession extends SessionSpec {
  readonly sessionId: string;
  readonly [ELECON_SESSION]: true;
  toString(): string;
  /** Construct a typed `authentication_required` error bound to this session. */
  authRequired(options?: { reason?: string }): ReturnType<ScriptErrors["authRequired"]>;
}
export declare function defineSession(spec: SessionSpec): DefinedSession;

export interface AccountSessionParams {
  account?: string;
  operation?: "status" | "login" | "logout";
}

export interface AccountSpec {
  id: string;
  /** Optional override; defaults to `locales` `"account.<id>.name"` or built-in template. */
  name?: string;
  /** Optional override; defaults to `locales` `"account.<id>.instructions"` or built-in template. */
  instructions?: string;
  sessions?: DefinedSession[];
  authentication?: {
    namespace: string;
    interactiveWeb: boolean;
  };
  /** Declared tunnel required when checking/logging into this account (same package or `{ packageId, tunnelId }`). */
  tunnel?: TunnelReference;
  directProbeOrigin?: string;
  /** Tunnel activation policy (`"required"` by default; `"onDemand"` starts direct and lazily activates on `fetch(..., { tunnel: "tunnel" })`). */
  tunnelMode?: "required" | "onDemand";
  /** Optional status probe used by the compiler-synthesized `account.session` capability. */
  status?: (ctx: EleconContext) => Promise<ScriptAccountState>;
  /** Optional interactive login handler used by the compiler-synthesized `account.session` capability. */
  login?: (ctx: EleconContext) => Promise<ScriptAccountState>;
  /** Optional logout handler used by the compiler-synthesized `account.session` capability. */
  logout?: (ctx: EleconContext) => Promise<ScriptAccountState>;
  /** Private datasets touched by `status` / `login` / `logout` (auto-merged into synthesized `account.session`). */
  datasets?: Array<DefinedDatasetRef | string>;
  /** Credential addresses touched by `status` / `login` / `logout` (auto-merged into synthesized `account.session`). */
  credentials?: Array<DefinedCredentialRef | string>;
}
export interface DefinedAccount extends AccountSpec {
  readonly [ELECON_ACCOUNT]: true;
  toString(): string;
  /** Construct a typed `authentication_required` error bound to this account. */
  authRequired(options?: { reason?: string }): ReturnType<ScriptErrors["authRequired"]>;
  /** Report an account state transition to `ctx.accounts?.report(...)` with sensible default reasons and return `state`. */
  report<T extends ScriptAccountState>(
    ctx: Partial<Pick<ScriptContext, "accounts">> | undefined,
    state: T,
    reason?: ScriptAccountReason,
  ): Promise<T>;
  /** Dispatch a standard `account.session` invocation (`status` / `login` / `logout`) for this account. */
  dispatchSession(ctx: EleconContext | AccountContextLike, params?: AccountSessionParams): Promise<ScriptAccountState>;
}
export declare function defineAccount(spec: AccountSpec): DefinedAccount;

export type QueryControlsHookParams = Omit<ParamsQueryControls, "target"> & { target?: ParamsQueryControls["target"] };
export type QueryControlsHookResult = Omit<QueryControls, "target"> & { target?: QueryControls["target"] };

export interface CapabilityOptions<TParams = Record<string, unknown>> {
  /** Required named session(s) prepared by the host before running this capability. */
  session?: DefinedSession | ScriptRequiredSession | Array<DefinedSession | ScriptRequiredSession>;
  /** Bound account for non-DAG portal/service capabilities (e.g. `forum.session`). */
  account?: DefinedAccount | string;
  /** Additional `namespace/key` credential addresses (or `defineCredential(...)` handles) accessed outside `session`. */
  credentials?: Array<DefinedCredentialRef | string>;
  /** Drop declared credential allowlist and take a Profile-wide exclusive lock (e.g. for `credentials.list()`). */
  exclusive?: boolean;
  /** Private datasets accessed by this capability (`defineDataset(...)`). */
  datasets?: Array<DefinedDatasetRef | string>;
  /** Additional origins specifically associated with this capability. */
  origins?: string[];
  /** Declared app tunnel required when `directProbeOrigin` is unreachable or omitted (or lazily activated when `tunnelMode: "onDemand"`). */
  tunnel?: TunnelReference;
  /** Approved HTTPS origin probed for direct campus reachability before requiring `tunnel`. */
  directProbeOrigin?: string;
  /** Tunnel activation policy (`"required"` by default; `"onDemand"` starts direct and lazily engages `tunnel` via `fetch(..., { tunnel: "tunnel" })`). */
  tunnelMode?: "required" | "onDemand";
  /** Override host default cache freshness / preload behavior. */
  cache?: {
    ttlSeconds?: number;
    preload?: boolean;
    params?: Partial<TParams> & Record<string, unknown>;
  };
  /** Attached dynamic filter form hook (for `grades.list` and `classroom.available`). */
  controls?: (ctx: EleconContext, params: QueryControlsHookParams) => Promise<QueryControlsHookResult>;
  /** Attached read-only prefetch planner hook. */
  prefetch?: (ctx: EleconContext, params: Record<string, unknown>) => Promise<unknown>;
}

export type CapabilityRun<TParams = Record<string, unknown>, TResult = unknown> = (
  ctx: EleconContext,
  params: TParams,
) => Promise<TResult>;

export type CapabilitySpec<TParams = Record<string, unknown>, TResult = unknown> =
  | CapabilityRun<TParams, TResult>
  | (CapabilityOptions<TParams> & { run: CapabilityRun<TParams, TResult> });

export type CapabilityId = keyof AdapterCapabilityMap;
export type CapabilityFn<K extends CapabilityId> = Extract<
  NonNullable<AdapterCapabilityMap[K]>,
  (...args: never[]) => unknown
>;
export type CapabilityParams<K extends CapabilityId> = Parameters<CapabilityFn<K>>[1];
export type CapabilityResult<K extends CapabilityId> = Awaited<ReturnType<CapabilityFn<K>>>;

export interface AdapterPermissions {
  browser?: boolean;
  scanner?: boolean;
  tlsNotary?: boolean;
  deviceInputs?: Array<"camera" | "image" | "location" | "file">;
}

export interface AdapterSpec {
  id: string;
  version: string;
  schoolId: string;
  name: string;
  school?: ScriptSchool;
  homeTitle?: string;
  /** Allowed HTTP(S) / WSS origins (exact or `https://*.domain` subdomain wildcards). */
  origins?: string[];
  /** Optional explicit HTTPS origin TLS trust-anchor rules. */
  tls?: ScriptOriginTlsRule[];
  /** Optional allowed private/campus IP CIDR rules. */
  ipAllow?: string[];
  /** Explicit host capabilities required by this adapter (verified statically by the compiler). */
  permissions?: AdapterPermissions;
  dependencies?: ScriptPackageDependencySpec[];
  accounts?: DefinedAccount[];
  datasets?: DefinedDatasetRef[];
  settings?: DefinedSetting[];
  tunnels?: DefinedTunnel[];
  cards?: ScriptCardEntry[];
  pages?: ScriptPageEntry[];
  /** Explicit capability map (`{ "notice.list": fn | { session?, ..., run } }`). */
  capabilities?: AdapterCapabilityMap;
  /** Default locale when `locales/*.json` exists. */
  defaultLocale?: string;
  /** Replace auto-discovered assets with an explicit `logicalPath -> relativeFilePath` map. */
  assets?: Record<string, string>;
  /** Extra static assets merged on top of auto-discovered `assets/` + `LICENSE`. */
  extraAssets?: Record<string, string>;
  /** Optional banner comment prepended to compiled JS chunks. */
  banner?: string;
}

export interface DefinedAdapter extends AdapterSpec {
  readonly [ELECON_ADAPTER]: true;
}

export declare function defineAdapter(spec: AdapterSpec): DefinedAdapter;

export type DefinedVariants = readonly string[] & { readonly [ELECON_VARIANTS]: true };

/** Declare a multi-variant package where each relative module default-exports `defineAdapter(...)`. */
export declare function defineVariants(entries: readonly string[]): DefinedVariants;

export interface ParseJsonInputOptions {
  /** Require a plain JSON object when true (default: `true`). */
  expectObject?: boolean;
}

export declare function parseJsonInput<T = Record<string, unknown>>(
  input: unknown,
  fallback?: T,
  options?: ParseJsonInputOptions,
): T;

export type PageRouteHandler<TInput = Record<string, unknown>, TResult = unknown> = (
  ctx: EleconContext,
  input: TInput,
  params: Record<string, unknown>,
) => Promise<TResult> | TResult;

export interface PageRouteGroup {
  actions?: Record<string, PageRouteHandler<any, any>>;
  queries?: Record<string, PageRouteHandler<any, any>>;
  onAction?: (ctx: EleconContext, params: { action: string; input?: string }) => Promise<unknown>;
  onQuery?: (ctx: EleconContext, params: { query: string; input?: string }) => Promise<unknown>;
}

export interface PageRouterSpec {
  /** Automatically parse `params.input` as a JSON object for route handlers (default: `true`). */
  json?: boolean;
  actions?: Record<string, PageRouteHandler<any, any>>;
  queries?: Record<string, PageRouteHandler<any, any>>;
  pages?: Record<string, PageRouteGroup>;
  defaultAction?: (ctx: EleconContext, params: { action: string; input?: string }) => Promise<unknown>;
  defaultQuery?: (ctx: EleconContext, params: { query: string; input?: string }) => Promise<unknown>;
}

export interface PageRouter {
  readonly action: (ctx: EleconContext, params?: { action?: string; input?: string }) => Promise<any>;
  readonly query: (ctx: EleconContext, params?: { query?: string; input?: string }) => Promise<any>;
}

/** Declarative router for `page.action` and `page.query` capabilities across one or more `template: "package"` pages. */
export declare function definePageRouter(spec?: PageRouterSpec): PageRouter;
