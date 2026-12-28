/*! Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0 */
// Adapter for Xidian community teacher reviews (https://rateprofessors.xidian.one,
// v1.0.0 multi-dimensional 5-star schema + pIDS Holder-of-Key write auth).
// No campus Cookie, password, or student identifier is sent to this service.
import { errors } from "@elecon/sdk";
import { verifyIdsSubject } from "./ids_bridge.js";
import { clearPidsTicket, ensurePidsTicket, signPidsChallenge } from "./pids.js";
import { requireParams, serviceError } from "./service_session.js";

const REVIEWS_ORIGIN = "https://rateprofessors.xidian.one";
const address = { namespace: "xidian.reviews" };
const invalid = () => serviceError("source_response_invalid");
// biome-ignore lint/suspicious/noControlCharactersInRegex: Reject control characters in public review text; preserve tabs and newlines.
const forbiddenControls = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/;

const TAG_CATALOG = [
  { id: "good_grading", labelZh: "给分好", labelEn: "Generous grading", polarity: "positive" },
  { id: "strict_grading", labelZh: "给分严格", labelEn: "Tough grader", polarity: "negative" },
  { id: "lenient_pass", labelZh: "会捞人/不挂科", labelEn: "Lenient pass", polarity: "positive" },
  { id: "clear_lectures", labelZh: "讲课清晰", labelEn: "Clear lectures", polarity: "positive" },
  { id: "reads_slides", labelZh: "照本宣科/念PPT", labelEn: "Reads slides", polarity: "negative" },
  { id: "high_substance", labelZh: "干货多/收获大", labelEn: "High substance", polarity: "positive" },
  { id: "heavy_homework", labelZh: "作业多", labelEn: "Heavy homework", polarity: "negative" },
  { id: "light_workload", labelZh: "课业轻松", labelEn: "Light workload", polarity: "positive" },
  { id: "heavy_labs", labelZh: "实验/项目重", labelEn: "Heavy labs/projects", polarity: "neutral" },
  { id: "exam_hints", labelZh: "划重点", labelEn: "Gives exam hints", polarity: "positive" },
  { id: "easy_exam", labelZh: "考试友好", labelEn: "Friendly exams", polarity: "positive" },
  { id: "hard_exam", labelZh: "考试偏难", labelEn: "Hard exams", polarity: "negative" },
  { id: "no_attendance", labelZh: "不点名", labelEn: "No attendance check", polarity: "positive" },
  { id: "frequent_attendance", labelZh: "常点名/严考勤", labelEn: "Strict attendance", polarity: "negative" },
  { id: "kind_approachable", labelZh: "人很好/耐心", labelEn: "Kind & approachable", polarity: "positive" },
  { id: "inspiring", labelZh: "有趣/有启发", labelEn: "Engaging & inspiring", polarity: "positive" },
];
const TAG_BY_ID = new Map(TAG_CATALOG.map((t) => [t.id, t]));
const MAX_TAGS = 3;

const PIDS_TICKET_RETRY_ERRORS = new Set([
  "PIDS_TICKET_EXPIRED",
  "INVALID_PIDS_TICKET",
  "UNKNOWN_PIDS_KEY",
  "INVALID_PIDS_SIGNATURE",
  "INVALID_PIDS_HOLDER_KEY",
  "INVALID_HOLDER_SIGNATURE",
]);

function tagLabel(id, locale) {
  const entry = TAG_BY_ID.get(id);
  if (!entry) return id;
  return typeof locale === "string" && locale.toLowerCase().startsWith("en") ? entry.labelEn : entry.labelZh;
}

function localizedTagOptions(locale) {
  return TAG_CATALOG.map((t) => ({
    id: t.id,
    label: tagLabel(t.id, locale),
    polarity: t.polarity,
  }));
}

function text(value, max, min = 1) {
  if (typeof value !== "string" || value.length < min || value.length > max || forbiddenControls.test(value))
    throw invalid();
  return value;
}

