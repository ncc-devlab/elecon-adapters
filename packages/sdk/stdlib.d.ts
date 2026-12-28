/** Ambient module declarations for Elecon host built-in `elecon:*` virtual modules. */

declare module "elecon:html" {
  export interface DomNode {
    type: string;
    parent: DomNode | null;
    prev: DomNode | null;
    next: DomNode | null;
    children?: DomNode[];
    data?: string;
    name?: string;
    attribs?: Record<string, string>;
  }
  export interface Element extends DomNode {
    type: "tag" | "script" | "style";
    name: string;
    attribs: Record<string, string>;
    children: DomNode[];
  }
  export interface Document extends DomNode {
    type: "root";
    children: DomNode[];
  }
  export interface Text extends DomNode {
    type: "text";
    data: string;
  }
  export interface Comment extends DomNode {
    type: "comment";
    data: string;
  }

  export function parseDocument(data: string, options?: Record<string, unknown>): Document;
  export class Parser {
    constructor(cbs?: Record<string, unknown>, options?: Record<string, unknown>);
    write(chunk: string): void;
    end(chunk?: string): void;
  }
  export function selectAll(selector: string, elements: DomNode | DomNode[]): Element[];
  export function selectOne(selector: string, elements: DomNode | DomNode[]): Element | null;
  export function isTag(node: DomNode): node is Element;
  export function isText(node: DomNode): node is Text;
  export function isCDATA(node: DomNode): boolean;
  export function hasChildren(node: DomNode): boolean;
  export function getText(node: DomNode | DomNode[]): string;
  export function textContent(node: DomNode | DomNode[]): string;
  export function innerText(node: DomNode | DomNode[]): string;
  export function getChildren(elem: DomNode): DomNode[];
  export function getParent(elem: DomNode): DomNode | null;
  export function getSiblings(elem: DomNode): DomNode[];
  export function getAttributeValue(elem: Element, name: string): string | undefined;
  export function hasAttrib(elem: Element, name: string): boolean;
  export function getName(elem: Element): string;
  export function find(test: (elem: DomNode) => boolean, nodes: DomNode[], recurse: boolean, limit: number): DomNode[];
  export function findOne(test: (elem: Element) => boolean, nodes: DomNode[], recurse?: boolean): Element | null;
  export function findAll(test: (elem: Element) => boolean, nodes: DomNode[]): Element[];
  export function findOneChild(test: (elem: DomNode) => boolean, nodes: DomNode[]): DomNode | undefined;
  export function existsOne(test: (elem: Element) => boolean, nodes: DomNode[]): boolean;
  export function filter(test: (elem: DomNode) => boolean, element: DomNode | DomNode[], recurse?: boolean, limit?: number): DomNode[];
  export function nextElementSibling(elem: DomNode): Element | null;
  export function prevElementSibling(elem: DomNode): Element | null;
  export function removeElement(elem: DomNode): void;
  export function replaceElement(elem: DomNode, replacement: DomNode): void;
  export function normalizeDate(s: unknown): string | null;
  export function makeUrlAbsolute(href: string, origin: string): string;

  export interface LoadHtmlOptions {
    /** Base URL used by `href()`, `src()`, and `form().action` for relative URL resolution. */
    baseUrl?: string;
    /** Optional input character cap before parsing. */
    maxLength?: number;
  }

  export type HtmlAttrMatcher =
    | string
    | RegExp
    | boolean
    | ((value: string | undefined) => boolean);

  export type HtmlTextMatcher = string | RegExp | ((text: string) => boolean);

  export interface HtmlFilter {
    tag?: string | readonly string[];
    selector?: string;
    id?: string;
    className?: string | readonly string[];
    attrs?: Record<string, HtmlAttrMatcher>;
    text?: HtmlTextMatcher;
    direct?: boolean;
    where?: (node: HtmlNode) => boolean;
  }

  export interface HtmlTextOptions {
    skip?: string | readonly string[];
    maxLength?: number;
  }

  export interface HtmlToTextOptions extends HtmlTextOptions {
    readable?: boolean;
    maxInputLength?: number;
  }

  export interface HtmlFormInput {
    tag: "input" | "select" | "textarea" | "button";
    type: string;
    id: string;
    name: string;
    value: string;
    disabled: boolean;
    checked: boolean;
    node: HtmlNode;
  }

