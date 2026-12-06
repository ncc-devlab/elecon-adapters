/*! Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0 */
// Independent adapter for the documented Worker v1 protocol. No campus
// Cookie/password/identifier is sent to this public service.
import { verifyIds } from "./account_derivation.js";
import { requireParams, serviceError } from "./service_session.js";

const PUBLIC_REVIEWS_BASE = "https://elecon.xidian.one/teacher_review";
const REVIEWS_ORIGIN = "https://elecon-teacher-reviews.nancunchild.workers.dev";
const address = { namespace: "xidian.reviews" };
const invalid = () => serviceError("source_response_invalid");
// biome-ignore lint/suspicious/noControlCharactersInRegex: Reject control characters in public review text; preserve tabs and newlines.
const forbiddenControls = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/;
function text(value, max, min = 1) {
  if (typeof value !== "string" || value.length < min || value.length > max || forbiddenControls.test(value))
    throw invalid();
  return value;
}
function teacherId(id) {
  if (typeof id !== "string" || !/^[1-9][0-9]{0,19}$/.test(id)) throw serviceError("input_invalid_request");
  return `xidian:${id}`;
}
function statistics(row) {
  const total = row.review_count,
    good = row.good_count;
  if (!Number.isSafeInteger(total) || !Number.isSafeInteger(good) || total < 0 || good < 0 || good > total)
    throw invalid();
  return { total, good, bad: total - good };
}
async function api(ctx, path, { body, token, requestId } = {}) {
  const base = body ? REVIEWS_ORIGIN : PUBLIC_REVIEWS_BASE;
  const response = await ctx.fetch(`${base}/api/v1${path}`, {
    method: body ? "POST" : "GET",
    redirect: "manual",
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(requestId ? { "Idempotency-Key": requestId } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  // Never forward a Bearer or submission through a redirect.
  if (!response.ok)
    throw serviceError(response.status === 401 ? "authentication_required" : "source_response_invalid");
  const value = await response.json();
  if (!value || value.error || !value.data || typeof value.data !== "object") throw invalid();
  return value.data;
}
// Worker v1 still stores imported reviews in separate groups. Keep that
// migration detail here, outside the common contract and native page.
export async function facultyReviews(ctx, params = {}) {
  requireParams(params, ["teacherId", "teacherName", "cursor"]);
  const id = teacherId(params.teacherId),
    name = text(params.teacherName, 200);
  let position = null;
  if (params.cursor != null) {
    try {
      position = JSON.parse(text(params.cursor, 2048));
      if (
        !Array.isArray(position) ||
        position.length !== 4 ||
        position[0] !== id ||
        position[1] !== name ||
        (position[2] !== null && typeof position[2] !== "string") ||
        (position[3] !== null &&
          (typeof position[3] !== "string" || !position[3] || position[3].length > 512))
      )
        throw invalid();
    } catch {
      throw serviceError("input_invalid_request");
    }
  }
  const groups = await api(ctx, `/legacy/groups?name=${encodeURIComponent(name)}`);
  if (!Array.isArray(groups.items) || groups.items.length > 200) throw invalid();
  const teacher = await api(ctx, `/teachers/${encodeURIComponent(id)}`);
  if (teacher.id !== id) throw invalid();
  const counts = statistics(teacher);
  const buckets = [{ id: null, count: counts.total }];
  const groupIds = new Set();
  for (const row of groups.items) {
    if (row.teacher_name !== name) throw invalid();
    const group = text(row.id, 200);
    if (groupIds.has(group)) throw invalid();
    groupIds.add(group);
    // Already assigned groups are included by the teacher endpoint, or belong
    // to another teacher. Never double count them while the server cleans up.
    if (row.teacher_id != null) continue;
    const value = statistics(row);
    for (const key of ["total", "good", "bad"]) {
      counts[key] += value[key];
      if (!Number.isSafeInteger(counts[key])) throw invalid();
    }
    buckets.push({ id: group, count: value.total });
  }
  let index = position == null ? 0 : buckets.findIndex((row) => row.id === position[2]);
  if (index < 0) throw serviceError("input_invalid_request");
  const cursor = position?.[3];
  // Skip partitions known to be empty, but never enumerate their review pages.
  while (index < buckets.length - 1 && buckets[index].count === 0 && !cursor) index++;
  const group = buckets[index].id;
  const path =
    group === null
      ? `/teachers/${encodeURIComponent(id)}/reviews`
      : `/groups/${encodeURIComponent(group)}/reviews`;
  const page = await api(ctx, `${path}?limit=20${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
  if (!Array.isArray(page.items) || page.items.length > 20) throw invalid();
  const seen = new Set();
  const items = page.items.map((row) => {
    if (
      group === null
        ? row.teacher_id !== id
        : row.group_id !== group || row.teacher_name !== name || row.teacher_id != null
    )
      throw invalid();
    if (
      ![0, 1].includes(row.is_good) ||
      !Number.isSafeInteger(row.created_at) ||
      row.created_at < 0 ||
      row.created_at > 253402300799
    )
      throw invalid();
    const reviewId = text(row.id, 200);
    if (seen.has(reviewId)) throw invalid();
    seen.add(reviewId);
    return {
      id: reviewId,
      subject: text(row.subject, 200),
      content: text(row.content, 10000),
      isGood: row.is_good === 1,
      createdAt: new Date(row.created_at * 1000).toISOString(),
      source: text(row.source, 200),
    };
  });
  let next;
  if (page.nextCursor != null) {
    const remote = text(page.nextCursor, 512);
    if (remote === cursor || !items.length) throw invalid();
    next = [id, name, group, remote];
  } else {
    index++;
    while (index < buckets.length && buckets[index].count === 0) index++;
    if (index < buckets.length) next = [id, name, buckets[index].id, null];
  }
  return {
    teacherId: params.teacherId,
    items,
    statistics: counts,
    sourceLabel: "教师评价",
    sourceUrl: PUBLIC_REVIEWS_BASE,
    ...(next ? { nextCursor: text(JSON.stringify(next), 2048) } : {}),
  };
}

export async function facultyReviewSubmit(ctx, params = {}) {
  requireParams(params, ["teacherId", "subject", "content", "isGood", "requestId"]);
  const id = teacherId(params.teacherId);
  const subject = text(params.subject, 120).trim().normalize("NFC");
  const content = text(params.content, 2000, 5).trim().normalize("NFC");
  if (
    !subject ||
    content.length < 5 ||
    typeof params.isGood !== "boolean" ||
    !/^[A-Za-z0-9_-]{16,128}$/.test(params.requestId ?? "")
  )
    throw serviceError("input_invalid_request");
  // A fresh online proof is required even while the host's short lease is valid.
  const ids = await verifyIds(ctx);
  if (ids.status !== "authenticated") throw serviceError("authentication_required");
  const binding = JSON.stringify([REVIEWS_ORIGIN, ids.accountId]);
  const saved = await ctx.credentials.get("session", address);
  let state = saved ? JSON.parse(saved.value) : null;
  if (!state || state.binding !== binding) state = { version: 1, binding };
  const payload = { teacherId: id, subject, content, isGood: params.isGood };
  if (state.last && JSON.stringify(state.last.payload) === JSON.stringify(payload))
    return {
      teacherId: params.teacherId,
      requestId: state.last.requestId,
      status: state.last.result.status,
      reviewId: state.last.result.id,
    };
  // Keep unresolved requests across page/process lifetimes. A newly composed,
  // explicitly submitted draft must not erase an earlier unknown outcome.
  const pending = state.pending ?? [];
  if (!Array.isArray(pending) || pending.length > 8) throw invalid();
  if (
    pending.some(
      (row) => row.requestId === params.requestId && JSON.stringify(row.payload) !== JSON.stringify(payload),
    )
  )
    throw serviceError("input_invalid_request");
  const previous = pending.find((row) => JSON.stringify(row.payload) === JSON.stringify(payload));
  if (!previous && pending.length >= 8) throw ctx.errors.create("review_unresolved_limit");
  const requestId = previous?.requestId ?? params.requestId;
  const persist = async () => {
    await ctx.credentials.set("session", JSON.stringify(state), {
      ...address,
      type: "token",
      scope: [REVIEWS_ORIGIN],
      expiresAt: null,
    });
    await ctx.credentials.flush();
  };
  if (!state.token || state.expiresAt <= ctx.now() + 30000) {
    const options = { ...address, binding };
    const publicKey = await ctx.signing.publicKey("identity", options);
    const challenge = await api(ctx, "/auth/challenges", { body: { publicKey } });
    if (
      challenge.algorithm !== "ECDSA_P256_SHA256_P1363" ||
      !Number.isSafeInteger(challenge.expiresAt) ||
      challenge.expiresAt * 1000 <= ctx.now() ||
      challenge.expiresAt * 1000 > ctx.now() + 310000
    )
      throw invalid();
    text(challenge.challengeId, 36, 36);
    text(challenge.message, 2048);
    // Pin the protocol audience and challenge; no general remote signing oracle.
    if (
      !challenge.message.startsWith(
        `elecon-reviews:v1\nelecon-teacher-reviews-v1\n${challenge.challengeId}\n`,
      ) ||
      challenge.message.split("\n").length !== 5
    )
      throw invalid();
    const signature = await ctx.signing.sign("identity", challenge.message, options);
    const auth = await api(ctx, "/auth/sessions", {
      body: { challengeId: challenge.challengeId, signature, campusLoginChecked: true },
    });
    if (
      !/^[A-Za-z0-9_-]{43}$/.test(auth.token ?? "") ||
      !Number.isSafeInteger(auth.expiresAt) ||
      auth.expiresAt * 1000 <= ctx.now() ||
      auth.eligibility !== "client_reported_school_login"
    )
      throw invalid();
    state.token = auth.token;
    state.expiresAt = auth.expiresAt * 1000;
    await persist();
  }
  state.pending = previous ? pending : [...pending, { requestId, payload }];
  await persist(); // durable BEFORE the one submission; no automatic retry
  let result;
  try {
    result = await api(ctx, "/reviews", { body: payload, token: state.token, requestId });
  } catch (error) {
    if (error?.code === "authentication_required") {
      delete state.token;
      await persist();
    }
    return { teacherId: params.teacherId, requestId, status: "unknown" };
  }
  if (
    !["pending", "published", "rejected", "hidden", "deleted"].includes(result.status) ||
    typeof result.id !== "string" ||
    !result.id ||
    result.id.length > 200
  )
    return { teacherId: params.teacherId, requestId, status: "unknown" };
  state.last = { requestId, payload, result: { id: result.id, status: result.status } };
  state.pending = state.pending.filter((row) => row.requestId !== requestId);
  await persist();
  return { teacherId: params.teacherId, requestId, status: result.status, reviewId: result.id };
}
