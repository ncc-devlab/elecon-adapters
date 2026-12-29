/*! Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0 */

import { loginSystemOf } from "./errors.js";

// ADR-034 §3 / ADR-035 §2: the installed school owns the academic route.
// Kept separate from leaf errors.js so companion packages sharing session.js
// never bundle Xidian's interactive login and slider-captcha chunks.
export function withSchoolAuth(role, handler) {
  return async (ctx, params = {}) => {
    if (params.role != null && params.role !== role) throw new Error("xidian_school_role_mismatch");
    const loggedIn = new Set();
    for (;;) {
      try {
        return await handler(ctx, { ...params, role });
      } catch (error) {
        const system = loginSystemOf(error);
        if (!system || loggedIn.has(system)) throw error;
        loggedIn.add(system);
        const login = await import("./login.js");
        if (system === "ehall" || system === "yjspt") {
          await login.recoverAcademicSession(ctx, role, system);
        } else {
          await login.createLogin(role)(ctx, { ...params, system });
        }
      }
    }
  };
}

export function undergraduateOnly(handler) {
  return async (ctx, params = {}) => {
    if (params.role != null && params.role !== "undergraduate") {
      throw new Error("xidian_school_role_mismatch");
    }
    return handler(ctx, params);
  };
}