  export interface HtmlForm {
    node: HtmlNode;
    id: string;
    action: string;
    method: string;
    inputs: HtmlFormInput[];
    fields: Record<string, string>;
    hidden: Record<string, string>;
    field(nameOrId: string): string | undefined;
  }

  export interface HtmlTableOptions {
    maxRows?: number;
    maxCols?: number;
    maxCellChars?: number;
    minRows?: number;
    minCols?: number;
    allowNested?: boolean;
  }

  export interface HtmlTable {
    caption?: string;
    headerRowCount: number;
    headers: string[];
    rows: string[][];
    records(): Record<string, string>[];
  }

  export class HtmlNode {
    readonly raw: DomNode;
    readonly isDocument: boolean;
    readonly tag: string;
    readonly id: string;
    readonly classes: string[];
    readonly attrs: Readonly<Record<string, string>>;
    attr(name: string): string | undefined;
    hasAttr(name: string): boolean;
    hasClass(name: string): boolean;
    href(baseUrl?: string): string | null;
    src(baseUrl?: string): string | null;
    is(selector: string): boolean;
    matches(filter: string | HtmlFilter): boolean;
    one(selector: string): HtmlNode | null;
    all(selector: string): HtmlNode[];
    has(selector: string): boolean;
    find(filter: string | HtmlFilter): HtmlNode | null;
    findAll(filter?: string | HtmlFilter, limit?: number): HtmlNode[];
    children(filter?: string | HtmlFilter): HtmlNode[];
    parent(): HtmlNode | null;
    closest(filter: string | HtmlFilter): HtmlNode | null;
    next(filter?: string | HtmlFilter): HtmlNode | null;
    prev(filter?: string | HtmlFilter): HtmlNode | null;
    siblings(filter?: string | HtmlFilter): HtmlNode[];
    text(options?: HtmlTextOptions): string;
    readableText(options?: HtmlTextOptions): string;
    form(selector?: string): HtmlForm | null;
    forms(selector?: string): HtmlForm[];
    table(options?: HtmlTableOptions): HtmlTable | null;
  }

  export function loadHtml(html: unknown, options?: LoadHtmlOptions): HtmlNode;
  export function wrapHtmlNode(node: DomNode, baseUrl?: string): HtmlNode;
  export function htmlToText(html: unknown, options?: HtmlToTextOptions): string;
}

declare module "elecon:net" {
  export interface ParsedUrl {
    scheme: "http" | "https";
    host: string;
    origin: string;
    path: string;
    query: string;
    hash: string;
  }

  export interface Cookie {
    name: string;
    value: string;
    domain: string;
    hostOnly: boolean;
    path: string;
    isSecure: boolean;
    isHttpOnly: boolean;
    expiresDate?: number;
    sameSite?: "Lax" | "Strict" | "None";
    pathKnown?: boolean;
    capturedUrl?: string;
  }

  export interface BrowserCookieInput {
    name?: unknown;
    value?: unknown;
    domain?: string;
    path?: string;
    isSecure?: boolean;
    isHttpOnly?: boolean;
    expiresDate?: number;
    sameSite?: string;
  }

  export interface BrowserCookieRecord {
    name: string;
    value: string;
    path: string;
    isSecure: boolean;
    isHttpOnly: boolean;
    domain?: string;
    expiresDate?: number;
    sameSite?: "Lax" | "Strict" | "None";
  }

  export interface CookieScopeOptions {
    allowedSites?: readonly string[];
  }

  export interface HttpRequestOptions {
    method?: string;
    headers?: Record<string, string>;
    body?: string | Uint8Array | URLSearchParams;
    redirect?: "follow" | "manual" | "error";
    followBodyRedirects?: boolean;
    maxRedirects?: number;
    tunnel?: "default" | "direct" | "tunnel";
    timeoutMs?: number;
    signal?: AbortSignal | null;
  }

  export interface HttpClientOptions extends CookieScopeOptions {
    jar?: CookieJar;
    allowedOrigins?: readonly string[] | ReadonlySet<string>;
    maxRedirects?: number;
    userAgent?: string;
    tunnel?: "default" | "direct" | "tunnel";
    timeoutMs?: number;
    defaultHeaders?: Record<string, string>;
    getCookies?: (url: string, target: ParsedUrl) => readonly Cookie[];
    onCookies?: (received: readonly Cookie[], url: string, target: ParsedUrl) => Promise<void> | void;
    onOriginDenied?: (target: ParsedUrl) => never;
    rewriteUrl?: (url: string, hop: number, target: ParsedUrl) => string;
    rewriteRedirect?: (resolvedUrl: string, hop: number) => string;
  }

