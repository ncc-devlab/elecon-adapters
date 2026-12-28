import { defineAdapter } from "@elecon/sdk";
import { noticeList, SCHOOL_ORIGIN } from "./src/index.js";

export default defineAdapter({
  id: "standard-js-example",
  version: "1.0.0",
  schoolId: "example",
  name: "Standard JavaScript example",
  origins: [SCHOOL_ORIGIN],
  cards: [{ type: "notice", defaultVariant: "regular" }],
  capabilities: {
    "notice.list": noticeList,
  },
});
