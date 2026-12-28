import type { EleconContext, EleconFetchInit, Response } from "./globals.js";
import type { DefinedCredentialRef } from "./runtime.js";

export interface MockResponseSpec {
  status?: number;
  statusText?: string;
  url?: string;
  headers?: Record<string, string | string[]>;
  body?: string;
  json?: unknown;
  bytes?: Uint8Array;
}

export interface MockLogEntry {
  level: string;
  message: string;
  at: number;
}

export interface MockFetchCall {
  url: string;
  init: EleconFetchInit;
}

export interface MockContextOptions {
  locale?: string;
  now?: number | (() => number);
  credentials?: Record<string, unknown>;
  /** Optional credential allowlist mimicking capability `credentials` / `session` scoping (`credential_scope_mismatch`). */
  allowedCredentials?: Array<string | DefinedCredentialRef>;
  /** Optional hook invoked when `ctx.credentials.flush()` is called. */
  onCredentialsFlush?: () => Promise<void> | void;
  storage?: Record<string, Record<string, unknown>>;
  cache?: Record<string, Record<string, unknown>>;
  assets?: Record<string, string | Uint8Array>;
  fetch?: (url: string, init?: EleconFetchInit) => Promise<MockResponseSpec | Response> | MockResponseSpec | Response;
  routes?: Record<
    string,
    MockResponseSpec | ((url: string, init?: EleconFetchInit) => Promise<MockResponseSpec> | MockResponseSpec)
  >;
  browser?: Record<string, unknown>;
  ui?: Record<string, unknown>;
  files?: Record<string, unknown>;
  accounts?: Record<string, unknown>;
}

export interface MockEleconContext extends EleconContext {
  readonly storage: NonNullable<EleconContext["storage"]>;
  readonly cache: NonNullable<EleconContext["cache"]>;
  readonly logs: MockLogEntry[];
  readonly fetchCalls: MockFetchCall[];
  readonly accountReports: Array<Record<string, unknown>>;
  readonly storageRecords: Map<string, unknown>;
  readonly cacheRecords: Map<string, unknown>;
  setNow(nextMs: number): void;
  advanceNow(deltaMs: number): number;
}

export declare function assertSerializableOutput<T>(value: T, code?: string): T;
export declare function createMockResponse(spec?: MockResponseSpec, fallbackUrl?: string): Response;
export declare function createMockContext(options?: MockContextOptions): MockEleconContext;
export declare function withMockElecon<T>(ctx: MockEleconContext, fn: (ctx: MockEleconContext) => Promise<T> | T): Promise<T>;
