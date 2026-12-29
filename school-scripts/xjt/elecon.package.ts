import { defineAdapter } from "@elecon/sdk";
import { capabilities } from "./src/index.js";

export default defineAdapter({
  id: "school-xjtu",
  version: "1.0.0",
  schoolId: "xjtu",
  name: "西安交通大学",
  school: {
    id: "xjtu",
    name: "西安交通大学",
    type: { id: "undergraduate", name: "本科生" },
  },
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
