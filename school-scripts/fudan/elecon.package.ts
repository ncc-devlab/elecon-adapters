import { defineAdapter } from "@elecon/sdk";
import { capabilities } from "./src/index.js";

export default defineAdapter({
  id: "community-fudan-notices",
  version: "1.0.0",
  schoolId: "fudan",
  name: "复旦大学本科生院公开通知（社区）",
  origins: ["https://jwc.fudan.edu.cn"],
  capabilities: {
    "notice.list": capabilities["notice.list"],
  },
  cards: [
    {
      type: "notice",
      defaultVariant: "regular",
    },
  ],
});
