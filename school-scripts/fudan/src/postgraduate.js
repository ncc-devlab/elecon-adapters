import { graduateGradePortal } from "./grades.js";
import { createFudanAdapter } from "./index.js";

export default createFudanAdapter({
  id: "school-fudan-postgraduate",
  schoolId: "fudan_postgraduate",
  version: "1.1.0",
  portals: [graduateGradePortal],
  type: { id: "postgraduate", name: "研究生" },
  source: "研究生院",
  origin: "https://gs.fudan.edu.cn",
  column: "tzgg",
});
