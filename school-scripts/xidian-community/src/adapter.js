/*! Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0 */
import { defineAccount, defineAdapter, defineSession } from "@elecon/sdk";

const BANNER = `/*! Copyright 2026 elecon contributors.
 * SPDX-License-Identifier: MPL-2.0
 * Protocol adaptation sources: school-scripts/xidian-community/src/; license and
 * provenance: school-scripts/xidian-community/LICENSE and README.md in the elecon repository.
 */`;

const XIDIAN_PUBLIC_KEY = {
  algorithm: "ed25519",
  value: "XtZ+pvRG6UCSGPGwpHvHjtg4RKIJcMQ1z5zEsDkHmts=",
};

const PIDS_CREDENTIALS = ["xidian.auth/ids", "xidian.auth/ehall", "xidian.pids/holder", "xidian.pids/ticket"];

export function createCommunityAdapter(role) {
  const isUg = role === "undergraduate";
  const pidsSession = defineSession({
    id: "ticket",
    methodId: "tlsn-proof",
    acquisition: "userInput",
    credentials: PIDS_CREDENTIALS,
    requires: [
      {
        packageId: `school-xidian-${role}`,
        accountId: "school",
        sessionId: "ids",
      },
    ],
    verify: async (ctx) => (await import("./pids_account.js")).verifyPidsSession(ctx),
    acquire: async (ctx) => (await import("./pids_account.js")).acquirePidsSession(ctx),
  });

  const pidsAccount = defineAccount({
    id: "pids",
    sessions: [pidsSession],
  });

  return defineAdapter({
    id: `enhancement-xidian-${role}-community`,
    version: "1.0.0",
    schoolId: `xidian_${role}`,
    name: isUg ? "西电社区包（本科生）" : "西电社区包（研究生）",
    dependencies: [
      {
        packageId: `school-xidian-${role}`,
        publicKey: XIDIAN_PUBLIC_KEY,
        minVersion: "1.0.0",
        maxVersionExclusive: "2.0.0",
      },
    ],
    origins: [
      "https://ids.xidian.edu.cn",
      "https://ehall.xidian.edu.cn",
      "https://pids.xidian.one",
      "wss://pids.xidian.one",
      "https://rateprofessors.xidian.one",
    ],
    permissions: { tlsNotary: true },
    accounts: [pidsAccount],
    capabilities: {
      "account.session": {
        credentials: PIDS_CREDENTIALS,
        run: async (ctx, params) => (await import("./pids_account.js")).accountSession(ctx, params),
      },
      "faculty.reviews": async (ctx, params) =>
        (await import("./faculty_reviews.js")).facultyReviews(ctx, params),
      "faculty.review.submit": {
        session: pidsSession,
        credentials: [...PIDS_CREDENTIALS, "xidian.reviews/session"],
        run: async (ctx, params) => (await import("./faculty_reviews.js")).facultyReviewSubmit(ctx, params),
      },
    },
    assets: { "licenses/LICENSE.txt": "LICENSE" },
    banner: BANNER,
  });
}
