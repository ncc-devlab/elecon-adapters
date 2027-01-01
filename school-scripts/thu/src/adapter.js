import { defineAdapter } from "@elecon/sdk";
import { createAcademicPortal } from "../../_shared/academic.js";
import { capabilities as notices } from "./index.js";
import { PORTAL, cookieUrls, academicReaders, verifyAcademic, preferences, secondaryTerm } from "./portal.js";

export function createThuAdapter(graduate) {
  const portal = createAcademicPortal({
    id: "academic",
    namespace: "thu.auth",
    name: "教务",
    entry: PORTAL + "/login?oauth_login=true",
    loginOrigins: ["https://oauth.tsinghua.edu.cn", "https://id.tsinghua.edu.cn"],
    cookieUrls: cookieUrls(graduate),
    instructions: "请在校方网页完成认证，打开网络学堂及教务系统。夏季课表还需进入选课系统。最后点击“已完成登录”。",
    verify: verifyAcademic,
    read: academicReaders(graduate),
  });
  const type = graduate ? { id: "postgraduate", name: "研究生" } : { id: "undergraduate", name: "本科生" };
  return defineAdapter({
    id: graduate ? "school-thu-postgraduate" : "school-thu",
    version: graduate ? "1.0.0" : "1.2.0",
    schoolId: graduate ? "thu_postgraduate" : "thu",
    name: `清华大学（${type.name}）`,
    school: { id: "thu", name: "清华大学", type },
    origins: [...new Set(["https://app.cs.tsinghua.edu.cn", ...portal.origins])],
    permissions: { browser: true },
    ...(!graduate ? { defaultLocale: "zh", datasets: [preferences], settings: [secondaryTerm] } : {}),
    accounts: [portal.account],
    capabilities: {
      ...notices, ...portal.capabilities,
      ...(!graduate ? {
        "schedule.week": { ...portal.capabilities["schedule.week"], datasets: [preferences] },
      } : {}),
    },
    cards: [
      { type: "schedule", defaultVariant: "regular" },
      { type: "grades", defaultVariant: "regular" },
      { type: "notice", defaultVariant: "regular" },
    ],
  });
}
