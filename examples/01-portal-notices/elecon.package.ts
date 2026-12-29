import { defineAdapter } from "@elecon/sdk";
import { capabilities } from "./src/index.js";

export default defineAdapter({
  id: "example-sandbox-portal",
  version: "1.0.0",
  schoolId: "sandbox_portal",
  name: "示例门户大学（Sandbox 1）",
  school: {
    id: "sandbox_portal",
    name: "示例门户大学（Sandbox 1）",
    type: { id: "general", name: "公开门户示例" },
  },
  origins: ["https://example1.sandbox.elecon.app"],
  capabilities: {
    "notice.list": capabilities["notice.list"],
    "notice.detail": capabilities["notice.detail"],
    "directory.phones": capabilities["directory.phones"],
  },
  cards: [
    {
      type: "notice",
      defaultVariant: "regular",
    },
  ],
});
