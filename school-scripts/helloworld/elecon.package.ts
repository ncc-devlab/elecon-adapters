import { defineAdapter } from "@elecon/sdk";
import { capabilities } from "./src/index.js";

export default defineAdapter({
  id: "example-hello",
  version: "1.0.0",
  schoolId: "example",
  name: "Elecon 离线示例",
  school: {
    id: "example",
    name: "Elecon 离线示例",
    type: { id: "general", name: "示例" },
  },
  origins: [],
  capabilities: {
    "generic.section": capabilities["generic.section"],
  },
  home: [
    {
      capability: "generic.section",
      params: { section: "welcome" },
      ttlSeconds: 900,
      preload: true,
    },
  ],
});
