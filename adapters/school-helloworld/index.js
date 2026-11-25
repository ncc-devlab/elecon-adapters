import { notices } from "./src/notices.js";

export const capabilities = {
  async "notice.list"() {
    // Return a fresh value: one caller must not mutate later results.
    return { items: notices.map((notice) => ({ ...notice })) };
  },
};
