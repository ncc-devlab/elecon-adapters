import { defineAdapter } from "@elecon/sdk";
import { capabilities } from "./src/index.js";

export default defineAdapter({
  id: "school-fudan",
  version: "1.0.0",
  schoolId: "fudan",
  name: "复旦大学",
  school: {
    id: "fudan",
    name: "复旦大学",
    type: { id: "undergraduate", name: "本科生" },
  },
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
