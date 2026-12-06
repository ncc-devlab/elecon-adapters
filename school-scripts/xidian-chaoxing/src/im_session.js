/*! Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0 */
import { remoteId, serviceClient, serviceError } from "../../xidian/src/service_session.js";
import { chaoxingClient, ORIGINS } from "./account.js";

const ADDRESS = { namespace: "xidian.services" };
const KEY = "chaoxing-im";
const REST = "https://a1-vip6.easemob.com/cx-dev/cxstudy/";
const config = { id: "chaoxing", name: "学习通", origins: ORIGINS };

async function savedIm(ctx, client) {
  const record = await ctx.credentials.get(KEY, ADDRESS);
  if (!record) return null;
  let value;
  try {
    value = JSON.parse(record.value);
  } catch {
    throw serviceError();
  }
  if (value?.version !== 1 || typeof value.token !== "string" || !value.token || value.token.length > 4096)
    throw serviceError();
  const account = {
    id: remoteId(value.accountId),
    tid: remoteId(value.tid),
    fid: remoteId(value.fid),
    token: value.token,
    label: client.accountLabel ?? "",
  };
  if (!client.accountId || client.accountId !== account.id) throw serviceError("authentication_required");
  return account;
}

// Issuance alone is not target-service proof: authenticate the exact IM user
// against its existing read-only membership endpoint. Never open a socket or
// send/ACK a message as part of session preparation.
async function verifyTarget(ctx, account) {
  const response = await ctx.fetch(`${REST}users/${encodeURIComponent(account.tid)}/contacts/users`, {
    method: "GET",
    redirect: "manual",
    headers: { Authorization: `Bearer ${account.token}` },
  });
  if (response.status === 401) return false;
  // A feature/ACL denial does not prove the parent or IM identity expired.
  if (!response.ok) throw serviceError();
  let value;
  try {
    value = await response.json();
  } catch {
    throw serviceError();
  }
  if (
    !value ||
    value.error ||
    value.error_description ||
    !Array.isArray(value.data) ||
    value.data.length > 10000
  )
    throw serviceError();
  return true;
}

export async function exchangeIm(ctx) {
  const { account } = await chaoxingClient(ctx);
  if (!(await verifyTarget(ctx, account))) throw serviceError("authentication_required");
  await ctx.credentials.set(
    KEY,
    JSON.stringify({
      version: 1,
      accountId: account.id,
      tid: account.tid,
      fid: account.fid,
      token: account.token,
    }),
    {
      ...ADDRESS,
      type: "token",
      scope: [REST, "wss://im-api-wechat-vip6.easemob.com/websocket"],
      expiresAt: null,
    },
  );
  return { status: "authenticated", accountId: account.tid, checkedAt: new Date(ctx.now()).toISOString() };
}

export async function verifyIm(ctx) {
  const client = await serviceClient(ctx, config);
  const account = await savedIm(ctx, client);
  if (!account) return { status: "signedOut" };
  if (!(await verifyTarget(ctx, account))) return { status: "expired" };
  return { status: "authenticated", accountId: account.tid, checkedAt: new Date(ctx.now()).toISOString() };
}

export async function chaoxingImClient(ctx) {
  const client = await serviceClient(ctx, config);
  const account = await savedIm(ctx, client);
  // Direct invocation compatibility: old SDK fixtures have no named IM
  // session. Their business request still performs its existing target proof.
  return account ? { client, account } : chaoxingClient(ctx);
}
