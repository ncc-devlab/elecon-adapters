// Synthetic pure-JS app tunnel template (ADR-146):
// Control plane uses ordinary defineAccount + defineSession + defineCredential;
// Data plane uses defineTunnel({ connect }) executed in the dedicated JsTunnelWorker isolate.
import { defineAccount, defineCredential, defineSession, defineTunnel, errors } from "@elecon/sdk";

export const VPN_ORIGIN = "https://vpn.example.invalid";
export const SERVICE_ORIGIN = "https://service.example.invalid";
export const vpnStateCred = defineCredential("example.vpn", "session");

export const vpnSession = defineSession({
  id: "vpn",
  credentials: [vpnStateCred],
  verify: async (ctx) => {
    const saved = await vpnStateCred.getJSON(ctx);
    if (!saved || typeof saved.accountId !== "string") {
      return { status: "signedOut" };
    }
    return {
      status: "authenticated",
      accountId: saved.accountId,
      checkedAt: new Date(ctx.now()).toISOString(),
    };
  },
  acquire: async (ctx) => {
    const result = await ctx.browser.interact({
      url: `${VPN_ORIGIN}/login`,
      origins: [VPN_ORIGIN],
      cookieUrls: [VPN_ORIGIN],
      doneLabel: "已完成",
      onCheck: async ({ cookies }) => {
        const matched = cookies
          .flatMap((group) => group.cookies ?? [])
          .find((entry) => entry && entry.name === "vpn_session" && entry.value);
        if (!matched) return { done: false, hint: "请完成登录后继续" };
        const probe = await fetch(`${VPN_ORIGIN}/api/me`, { tunnel: "direct" });
        if (!probe.ok) return { done: false };
        return { done: true, value: { token: matched.value } };
      },
    });
    if (result.status !== "completed" || !result.value) {
      throw errors.cancelled();
    }
    await vpnStateCred.setJSON(ctx, { accountId: "student-example", ...result.value });
    return {
      status: "authenticated",
      accountId: "student-example",
      checkedAt: new Date(ctx.now()).toISOString(),
    };
  },
});

export const vpnAccount = defineAccount({
  id: "vpn",
  name: "School VPN",
  instructions: "Synthetic template: replace with real school VPN protocol and verification.",
  sessions: [vpnSession],
});

export const campusTunnel = defineTunnel({
  id: "campus-vpn",
  endpoints: ["tls://vpn.example.invalid:443"],
  sessionCredential: vpnStateCred,
  session: vpnSession,
  async connect(ctx) {
    const state = await ctx.state.getJSON();
    if (!state) throw ctx.errors.authRequired("missing_state");
    return {
      async resolve() {
        return ["10.0.0.1"];
      },
      async dial(target) {
        // Replace with protocol framing over ctx.socket.openTls(...)
        void target;
        throw ctx.errors.unavailable("template_stub");
      },
    };
  },
});

export async function noticeList() {
  // The host selects the declared pure-JS tunnel for this capability.
  const response = await fetch(`${SERVICE_ORIGIN}/notices`);
  if (!response.ok) throw errors.invalidResponse();
  return response.json(); // Replace with the school's standard-data normalization.
}
