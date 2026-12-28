import { defineAdapter } from "@elecon/sdk";
import { capabilities } from "./src/index.js";

export default defineAdapter({
  id: "community-xjt-notices",
  version: "1.0.0",
  schoolId: "xjtu",
  name: "西安交通大学教务处公开通知（社区）",
  origins: ["https://dean.xjtu.edu.cn"],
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
