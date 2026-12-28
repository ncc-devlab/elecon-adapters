/*! Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0 */
// Exposes Xidian community pIDS verification as a first-class Elecon account
// (`account: "pids"`, `session: "ticket"`), backed by the base school IDS session.
import { defineAccount, defineSession } from "@elecon/sdk";
import { readAuthSession, readCachedIdsSubject, verifyIdsSubject } from "./ids_bridge.js";
import { ensurePidsTicket, PIDS_CREDENTIALS, readValidPidsTicket } from "./pids.js";
import { requireParams, serviceError } from "./service_session.js";

export const PIDS_SESSION_CREDENTIALS = ["xidian.auth/ids", "xidian.auth/ehall", ...PIDS_CREDENTIALS];

/**
 * Verifies the persisted pIDS ticket against the current Xidian IDS principal.
 * Never performs a TLSNotary proof during status checks.
 */
export async function verifyPidsSession(ctx) {
  const ids = await readAuthSession(ctx, "ids");
  if (!ids?.cookies?.length) return { status: "signedOut" };
  let subject = readCachedIdsSubject(ids);
  if (!subject) {
    const live = await verifyIdsSubject(ctx);
    if (live.status !== "authenticated") return live;
    subject = live.accountId;
  }
  const ticket = await readValidPidsTicket(ctx, subject);
  if (ticket.status !== "authenticated") {
    return {
      status: ticket.status,
      ...(ticket.status === "expired" ? { checkedAt: new Date(ctx.now()).toISOString() } : {}),
    };
  }
  return {
    status: "authenticated",
    accountId: subject,
    checkedAt: new Date(ctx.now()).toISOString(),
  };
}

/**
 * Foreground-only acquisition: verifies live Xidian IDS principal and runs a
 * TLSNotary Proxy proof to mint and persist a 90-day pIDS ES256 ticket bound
 * to the host-protected holder key (`xidian.pids/holder` + `xidian.pids/ticket`).
 */
export async function acquirePidsSession(ctx) {
  const ids = await verifyIdsSubject(ctx);
  if (ids.status !== "authenticated") throw serviceError("authentication_required");
  await ensurePidsTicket(ctx, ids.accountId, { forceRefresh: true });
  return {
    status: "authenticated",
    accountId: ids.accountId,
    checkedAt: new Date(ctx.now()).toISOString(),
  };
}

export async function accountSession(ctx, params = {}) {
  requireParams(params, ["account", "operation"]);
  const { account, operation } = params;
  if (account !== "pids" || !["status", "login"].includes(operation)) {
    throw serviceError("input_invalid_request");
  }
  if (operation === "login") return acquirePidsSession(ctx);
  return verifyPidsSession(ctx);
}

export function createPidsAccount(role) {
  const pidsSession = defineSession({
    id: "ticket",
    methodId: "tlsn-proof",
    acquisition: "userInput",
    credentials: PIDS_SESSION_CREDENTIALS,
    requires: [
      {
        packageId: `school-xidian-${role}`,
        accountId: "school",
        sessionId: "ids",
      },
    ],
    verify: verifyPidsSession,
    acquire: acquirePidsSession,
  });

  const pidsAccount = defineAccount({
    id: "pids",
    sessions: [pidsSession],
  });

  return { pidsSession, pidsAccount };
}
