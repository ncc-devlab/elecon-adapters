// Generate build input from the actual production adapter; no credentials or
// activity identifiers. No official library is downloaded/bundled here.

import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const result = await build({
  stdin: {
    contents: `import {checkinCaptcha} from '../src/checkin_captcha.js';
      export const capabilities={'notice.list':async ctx=>{
        const result=await checkinCaptcha(ctx);
        return {items:[],sourceSystem:result.status};
      }};`,
    resolveDir: fileURLToPath(new URL(".", import.meta.url)),
  },
  bundle: true,
  format: "esm",
  write: false,
  target: "es2020",
});
if (!process.argv[2]) throw new Error("output path required");
writeFileSync(
  process.argv[2],
  JSON.stringify({ ELECON_CAPTCHA_PROBE_SOURCE: Buffer.from(result.outputFiles[0].text).toString("base64") }),
);