function teacherId(id) {
  if (typeof id !== "string" || !/^[1-9][0-9]{0,19}$/.test(id)) throw serviceError("input_invalid_request");
  return `xidian:${id}`;
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function nonNegInt(value) {
  if (!Number.isSafeInteger(value) || value < 0) throw invalid();
  return value;
}

function parseBucketMetrics(row) {
  const total = nonNegInt(row.reviewCount ?? 0);
  const ratedOverallCount = nonNegInt(row.ratedOverallCount ?? 0);
  const ratedDifficultyCount = nonNegInt(row.ratedDifficultyCount ?? 0);
  const wouldTakeAgainCount = nonNegInt(row.wouldTakeAgainCount ?? 0);
  const wouldTakeAgainTotal = nonNegInt(row.wouldTakeAgainTotal ?? 0);
  if (wouldTakeAgainCount > wouldTakeAgainTotal || wouldTakeAgainTotal > total) throw invalid();
  const avgOverall =
    row.avgOverall == null
      ? null
      : typeof row.avgOverall === "number" && row.avgOverall >= 1 && row.avgOverall <= 5
        ? row.avgOverall
        : (() => {
            throw invalid();
          })();
  const avgDifficulty =
    row.avgDifficulty == null
      ? null
      : typeof row.avgDifficulty === "number" && row.avgDifficulty >= 1 && row.avgDifficulty <= 5
        ? row.avgDifficulty
        : (() => {
            throw invalid();
          })();
  const topTags = [];
  if (Array.isArray(row.topTags)) {
    for (const entry of row.topTags) {
      if (!entry || typeof entry !== "object") throw invalid();
      const id = text(entry.tag, 64);
      const count = nonNegInt(entry.count);
      if (count > 0) topTags.push({ id, count });
    }
  }
  return {
    total,
    avgOverall,
    ratedOverallCount,
    avgDifficulty,
    ratedDifficultyCount,
    wouldTakeAgainCount,
    wouldTakeAgainTotal,
    topTags,
  };
}

function mergeMetrics(list, locale) {
  let total = 0;
  let overallSum = 0;
  let ratedOverallCount = 0;
  let diffSum = 0;
  let ratedDifficultyCount = 0;
  let wouldTakeAgainCount = 0;
  let wouldTakeAgainTotal = 0;
  const tagCounts = new Map();

  for (const m of list) {
    total += m.total;
    if (m.avgOverall != null && m.ratedOverallCount > 0) {
      overallSum += m.avgOverall * m.ratedOverallCount;
      ratedOverallCount += m.ratedOverallCount;
    }
    if (m.avgDifficulty != null && m.ratedDifficultyCount > 0) {
      diffSum += m.avgDifficulty * m.ratedDifficultyCount;
      ratedDifficultyCount += m.ratedDifficultyCount;
    }
    wouldTakeAgainCount += m.wouldTakeAgainCount;
    wouldTakeAgainTotal += m.wouldTakeAgainTotal;
    for (const t of m.topTags) {
      tagCounts.set(t.id, (tagCounts.get(t.id) ?? 0) + t.count);
    }
  }

  const topTags = [...tagCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 10)
    .map(([id, count]) => ({ id, label: tagLabel(id, locale), count }));

  return {
    total,
    ...(ratedOverallCount > 0 ? { average: round2(overallSum / ratedOverallCount), ratedOverallCount } : {}),
    ...(ratedDifficultyCount > 0
      ? { averageDifficulty: round2(diffSum / ratedDifficultyCount), ratedDifficultyCount }
      : {}),
    ...(wouldTakeAgainTotal > 0 ? { wouldTakeAgainCount, wouldTakeAgainTotal } : {}),
    ...(topTags.length > 0 ? { topTags } : {}),
  };
}

async function api(ctx, path, { method, body, token, requestId, allowNotFound = false } = {}) {
  const effectiveMethod = method ?? (body !== undefined ? "POST" : "GET");
  const response = await ctx.fetch(`${REVIEWS_ORIGIN}/api/v1${path}`, {
    method: effectiveMethod,
    redirect: "manual",
    headers: {
      Accept: "application/json",
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(requestId ? { "Idempotency-Key": requestId } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  let value = null;
  try {
    value = await response.json();
  } catch {
    value = null;
  }
  const errorCode = value?.error?.code;
  if (allowNotFound && response.status === 404) return null;
  if (!response.ok) {
    if (response.status === 401) {
      const err = serviceError("authentication_required");
      err.apiCode = errorCode;
      throw err;
    }
    if (response.status === 403 && errorCode === "ACCOUNT_BLOCKED") {
      throw ctx.errors.business("review_account_blocked", "当前账号已被评教社区限制提交");
    }
    if (response.status === 404 && errorCode === "TEACHER_NOT_FOUND") {
      throw ctx.errors.business("review_teacher_not_found", "评教服务暂未收录该教师档案");
    }
    if (response.status === 429) {
      if (errorCode === "SUBMISSION_QUOTA_EXCEEDED") {
        throw ctx.errors.business("review_quota_exceeded", "待审核或今日提交已达上限，请稍后再试");
      }
      const retryAfter = Number(response.headers?.get?.("retry-after"));
      throw errors.unavailable({
        ...(Number.isFinite(retryAfter) && retryAfter >= 1 ? { retryAfter: Math.ceil(retryAfter) } : {}),
      });
    }
    if (response.status === 503) throw errors.unavailable();
    const err = invalid();
    err.apiCode = errorCode;
    throw err;
  }
  if (!value || value.error || !value.data || typeof value.data !== "object") throw invalid();
  return value.data;
}

export async function facultyReviews(ctx, params = {}) {
  requireParams(params, ["teacherId", "teacherName", "cursor"]);
  const id = teacherId(params.teacherId);
  const name = text(params.teacherName, 200);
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

  const teacher = await api(ctx, `/teachers/${encodeURIComponent(id)}`, { allowNotFound: true });
  const confirmedMetrics = teacher ? parseBucketMetrics(teacher) : parseBucketMetrics({});
  const buckets = [{ id: null, count: confirmedMetrics.total }];
  const metricsList = [confirmedMetrics];
  const subjects = new Set();

  if (teacher) {
    if (teacher.id !== id) throw invalid();
    const teacherGroups = await api(ctx, `/teachers/${encodeURIComponent(id)}/groups`);
    if (!Array.isArray(teacherGroups.items) || teacherGroups.items.length > 200) throw invalid();
    for (const row of teacherGroups.items) {
      if (typeof row?.courseName === "string" && row.courseName.trim()) {
        subjects.add(row.courseName.trim().slice(0, 120));
      }
    }
  }

  const queryName = teacher?.name ? text(teacher.name, 200) : name;
  const shouldCheckHistorical = !teacher || nonNegInt(teacher.unresolvedHistoricalGroupCount ?? 0) > 0;
  if (shouldCheckHistorical) {
    const historical = await api(ctx, `/historical/groups?name=${encodeURIComponent(queryName)}`);
    if (!Array.isArray(historical.items) || historical.items.length > 200) throw invalid();
    const seenGroups = new Set();
    for (const row of historical.items) {
      if (row.teacherName !== queryName) throw invalid();
      const groupId = text(row.id, 200);
      if (seenGroups.has(groupId)) throw invalid();
      seenGroups.add(groupId);
      if (typeof row.courseName === "string" && row.courseName.trim()) {
        subjects.add(row.courseName.trim().slice(0, 120));
      }
      if (row.teacherId != null) continue;
      const m = parseBucketMetrics(row);
      metricsList.push(m);
      buckets.push({ id: groupId, count: m.total });
    }
  }

  let index = position == null ? 0 : buckets.findIndex((row) => row.id === position[2]);
  if (index < 0) throw serviceError("input_invalid_request");
  const cursor = position?.[3];
  while (index < buckets.length - 1 && buckets[index].count === 0 && !cursor) index++;

  const activeBucket = buckets[index];
  let page = { items: [], nextCursor: null };
  if (activeBucket.count > 0 || cursor) {
    const path =
      activeBucket.id === null
        ? `/teachers/${encodeURIComponent(id)}/reviews`
        : `/groups/${encodeURIComponent(activeBucket.id)}/reviews`;
    page = await api(ctx, `${path}?limit=20${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
    if (!Array.isArray(page.items) || page.items.length > 20) throw invalid();
  }

  const seenIds = new Set();
  const items = page.items.map((row) => {
    if (
      activeBucket.id === null
        ? row.teacherId !== id
        : row.groupId !== activeBucket.id || row.teacherName !== queryName || row.teacherId != null
    )
      throw invalid();
    if (
      !Number.isInteger(row.overallScore) ||
      row.overallScore < 1 ||
      row.overallScore > 5 ||
      !Number.isSafeInteger(row.createdAt) ||
      row.createdAt < 0 ||
      row.createdAt > 253402300799
    )
      throw invalid();
    const reviewId = text(row.id, 200);
    if (seenIds.has(reviewId)) throw invalid();
    seenIds.add(reviewId);
    const difficultyScore =
      row.difficultyScore == null
        ? undefined
        : Number.isInteger(row.difficultyScore) && row.difficultyScore >= 1 && row.difficultyScore <= 5
          ? row.difficultyScore
          : (() => {
              throw invalid();
            })();
    const wouldTakeAgain =
      row.wouldTakeAgain == null
        ? undefined
        : typeof row.wouldTakeAgain === "boolean"
          ? row.wouldTakeAgain
          : (() => {
              throw invalid();
            })();
    const tags =
      Array.isArray(row.tags) && row.tags.length > 0
        ? [...new Set(row.tags.map((t) => text(t, 64)))].slice(0, 10)
        : undefined;
    return {
      id: reviewId,
      subject: text(row.courseName, 200),
      content: text(row.content, 10000),
      rating: { score: row.overallScore },
      ...(difficultyScore !== undefined ? { difficultyScore } : {}),
      ...(wouldTakeAgain !== undefined ? { wouldTakeAgain } : {}),
      ...(tags ? { tags } : {}),
      createdAt: new Date(row.createdAt * 1000).toISOString(),
    };
  });

  let next;
  if (page.nextCursor != null) {
    const remote = text(page.nextCursor, 512);
    if (remote === cursor || !items.length) throw invalid();
    next = [id, name, activeBucket.id, remote];
  } else {
    index++;
    while (index < buckets.length && buckets[index].count === 0) index++;
    if (index < buckets.length) next = [id, name, buckets[index].id, null];
  }

  const subjectList = [...subjects].slice(0, 100);
  return {
    teacherId: params.teacherId,
    teacherName: teacher?.name ? text(teacher.name, 200) : name,
    ratingScale: { kind: "stars5", starStep: "whole" },
    dimensions: {
      difficulty: { min: 1, max: 5, step: 1, optional: true },
      wouldTakeAgain: { optional: true },
      tags: { maxSelect: MAX_TAGS, options: localizedTagOptions(ctx.locale) },
      ...(subjectList.length > 0 ? { subjects: subjectList } : {}),
    },
    items,
    statistics: mergeMetrics(metricsList, ctx.locale),
    sourceLabel: "西电评教社区",
    sourceUrl: REVIEWS_ORIGIN,
    ...(next ? { nextCursor: text(JSON.stringify(next), 2048) } : {}),
  };
}

async function loginReviewsWithPids(ctx, accountId) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const pids = await ensurePidsTicket(ctx, accountId);
    const challenge = await api(ctx, "/auth/pids/challenge", { method: "POST" });
    if (
      challenge.algorithm !== "ECDSA_P256_SHA256_P1363" ||
      !Number.isSafeInteger(challenge.expiresAt) ||
      challenge.expiresAt * 1000 <= ctx.now() ||
      challenge.expiresAt * 1000 > ctx.now() + 310000
    )
      throw invalid();
    const challengeId = text(challenge.challengeId, 64);
    const message = text(challenge.message, 2048);
    try {
      const signature = await signPidsChallenge(ctx, {
        origin: REVIEWS_ORIGIN,
        challengeId,
        message,
        binding: pids.binding,
      });
      const auth = await api(ctx, "/auth/pids/session", {
        method: "POST",
        body: { ticket: pids.ticket, challengeId, signature },
      });
      if (
        !/^[A-Za-z0-9_-]{43}$/.test(auth.token ?? "") ||
        !Number.isSafeInteger(auth.expiresAt) ||
        auth.expiresAt * 1000 <= ctx.now() ||
        auth.authProvider !== "pids"
      )
        throw invalid();
      return { token: auth.token, expiresAt: auth.expiresAt * 1000 };
    } catch (error) {
      if (
        attempt === 0 &&
        (PIDS_TICKET_RETRY_ERRORS.has(error?.apiCode) || error?.code === "signing_binding_mismatch")
      ) {
        await clearPidsTicket(ctx);
        continue;
      }
      throw error;
    }
  }
  throw serviceError("authentication_required");
}

export async function facultyReviewSubmit(ctx, params = {}) {
  requireParams(params, [
    "teacherId",
    "teacherName",
    "subject",
    "content",
    "rating",
    "difficultyScore",
    "wouldTakeAgain",
    "tags",
    "requestId",
  ]);
  const id = teacherId(params.teacherId);
  const teacherName = text(params.teacherName, 200).trim().normalize("NFC");
  const courseName = text(params.subject, 120).trim().normalize("NFC");
  const content = text(params.content, 2000, 5).trim().normalize("NFC");
  const rating = params.rating;
  if (
    !teacherName ||
    !courseName ||
    content.length < 5 ||
    !rating ||
    typeof rating !== "object" ||
    rating.kind !== "stars5" ||
    !Number.isInteger(rating.score) ||
    rating.score < 1 ||
    rating.score > 5 ||
    !/^[A-Za-z0-9_-]{16,128}$/.test(params.requestId ?? "")
  )
    throw serviceError("input_invalid_request");

  let difficultyScore;
  if (params.difficultyScore !== undefined) {
    if (!Number.isInteger(params.difficultyScore) || params.difficultyScore < 1 || params.difficultyScore > 5)
      throw serviceError("input_invalid_request");
    difficultyScore = params.difficultyScore;
  }

  let wouldTakeAgain;
  if (params.wouldTakeAgain !== undefined) {
    if (typeof params.wouldTakeAgain !== "boolean") throw serviceError("input_invalid_request");
    wouldTakeAgain = params.wouldTakeAgain;
  }

  let tags;
  if (params.tags !== undefined) {
    if (!Array.isArray(params.tags) || params.tags.length < 1 || params.tags.length > MAX_TAGS)
      throw serviceError("input_invalid_request");
    const unique = new Set();
    for (const t of params.tags) {
      if (typeof t !== "string" || !TAG_BY_ID.has(t) || unique.has(t))
        throw serviceError("input_invalid_request");
      unique.add(t);
    }
    tags = [...unique];
  }

  const ids = await verifyIdsSubject(ctx);
  if (ids.status !== "authenticated") throw serviceError("authentication_required");

  const binding = JSON.stringify([REVIEWS_ORIGIN, ids.accountId]);
  const saved = await ctx.credentials.get("session", address);
  let state = saved ? JSON.parse(saved.value) : null;
  if (!state || state.binding !== binding) state = { version: 2, binding };

  const payload = {
    teacherId: id,
    courseName,
    content,
    overallScore: rating.score,
    ...(difficultyScore !== undefined ? { difficultyScore } : {}),
    ...(wouldTakeAgain !== undefined ? { wouldTakeAgain } : {}),
    ...(tags ? { tags } : {}),
  };

  if (state.last && JSON.stringify(state.last.payload) === JSON.stringify(payload))
    return {
      teacherId: params.teacherId,
      requestId: state.last.requestId,
      status: state.last.result.status,
      reviewId: state.last.result.id,
    };

  const pending = state.pending ?? [];
  if (!Array.isArray(pending) || pending.length > 8) throw invalid();
  if (
    pending.some(
      (row) => row.requestId === params.requestId && JSON.stringify(row.payload) !== JSON.stringify(payload),
    )
  )
    throw serviceError("input_invalid_request");
  const previous = pending.find((row) => JSON.stringify(row.payload) === JSON.stringify(payload));
  if (!previous && pending.length >= 8)
    throw ctx.errors.business("review_unresolved_limit", "存在过多结果未确认的评价提交，请刷新核对后再试");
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
    const auth = await loginReviewsWithPids(ctx, ids.accountId);
    state.token = auth.token;
    state.expiresAt = auth.expiresAt;
    await persist();
  }

  state.pending = previous ? pending : [...pending, { requestId, payload }];
  await persist(); // durable BEFORE the one submission; no automatic retry

  let result;
  try {
    result = await api(ctx, "/reviews", { method: "POST", body: payload, token: state.token, requestId });
  } catch (error) {
    if (error?.code === "authentication_required") {
      delete state.token;
      state.pending = state.pending.filter((row) => row.requestId !== requestId);
      await persist();
      throw error;
    }
    if (error?.code === "script_business_error") {
      state.pending = state.pending.filter((row) => row.requestId !== requestId);
      await persist();
      throw error;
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
