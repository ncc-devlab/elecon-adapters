import { defineAdapter } from "@elecon/sdk";
import { createAcademicPortal } from "../../_shared/academic.js";
import { capabilities, ORIGIN } from "./index.js";
import { UNDERGRADUATE_ENTRY, UNDERGRADUATE_URLS, undergraduateReads, verifyUndergraduate } from "./jwxt.js";

const portal = createAcademicPortal({
  id: "academic",
  namespace: "xjtu.auth",
  name: "本科教务",
  entry: UNDERGRADUATE_ENTRY,
  cookieUrls: UNDERGRADUATE_URLS,
  loginOrigins: ["https://org.xjtu.edu.cn", "https://login.xjtu.edu.cn"],
  verify: verifyUndergraduate,
  read: undergraduateReads,
});

export default defineAdapter({
  id: "school-xjtu",
  version: "1.1.0",
  schoolId: "xjtu",
  name: "西安交通大学（本科生）",
  school: {
    id: "xjtu",
    name: "西安交通大学",
    type: { id: "undergraduate", name: "本科生" },
  },
  origins: [ORIGIN, ...portal.origins],
  permissions: { browser: true },
  accounts: [portal.account],
  capabilities: { ...capabilities, ...portal.capabilities },
  cards: [
    { type: "notice", defaultVariant: "regular" },
    { type: "schedule", defaultVariant: "regular" },
    { type: "grades", defaultVariant: "regular" },
    { type: "exam", defaultVariant: "regular" },
  ],
});
