import { undergraduateGradePortal } from "./grades.js";
import { academicPortal } from "./academic.js";
import { createFudanAdapter } from "./index.js";

export default createFudanAdapter({
  id: "school-fudan",
  schoolId: "fudan",
  version: "1.2.0",
  portals: [academicPortal, undergraduateGradePortal],
  type: { id: "undergraduate", name: "本科生" },
  source: "本科生院",
  origin: "https://jwc.fudan.edu.cn",
  column: "9397",
});
