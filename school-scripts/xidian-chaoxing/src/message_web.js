/*! Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0 */
import { requireParams, serviceError } from "../../xidian/src/service_session.js";
import { browserCookiesForUrl } from "../../xidian/src/session.js";
import { chaoxingClient, MOBILE } from "./account.js";

import { readLocationChoice, showLocationPreview, validPlace } from "./location_preview.js";

const page = MOBILE + "/newsign/preSign";
const id = /^[1-9][0-9]{0,39}$/;

// Only carry identifiers into the archive. Build the actual destination in
// trusted code when clicked, including for older locally stored messages.
export function activityWebRef(attachment) {
  const course = attachment?.att_chat_course;
  if (
    attachment?.attachmentType !== 15 ||
    ![2, 74].includes(course?.atype) ||
    typeof course.url !== "string" ||
    course.url.length > 4096
  )
    return null;
  try {
    const url = new URL(course.url);
    if (
      url.origin !== MOBILE ||
      url.pathname !== "/newsign/preSign" ||
      url.username ||
      url.password ||
      url.hash
    )
      return null;
    const ids = ["courseId", "classId", "activePrimaryId"].map((name) => {
      const values = url.searchParams.getAll(name);
      return values.length === 1 && id.test(values[0]) ? values[0] : null;
    });
    if (ids.some((value) => value === null) || ids[2] !== String(course.aid)) return null;
    return ids.join(":");
  } catch {
    return null;
  }
}

export async function messagesOpen(ctx, params = {}) {
  requireParams(params, ["accountId", "conversationId", "conversationKind", "messageId", "webRef"]);
  const ids = typeof params.webRef === "string" ? params.webRef.split(":") : [];
  if (
    !["group", "direct"].includes(params.conversationKind) ||
    ![params.accountId, params.conversationId, params.messageId].every(
      (v) => typeof v === "string" && id.test(v),
    ) ||
    ids.length !== 3 ||
    !ids.every((v) => id.test(v))
  )
    throw serviceError("input_invalid_request");
  if (!ctx.browser?.interact) throw serviceError("input_unavailable");
  const { client, account } = await chaoxingClient(ctx);
  if (account.id !== params.accountId) throw serviceError("authentication_required");
  const [courseId, classId, activePrimaryId] = ids;
  const url =
    page +
    `?courseId=${courseId}&classId=${classId}&activePrimaryId=${activePrimaryId}&general=1&sys=1&ls=1&appType=15`;
  // Narrow parent-domain cookies to the exact page host in this transient view.
  const cookies = browserCookiesForUrl(client, url, ctx.now()).map(({ domain, ...cookie }) => cookie);
  await ctx.browser.setCookies(url, cookies);
  const places = ctx.storage.open("location-preview");
  const saved = await places.get(account.id);
  const { status, value } = await ctx.browser.interact({
    url,
    origins: [MOBILE],
    args: [activePrimaryId, validPlace(saved) ? saved : null],
    inject: showLocationPreview,
    until: readLocationChoice,
  });
  if (status === "completed") {
    if (value === "delete") await places.delete(account.id);
    else if (validPlace(value)) {
      await places.set(account.id, {
        label: value.label.trim(),
        latitude: value.latitude,
        longitude: value.longitude,
      });
    } else throw serviceError("input_invalid_request");
  }
  return { status };
}
