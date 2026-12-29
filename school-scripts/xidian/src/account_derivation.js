/*! Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0 */

import { publishIdsSession, verifyIdsWithClient } from "./ids_verification.js";
import { acquireSchoolLogin } from "./password_login.js";
import { serviceError } from "./service_session.js";
import { createClient, readSession } from "./session.js";

// A persisted Cookie or student number is not proof of the current principal.
// The same read-only endpoint is used by the official IDS account page.
export async function verifyIds(ctx) {
  const saved = await readSession(ctx, "ids");
  if (!saved?.cookies?.length) return { status: "signedOut" };
  const client = await createClient(ctx, "ids", { initialSession: saved });
  const verified = await verifyIdsWithClient(ctx, client);
  if (verified.status !== "authenticated") return verified;
  // Legacy service jars are not graph nodes. Bind them conservatively to the
  // independently verified root, including migration from unbound records.
  // Save the marker only AFTER cleanup: a partial failure must retry cleanup.
  if (client.session.data.verifiedSubject !== verified.accountId) {
    client.session.data = {
      role: client.session.data.role,
      authFlow: client.session.data.authFlow,
      verifiedSubject: verified.accountId,
      ...(/^\d{6,20}$/.test(verified.accountId) ? { studentId: verified.accountId } : {}),
    };
    await publishIdsSession(ctx, client.session);
  }
  return verified;
}

export function createAccountDerivationHandlers(role) {
  return {
    verifyIds,
    // The host invokes this handler only for the explicitly requested root
    // login. Derived preparation never has an input or password presenter.
    async acquireIds(ctx) {
      return acquireSchoolLogin(ctx, {}, role, async (session) => {
        const verified = session.verified ?? (await verifyIds(ctx));
        if (verified.status !== "authenticated") throw serviceError("authentication_required");
        return verified;
      });
    },
  };
}