  export interface HttpClient {
    readonly jar: CookieJar;
    request(url: string, init?: HttpRequestOptions): Promise<import("./types.js").ScriptResponse>;
    getText(url: string, init?: HttpRequestOptions): Promise<string>;
    getJSON<T = unknown>(url: string, init?: HttpRequestOptions): Promise<T>;
    postForm(
      url: string,
      fields?: Record<string, unknown>,
      init?: HttpRequestOptions,
    ): Promise<import("./types.js").ScriptResponse>;
    postJSON(url: string, value: unknown, init?: HttpRequestOptions): Promise<import("./types.js").ScriptResponse>;
  }

  export class CookieJar {
    constructor(initial?: readonly Cookie[], options?: CookieScopeOptions);
    cookies: Cookie[];
    headerFor(url: string, now?: number): string;
    browserCookiesFor(url: string, now?: number): BrowserCookieRecord[];
    ingestSetCookies(setCookieLines: readonly string[], url: string, now?: number): Cookie[];
    ingestBrowserCookies(url: string, records: readonly BrowserCookieInput[], now?: number): Cookie[];
    replaceBrowserCookies(url: string, records: readonly BrowserCookieInput[], now?: number): void;
    prune(now?: number): void;
    toJSON(): Cookie[];
  }

  export function parseUrl(value: string): ParsedUrl;
  export function resolveUrl(value: string, base: string): string;
  export function encodeForm(fields?: Record<string, unknown>): string;
  export function domainMatches(host: string, domain: string, options?: CookieScopeOptions): boolean;
  export function parseSetCookie(
    line: string,
    url: string,
    now?: number,
    options?: CookieScopeOptions,
  ): Cookie | null;
  export function normalizeBrowserCookies(
    url: string,
    records: readonly BrowserCookieInput[],
    options?: CookieScopeOptions,
  ): Cookie[];
  export function mergeCookies(
    existing: readonly Cookie[],
    incoming: readonly Cookie[],
    options?: CookieScopeOptions,
  ): Cookie[];
  export function replaceBrowserCookiesForUrl(
    existing: readonly Cookie[],
    url: string,
    records: readonly BrowserCookieInput[],
    options?: CookieScopeOptions,
  ): Cookie[];
  export function cookieHeader(
    source: readonly Cookie[] | { cookies?: readonly Cookie[] } | null | undefined,
    url: string,
    now?: number,
    options?: CookieScopeOptions,
  ): string;
  export function browserCookiesForUrl(
    source: readonly Cookie[] | { cookies?: readonly Cookie[] } | null | undefined,
    url: string,
    now?: number,
    options?: CookieScopeOptions,
  ): BrowserCookieRecord[];
  export function createCookieJar(initial?: readonly Cookie[], options?: CookieScopeOptions): CookieJar;
  export function createHttpClient(options?: HttpClientOptions): HttpClient;
  export function createHttpClient(
    ctx: Pick<import("./types.js").ScriptContext, "fetch"> & {
      now?: () => number;
      log?: (level: "debug" | "info" | "warn" | "error", message: string) => void;
    },
    options?: HttpClientOptions,
  ): HttpClient;
}

declare module "elecon:crypto" {
  export type BytesInput = string | Uint8Array | ArrayBuffer | ArrayBufferView | ArrayLike<number>;

  export interface AesPaddingOptions {
    /** Disable PKCS#7 padding (caller must supply 16-byte block-aligned buffers). */
    disablePadding?: boolean;
  }

  export interface Pbkdf2Options {
    /** Iteration count (positive integer). */
    c: number;
    /** Output key length in bytes (defaults to 32). */
    dkLen?: number;
  }

  export interface StreamingHasher {
    update(data: Uint8Array): this;
    digest(): Uint8Array;
    digestInto(out: Uint8Array): void;
    destroy(): void;
  }

  export interface EleconHash {
    (data: BytesInput): Uint8Array;
    readonly blockLen: number;
    readonly outputLen: number;
    create(): StreamingHasher;
  }

  export interface BlockCipher {
    encrypt(plaintext: Uint8Array): Uint8Array;
    decrypt(ciphertext: Uint8Array): Uint8Array;
  }

