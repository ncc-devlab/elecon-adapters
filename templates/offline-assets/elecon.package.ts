import { defineAdapter } from "@elecon/sdk";
import { noticeList } from "./src/index.js";

export default defineAdapter({
  id: "school-example",
  version: "1.0.0",
  schoolId: "example",
  name: "Example School",
  capabilities: {
    "notice.list": noticeList,
  },
});
