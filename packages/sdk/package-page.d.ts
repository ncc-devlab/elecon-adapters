/** SDK 1. Include this declaration for signed Android/iOS package HTML pages. */
import type { PageAction, ScriptImage } from "./types.js";

export type PageRecordValue =
  | null | boolean | number | string
  | PageRecordValue[]
  | { [name: string]: PageRecordValue };

export interface PackagePage {
  /** Frozen JSON arguments passed when opened via `ctx.browser.interact({ asset, args })` (empty array for static pages). */
  readonly args: readonly PageRecordValue[];
  storage: {
    entry(dataset: string, key: string): Promise<{ value: PageRecordValue; revision: string }>;
    write(dataset: string, key: string, revision: string, value: PageRecordValue): Promise<null>;
    remove(dataset: string, key: string, revision: string): Promise<null>;
  };
  /** Invokes a declared same-package shareable read (including `page.query`), without interactive input. */
  query(capability: string, params?: Record<string, PageRecordValue>): Promise<unknown>;
  /** Runs this package's `page.action` in the foreground. Call synchronously from a
   * user gesture; each call admits one operation and is never retried by the host. */
  invoke(action: string, input?: string): Promise<PageAction>;
  /** Completes a transient `ctx.browser.interact({ asset })` session and returns `value` to the calling script. */
  complete?(value?: PageRecordValue): Promise<null>;
  scanQRCode(): Promise<{ text: string; format: "qrCode" } | null>;
  capturePhoto(): Promise<ScriptImage | null>;
}

declare global {
  interface Window { readonly eleconPage: PackagePage; }
}
