/** Trusted script execution globals (SDK 1). Compile host scripts with lib: ["ES2022"]. */
import type { PackageAssets, ScriptContext, ScriptErrors, ScriptPersistentStore } from './types.js';

export interface ScriptBusinessError extends Error {
  readonly code: 'script_business_error';
  readonly businessCode: string;
  readonly businessMessage?: string;
}
export interface EleconContext extends ScriptContext {
  readonly assets: PackageAssets;
  readonly errors: ScriptErrors;
  readonly storage?: { open(dataset: string): Required<ScriptPersistentStore> };
}
export type HeadersInit = Headers | Record<string, string> | Iterable<readonly [string, string]>;
export type BodyInit = string | URLSearchParams | ArrayBuffer | ArrayBufferView;
export interface RequestInit {
  method?: string;
  headers?: HeadersInit;
  body?: BodyInit | null;
  redirect?: 'follow' | 'manual' | 'error';
  signal?: AbortSignal | null;
}
/** Elecon fetch options: pure Web Standard `RequestInit` plus optional per-request tunnel routing and bounded timeout. */
export interface EleconFetchInit extends RequestInit {
  /** Per-request routing override (`"default"` follows capability `tunnelMode`, `"direct"` bypasses tunnel, `"tunnel"` lazily activates/uses declared tunnel). */
  tunnel?: 'default' | 'direct' | 'tunnel';
  /** Bounded per-request timeout in milliseconds (`500..30000`, capped at host timeout). */
  timeoutMs?: number;
}
export interface ResponseInit {
  status?: number;
  statusText?: string;
  headers?: HeadersInit;
}
export interface AbortEvent {
  readonly type: 'abort';
  readonly target: AbortSignal;
  readonly currentTarget: AbortSignal;
}
export type AbortListener = ((event: AbortEvent) => void) | { handleEvent(event: AbortEvent): void };

export class Headers implements Iterable<[string, string]> {
  constructor(init?: HeadersInit);
  append(name: string, value: string): void;
  set(name: string, value: string): void;
  delete(name: string): void;
  get(name: string): string | null;
  has(name: string): boolean;
  getSetCookie(): string[];
  entries(): IterableIterator<[string, string]>;
  keys(): IterableIterator<[string, string] extends [infer K, unknown] ? K : never>;
  values(): IterableIterator<string>;
  [Symbol.iterator](): IterableIterator<[string, string]>;
  forEach(callback: (value: string, key: string, headers: Headers) => void, thisArg?: unknown): void;
}
export class AbortSignal {
  private constructor();
  readonly aborted: boolean;
  readonly reason: unknown;
  onabort: ((event: AbortEvent) => void) | null;
  throwIfAborted(): void;
  addEventListener(type: 'abort', callback: AbortListener | null, options?: boolean | { once?: boolean; capture?: boolean }): void;
  removeEventListener(type: 'abort', callback: AbortListener | null, options?: boolean | { capture?: boolean }): void;
  static abort(reason?: unknown): AbortSignal;
}
export class AbortController {
  constructor();
  readonly signal: AbortSignal;
  abort(reason?: unknown): void;
}
export class Request {
  constructor(input: string | URL | Request, init?: RequestInit);
  readonly url: string;
  readonly method: string;
  readonly headers: Headers;
  readonly redirect: 'follow' | 'manual' | 'error';
  readonly signal: AbortSignal;
  readonly bodyUsed: boolean;
  bytes(): Promise<Uint8Array>;
  arrayBuffer(): Promise<ArrayBuffer>;
  text(): Promise<string>;
  json(): Promise<unknown>;
  clone(): Request;
}
export class Response {
  constructor(body?: BodyInit | null, init?: ResponseInit);
  readonly status: number;
  readonly statusText: string;
  readonly type: 'default' | 'basic';
  readonly ok: boolean;
  readonly url: string;
  readonly headers: Headers;
  readonly bodyUsed: boolean;
  bytes(): Promise<Uint8Array>;
  arrayBuffer(): Promise<ArrayBuffer>;
  text(): Promise<string>;
  json(): Promise<unknown>;
  clone(): Response;
  static json(data: unknown, init?: ResponseInit): Response;
}
export function fetch(input: string | URL | Request, init?: EleconFetchInit): Promise<Response>;

export class URL {
  constructor(url: string | URL, base?: string | URL);
  href: string; protocol: string; username: string; password: string;
  host: string; hostname: string; port: string; pathname: string; search: string; hash: string;
  readonly origin: string;
  readonly searchParams: URLSearchParams;
  toString(): string;
  toJSON(): string;
  static canParse(url: string | URL, base?: string | URL): boolean;
  static parse(url: string | URL, base?: string | URL): URL | null;
}
export class URLSearchParams implements Iterable<[string, string]> {
  constructor(init?: string | Record<string, string> | Iterable<readonly [string, string]>);
  readonly size: number;
  append(name: string, value: string): void;
  delete(name: string, value?: string): void;
  get(name: string): string | null;
  getAll(name: string): string[];
  has(name: string, value?: string): boolean;
  set(name: string, value: string): void;
  sort(): void;
  toString(): string;
  entries(): IterableIterator<[string, string]>;
  keys(): IterableIterator<string>;
  values(): IterableIterator<string>;
  [Symbol.iterator](): IterableIterator<[string, string]>;
  forEach(callback: (value: string, key: string, params: URLSearchParams) => void, thisArg?: unknown): void;
}

export class TextEncoder {
  readonly encoding: 'utf-8';
  constructor();
  encode(input?: string): Uint8Array;
}
export interface TextDecoderOptions {
  fatal?: boolean;
  ignoreBOM?: boolean;
}
export class TextDecoder {
  readonly encoding: string;
  readonly fatal: boolean;
  readonly ignoreBOM: boolean;
  constructor(label?: string, options?: TextDecoderOptions);
  decode(input?: ArrayBuffer | ArrayBufferView, options?: { stream?: false }): string;
}
export function atob(data: string): string;
export function btoa(data: string): string;

declare global {
  const elecon: EleconContext;
  const Headers: typeof import('./globals.js').Headers;
  type Headers = import('./globals.js').Headers;
  const Request: typeof import('./globals.js').Request;
  type Request = import('./globals.js').Request;
  const Response: typeof import('./globals.js').Response;
  type Response = import('./globals.js').Response;
  const AbortController: typeof import('./globals.js').AbortController;
  type AbortController = import('./globals.js').AbortController;
  const AbortSignal: typeof import('./globals.js').AbortSignal;
  type AbortSignal = import('./globals.js').AbortSignal;
  const fetch: typeof import('./globals.js').fetch;
  const URL: typeof import('./globals.js').URL;
  type URL = import('./globals.js').URL;
  const URLSearchParams: typeof import('./globals.js').URLSearchParams;
  type URLSearchParams = import('./globals.js').URLSearchParams;
  const TextEncoder: typeof import('./globals.js').TextEncoder;
  type TextEncoder = import('./globals.js').TextEncoder;
  const TextDecoder: typeof import('./globals.js').TextDecoder;
  type TextDecoder = import('./globals.js').TextDecoder;
  function atob(data: string): string;
  function btoa(data: string): string;
  const crypto: {
    getRandomValues<T extends ArrayBufferView>(array: T): T;
  };
}
