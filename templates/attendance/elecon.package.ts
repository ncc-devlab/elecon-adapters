import { defineAdapter } from "@elecon/sdk";
import { ATTENDANCE_ORIGIN, checkinPageAction } from "./src/index.js";

export default defineAdapter({
  id: "school-attendance-example",
  version: "1.0.0",
  schoolId: "example",
  name: "通用签到模板（未配置）",
  origins: [ATTENDANCE_ORIGIN],
  permissions: {
    scanner: true,
    deviceInputs: ["camera", "image", "location"],
  },
  pages: [{ id: "checkin", title: "签到", template: "package", asset: "assets/page.html" }],
  assets: { "assets/page.html": "assets/page.html" },
  capabilities: {
    "page.action": checkinPageAction,
  },
});
