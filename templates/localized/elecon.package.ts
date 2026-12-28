import { defineAdapter } from "@elecon/sdk";
import { genericSection } from "./src/index.js";

export default defineAdapter({
  id: "school-localized-example",
  version: "1.0.0",
  schoolId: "example",
  name: "Example multilingual script",
  defaultLocale: "tr",
  capabilities: {
    "generic.section": genericSection,
  },
});
