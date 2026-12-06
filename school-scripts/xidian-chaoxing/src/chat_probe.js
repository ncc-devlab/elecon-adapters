/*! Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0 */
// ADR-057: fixed phases and booleans only; never IDs, names, URLs or bodies.
export function chatProbe(ctx, stage, event, http = 0, flags = [], elapsedMs = 0) {
  try {
    const bits = Array.from({ length: 8 }, (_, i) =>
      flags[i] === true ? "1" : flags[i] === false ? "0" : "?",
    ).join("");
    const status = Number.isInteger(http) && http >= 100 && http <= 599 ? http : 0;
    const ms = Number.isFinite(elapsedMs) ? Math.round(Math.max(0, Math.min(120000, elapsedMs))) : 0;
    ctx.log?.("info", `probe/1 stage=${stage} event=${event} http=${status} ms=${ms} flags=${bits}`);
  } catch {
    // Diagnostics cannot change optional metadata or authentication behavior.
  }
}

function now(ctx) {
  try {
    const value = ctx.now();
    return Number.isFinite(value) ? value : 0;
  } catch {
    return 0;
  }
}

export function chatContext(ctx) {
  return {
    ...ctx,
    fetch: async (url, init) => {
      const stage = url.includes("/getUserImToken")
        ? 17
        : url.includes("joined_chatgroups") || url.includes("contacts/users")
          ? 18
          : url.includes("/getUsers4C")
            ? 22
            : url.startsWith("https://photo.chaoxing.com/") ||
                url.startsWith("https://p.ananas.chaoxing.com/") ||
                url.startsWith("https://p.cldisk.com/")
              ? 23
              : url.includes("/messageroaming")
                ? 29
                : url.includes("/user_channels/list")
                  ? 30
                  : url.includes("/chatgroups/") && url.includes("/mute/")
                    ? 31
                    : url.includes("/chatgroups/") && url.includes("/white/users/")
                      ? 32
                      : url.includes("/chatgroups/") && /\/admin(?:\?|$)/.test(url)
                        ? 20
                        : url.includes("/chatgroups/") && /\/users(?:\?|$)/.test(url)
                          ? 21
                          : url.includes("/chatgroups/")
                            ? 19
                            : null;
      const started = now(ctx);
      // Bit 7 distinguishes fetch timing from zero-duration response-shape
      // observations. On stage 18, bit 0 is group (1) versus contacts (0).
      const flags = [
        stage === 18 ? url.includes("joined_chatgroups") : undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        true,
      ];
      try {
        const response = await ctx.fetch(url, init);
        if (stage)
          chatProbe(ctx, stage, response.ok ? "ok" : "failed", response.status, flags, now(ctx) - started);
        return response;
      } catch (error) {
        if (stage) chatProbe(ctx, stage, "failed", 0, flags, now(ctx) - started);
        throw error;
      }
    },
  };
}
