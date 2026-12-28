import { defineAdapter } from "@elecon/sdk";
import { browserCookies, CAMPUS_ORIGIN, campusAccount, noticeList } from "./src/index.js";

export default defineAdapter({
  id: "school-browser-example",
  version: "1.0.0",
  schoolId: "example",
  name: "Example School Browser",
  origins: [CAMPUS_ORIGIN],
  permissions: { browser: true },
  accounts: [campusAccount],
  capabilities: {
    "notice.list": {
      credentials: [browserCookies],
      run: noticeList,
    },
  },
});
