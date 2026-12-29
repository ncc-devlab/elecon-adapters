import { defineAdapter } from "@elecon/sdk";
import { academicCapabilities, classroomControls, schedulePrefetch } from "./src/academic.js";
import { casSession, jwxtSession, schoolAccount } from "./src/auth.js";

export default defineAdapter({
  id: "example-sandbox-academic",
  version: "1.0.0",
  schoolId: "sandbox_academic",
  name: "示例理工大学（Sandbox 2）",
  school: {
    id: "sandbox_academic",
    name: "示例理工大学（Sandbox 2）",
    type: { id: "undergraduate", name: "CAS+教务综合示例" },
  },
  origins: ["https://example2.sandbox.elecon.app"],
  permissions: {
    browser: true,
  },
  accounts: [schoolAccount],
  capabilities: {
    "term.list": {
      session: jwxtSession,
      run: academicCapabilities["term.list"],
    },
    "calendar.academic": {
      session: jwxtSession,
      run: academicCapabilities["calendar.academic"],
    },
    "schedule.week": {
      session: jwxtSession,
      prefetch: schedulePrefetch,
      run: academicCapabilities["schedule.week"],
    },
    "grades.list": {
      session: jwxtSession,
      run: academicCapabilities["grades.list"],
    },
    "exam.list": {
      session: jwxtSession,
      run: academicCapabilities["exam.list"],
    },
    "profile.me": {
      session: jwxtSession,
      run: academicCapabilities["profile.me"],
    },
    "classroom.buildings": {
      session: jwxtSession,
      run: academicCapabilities["classroom.buildings"],
    },
    "classroom.available": {
      session: jwxtSession,
      controls: classroomControls,
      run: academicCapabilities["classroom.available"],
    },
  },
  cards: [
    { type: "schedule", defaultVariant: "regular" },
    { type: "grades", defaultVariant: "regular" },
    { type: "exam", defaultVariant: "regular" },
    { type: "classroom", defaultVariant: "regular" },
  ],
});
