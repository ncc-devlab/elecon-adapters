/*! Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0 */

import { defineAccount, defineAdapter, defineSession } from "@elecon/sdk";
import { IDS_CREDENTIALS, idsHttpDeviceDataset } from "./errors.js";

const BANNER = `/*! Copyright 2023-2025 BenderBlog Rodriguez and contributors.
 * Copyright 2025 Traintime PDA authors. Copyright 2026 elecon contributors.
 * SPDX-License-Identifier: MPL-2.0
 * Protocol adaptation sources: school-scripts/xidian/src/; license and source
 * provenance: school-scripts/xidian/LICENSE and README.md in the elecon-adapters repository.
 */`;

const SHARED_ORIGINS = [
  "https://ids.xidian.edu.cn",
  "https://ehall.xidian.edu.cn",
  "http://ehall.xidian.edu.cn",
  "https://v8scan.xidian.edu.cn",
  "https://xxcapp.xidian.edu.cn",
  "https://faculty.xidian.edu.cn",
  "https://jwc.xidian.edu.cn",
  "https://tyrzfw.chaoxing.com",
  "https://mfindxidian.libsp.cn",
];

const ASSETS = {
  "licenses/LICENSE.txt": "LICENSE",
  "data/phone_directory.json": "assets/phone_directory.json",
};

export function createXidianAdapter(role, extra = {}) {
  const isUg = role === "undergraduate";

  const idsSession = defineSession({
    id: "ids",
    methodId: "official-web",
    credentials: IDS_CREDENTIALS,
    verify: async (ctx) => (await import("./account_derivation.js")).verifyIds(ctx),
    acquire: async (ctx) =>
      (await import("./account_derivation.js")).createAccountDerivationHandlers(role).acquireIds(ctx),
  });

  const librarySession = defineSession({
    id: "library",
    methodId: "ids-exchange",
    credentials: ["xidian.auth/ids", "xidian.auth/library"],
    requires: [idsSession],
    verify: async (ctx) => (await import("./library_session.js")).verifyLibrary(ctx),
    acquire: async (ctx) => (await import("./library_session.js")).exchangeLibrary(ctx),
  });

  const schoolAccount = defineAccount({
    id: "school",
    authentication: {
      namespace: "xidian.primary",
      interactiveWeb: true,
    },
    sessions: [idsSession, librarySession],
  });

  const academicCap = (name) => async (ctx, params) => {
    const mod = await import("./academic.js");
    return mod.withSchoolAuth(role, mod[name])(ctx, params);
  };

  const cardCap = (name) => async (ctx, params) => {
    const mod = await import("./campus.js");
    return mod.withSchoolAuth(role, mod[name])(ctx, params);
  };

  const extraCaps =
    typeof extra.capabilities === "function"
      ? extra.capabilities({ idsSession, librarySession, schoolAccount })
      : (extra.capabilities ?? {});

  return defineAdapter({
    id: `school-xidian-${role}`,
    version: "1.0.1",
    schoolId: `xidian_${role}`,
    name: isUg ? "西安电子科技大学（本科生）" : "西安电子科技大学（研究生）",
    school: {
      id: "xidian",
      name: "西安电子科技大学",
      type: { id: role, name: isUg ? "本科生" : "研究生" },
    },
    origins: [...SHARED_ORIGINS, ...(extra.origins ?? [])],
    permissions: {
      browser: true,
      ...(extra.permissions ?? {}),
    },
    datasets: [idsHttpDeviceDataset, ...(extra.datasets ?? [])],
    accounts: [schoolAccount],
    assets: ASSETS,
    banner: BANNER,
    capabilities: {
      ...extraCaps,
      "schedule.week": { session: idsSession, run: academicCap("scheduleWeek") },
      "grades.list": { session: idsSession, run: academicCap("gradesList") },
      "exam.list": { session: idsSession, run: academicCap("examList") },
      "classroom.buildings": { credentials: IDS_CREDENTIALS, run: academicCap("classroomBuildings") },
      "classroom.available": { session: idsSession, run: academicCap("classroomAvailable") },
      "term.list": {
        session: idsSession,
        cache: { params: { includePast: true } },
        run: academicCap("termList"),
      },
      "calendar.academic": { session: idsSession, run: academicCap("calendarAcademic") },
      "generic.section": {
        account: schoolAccount,
        datasets: [idsHttpDeviceDataset],
        exclusive: true,
        run: async (ctx, params) => (await import("./login.js")).createLogin(role)(ctx, params),
      },
      "profile.me": {
        credentials: IDS_CREDENTIALS,
        run: async (ctx, params) => (await import("./profile.js")).createProfile(role)(ctx, params),
      },
      "account.session": {
        datasets: [idsHttpDeviceDataset],
        run: async (ctx, params) => (await import("./accounts.js")).createAccountSession(role)(ctx, params),
      },
      "library.loans": {
        session: librarySession,
        run: async (ctx, params) => (await import("./campus.js")).libraryLoans(ctx, params),
      },
      "library.search": {
        run: async (ctx, params) => (await import("./campus.js")).librarySearch(ctx, params),
      },
      "card.balance": { session: idsSession, run: cardCap("cardBalance") },
      "card.transactions": { session: idsSession, run: cardCap("cardTransactions") },
      "card.qr": { session: idsSession, run: cardCap("cardQr") },
      "faculty.search": {
        run: async (ctx, params) => (await import("./faculty.js")).facultySearch(ctx, params),
      },
      "notice.list": {
        run: async (ctx, params) => (await import("./notices.js")).noticeList(ctx, params),
      },
      "notice.detail": {
        run: async (ctx, params) => (await import("./notices.js")).noticeDetail(ctx, params),
      },
      "directory.phones": {
        run: async (ctx, params) => (await import("./phone_directory.js")).phoneDirectory(ctx, params),
      },
      "query.controls": {
        credentials: IDS_CREDENTIALS,
        run: async (ctx, params) =>
          (await import("./query_controls.js")).createQueryControls(role)(ctx, params),
      },
      "classroom.prefetch": {
        run: async (ctx, params) => (await import("./query_prefetch.js")).queryPrefetch(ctx, params),
      },
    },
  });
}
