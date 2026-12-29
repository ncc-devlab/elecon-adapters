/*! Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0 */
import { defineAccount } from "@elecon/sdk";
import { termList } from "./academic.js";
import { loginSystemOf } from "./errors.js";
import { createLogin } from "./login.js";
import { profileName } from "./profile.js";
import { requireParams, serviceError } from "./service_session.js";
import { readSession } from "./session.js";
import { establishAcademicSession } from "./webview_login.js";

const schoolAccount = defineAccount({ id: "school" });

export function createAccountSession(role) {
  return async (ctx, params = {}) => {
    requireParams(params, ["account", "operation"]);
    const { account, operation } = params;
    if (!["status", "login"].includes(operation)) throw serviceError("input_invalid_request");
    if (account !== "school") throw serviceError("input_invalid_request");
    const schoolState = (state, reason) => schoolAccount.report(ctx, state, reason);
    if (operation === "login") await createLogin(role)(ctx, { forceLogin: true, passwordLogin: true });
    const system = role === "postgraduate" ? "yjspt" : "ehall";
    try {
      let saved = await readSession(ctx, system);
      const ids = await readSession(ctx, "ids");
      if (!saved?.cookies?.length && !ids?.cookies?.length) return schoolState({ status: "signedOut" });
      try {
        // Verify the actual service without the business query's login wrapper.
        await termList(ctx, { role });
      } catch (error) {
        if (loginSystemOf(error) !== system) throw error;
        if (!ids?.cookies?.length) return schoolState({ status: "unknown" }, "networkUnknown");
        // A rejected child ticket proves nothing about IDS. Exchange existing
        // SSO once and verify the business API; status never opens a browser or
        // retrieves/submits a saved password.
        await establishAcademicSession(ctx, system, { ...ids.data, role }, ctx.now() + 30000);
      }
      saved = await readSession(ctx, system);
      const id = saved?.data?.studentId;
      // Optional school-owned display metadata; never use an identifier as a
      // person's name, and never pass arbitrary account settings to the UI.
      const label = profileName(saved?.data?.accountLabel);
      return schoolState({
        status: "authenticated",
        ...(typeof id === "string" && id ? { accountId: id } : {}),
        ...(label ? { accountLabel: label } : {}),
        checkedAt: new Date(ctx.now()).toISOString(),
      });
    } catch (error) {
      const expired = loginSystemOf(error) === system && error.authStage === "primary";
      return schoolState({
        status: expired ? "expired" : "unknown",
        ...(expired ? { checkedAt: new Date(ctx.now()).toISOString() } : {}),
      });
    }
  };
}
