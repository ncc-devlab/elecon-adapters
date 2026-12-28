import { defineAdapter } from "@elecon/sdk";
import { capabilities } from "./src/index.js";

export default defineAdapter({
  id: "community-thu-notices",
  version: "1.0.0",
  schoolId: "thu",
  name: "清华大学 THU Info 公开公告（社区）",
  origins: ["https://app.cs.tsinghua.edu.cn"],
  capabilities: {
    "notice.list": capabilities["notice.list"],
    "notice.detail": capabilities["notice.detail"],
  },
  cards: [
    {
      type: "notice",
      defaultVariant: "regular",
    },
  ],
});
