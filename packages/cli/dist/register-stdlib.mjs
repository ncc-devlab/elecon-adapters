import * as nodeModule from "node:module";

const stdlib = {
  "elecon:html": new URL("../assets/stdlib/html.bundle.js", import.meta.url).href,
  "elecon:net": new URL("../assets/stdlib/net.bundle.js", import.meta.url).href,
  "elecon:crypto": new URL("../assets/stdlib/crypto.bundle.js", import.meta.url).href,
};

let stdlibMap = stdlib;

export function initialize(data) {
  if (data && typeof data === "object") {
    stdlibMap = data;
  }
}

export function resolve(specifier, context, nextResolve) {
  if (Object.hasOwn(stdlibMap, specifier)) {
    return { url: stdlibMap[specifier], shortCircuit: true };
  }
  return nextResolve(specifier, context);
}

const isLoaderThread = new URL(import.meta.url).searchParams.get("elecon-loader") === "1";
if (!isLoaderThread) {
  if (typeof nodeModule.registerHooks === "function") {
    nodeModule.registerHooks({ resolve });
  } else if (typeof nodeModule.register === "function") {
    const loaderUrl = new URL(import.meta.url);
    loaderUrl.searchParams.set("elecon-loader", "1");
    nodeModule.register(loaderUrl.href, import.meta.url, { data: stdlib });
  }
}
