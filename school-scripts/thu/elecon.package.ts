import { defineAdapter } from "@elecon/sdk";
import { capabilities } from "./src/index.js";

export default defineAdapter({
  id: "school-thu",
  version: "1.0.0",
  schoolId: "thu",
  name: "清华大学",
  school: {
    id: "thu",
    name: "清华大学",
    type: { id: "general", name: "通用" },
  },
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