  // Hashes (@noble/hashes)
  export const md5: EleconHash;
  export const sha1: EleconHash;
  export const sha256: EleconHash;
  export const sha384: EleconHash;
  export const sha512: EleconHash;
  export function md5Hex(data: BytesInput): string;
  export function sha1Hex(data: BytesInput): string;
  export function sha256Hex(data: BytesInput): string;
  export function sha384Hex(data: BytesInput): string;
  export function sha512Hex(data: BytesInput): string;

  // MAC & KDF (@noble/hashes)
  export function hmac(hash: EleconHash, key: BytesInput, data: BytesInput): Uint8Array;
  export function hmacSha1(key: BytesInput, data: BytesInput): Uint8Array;
  export function hmacSha1Hex(key: BytesInput, data: BytesInput): string;
  export function hmacSha256(key: BytesInput, data: BytesInput): Uint8Array;
  export function hmacSha256Hex(key: BytesInput, data: BytesInput): string;
  export function hmacSha512(key: BytesInput, data: BytesInput): Uint8Array;
  export function hmacSha512Hex(key: BytesInput, data: BytesInput): string;
  export function pbkdf2(
    hash: EleconHash,
    password: BytesInput,
    salt: BytesInput,
    opts: Pbkdf2Options,
  ): Uint8Array;
  export function hkdf(
    hash: EleconHash,
    ikm: BytesInput,
    salt: BytesInput | undefined,
    info: BytesInput | undefined,
    length: number,
  ): Uint8Array;

  // High-level AES-128/192/256 helpers (@noble/ciphers)
  export function aesCbcEncrypt(
    plaintext: BytesInput,
    key: BytesInput,
    iv: BytesInput,
    options?: AesPaddingOptions,
  ): Uint8Array;
  export function aesCbcDecrypt(
    ciphertext: BytesInput,
    key: BytesInput,
    iv: BytesInput,
    options?: AesPaddingOptions,
  ): Uint8Array;
  export function aesEcbEncrypt(
    plaintext: BytesInput,
    key: BytesInput,
    options?: AesPaddingOptions,
  ): Uint8Array;
  export function aesEcbDecrypt(
    ciphertext: BytesInput,
    key: BytesInput,
    options?: AesPaddingOptions,
  ): Uint8Array;
  export function aesCtrEncrypt(plaintext: BytesInput, key: BytesInput, iv: BytesInput): Uint8Array;
  export function aesCtrDecrypt(ciphertext: BytesInput, key: BytesInput, iv: BytesInput): Uint8Array;
  export function aesCfbEncrypt(plaintext: BytesInput, key: BytesInput, iv: BytesInput): Uint8Array;
  export function aesCfbDecrypt(ciphertext: BytesInput, key: BytesInput, iv: BytesInput): Uint8Array;
  export function aesGcmEncrypt(
    plaintext: BytesInput,
    key: BytesInput,
    nonce: BytesInput,
    aad?: BytesInput,
  ): Uint8Array;
  export function aesGcmDecrypt(
    ciphertext: BytesInput,
    key: BytesInput,
    nonce: BytesInput,
    aad?: BytesInput,
  ): Uint8Array;

  // Low-level @noble/ciphers AES constructors
  export function cbc(key: Uint8Array, iv: Uint8Array, options?: AesPaddingOptions): BlockCipher;
  export function ecb(key: Uint8Array, options?: AesPaddingOptions): BlockCipher;
  export function ctr(key: Uint8Array, iv: Uint8Array): BlockCipher;
  export function cfb(key: Uint8Array, iv: Uint8Array): BlockCipher;
  export function gcm(key: Uint8Array, nonce: Uint8Array, aad?: Uint8Array): BlockCipher;

  // Encodings & byte helpers
  export function toBytes(input: BytesInput): Uint8Array;
  export function utf8ToBytes(input: string): Uint8Array;
  export function bytesToUtf8(bytes: Uint8Array): string;
  export function bytesToHex(bytes: Uint8Array): string;
  export function hexToBytes(hex: string): Uint8Array;
  export function base64Encode(input: BytesInput): string;
  export function base64Decode(text: string): Uint8Array;
  export function base64UrlEncode(input: BytesInput): string;
  export function base64UrlDecode(text: string): Uint8Array;
  export function concatBytes(...arrays: Uint8Array[]): Uint8Array;
  export function equalBytes(a: Uint8Array, b: Uint8Array): boolean;
  /** Cryptographically secure random bytes backed by `crypto.getRandomValues` (`0..65536` bytes). */
  export function randomBytes(length: number): Uint8Array;
}
