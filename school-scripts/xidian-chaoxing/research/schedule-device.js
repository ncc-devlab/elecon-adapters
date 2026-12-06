/*! Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0 */
// Temporary, manually invoked research package. Never a production provider.
import { measureScheduleRun } from "./schedule-metrics.js";
import { compareScheduleSemantics } from "./schedule-semantics.js";

export const capabilities = {
  "generic.section": async (ctx, params = {}) => {
    if (
      Object.keys(params).some((key) => !["channel", "order"].includes(key)) ||
      ![undefined, "ehall", "xyt"].includes(params.channel) ||
      ![undefined, "ehall-first", "xyt-first"].includes(params.order)
    )
      throw new Error("input_invalid_request");
    const channels =
      params.channel === "ehall"
        ? ["current"]
        : params.channel === "xyt"
          ? ["candidate"]
          : params.order === "ehall-first"
            ? ["current", "candidate"]
            : ["candidate", "current"];
    const rows = [];
    const fields = [];
    const results = {};
    for (const kind of channels) {
      const { data, summary } = await measureScheduleRun(ctx, kind, {
        term: "2026-2027-1",
        week: 10,
        year: "2026",
        semester: "1",
      });
      if (summary.ok) results[kind] = data;
      const label = kind === "current" ? "ehall" : "xyt";
      // Contains only allowlisted labels, numeric metrics and presence counts.
      ctx.log("info", `schedule_probe ${label} ${JSON.stringify(summary)}`);
      fields.push(
        { label: `${label} result`, role: "status", value: summary.ok ? "ok" : summary.error },
        { label: `${label} total ms`, role: "quantity", value: summary.ms },
        { label: `${label} requests`, role: "quantity", value: summary.requests },
        { label: `${label} response bytes`, role: "quantity", value: summary.bytes },
      );
      if (summary.fieldCoverage)
        fields.push({
          label: `${label} field coverage`,
          role: "label",
          value: JSON.stringify(summary.fieldCoverage),
        });
      if (summary.academicChanges)
        fields.push({
          label: "ehall academic changes",
          role: "label",
          value: JSON.stringify(summary.academicChanges),
        });
      for (const request of summary.requestRows) {
        rows.push([label, request.endpoint, request.ms, request.status, request.bytes, request.outcome]);
      }
    }
    const comparison =
      results.current && results.candidate
        ? compareScheduleSemantics(results.current, results.candidate, 10)
        : { computed: 0 };
    ctx.log("info", `schedule_probe comparison ${JSON.stringify(comparison)}`);
    fields.push({ label: "semantic comparison counts", role: "label", value: JSON.stringify(comparison) });
    return {
      sectionId: "schedule-source-probe",
      title: "课表来源研究 · 第10周",
      fields,
      table: {
        columns: [
          { label: "来源", role: "label" },
          { label: "请求", role: "label" },
          { label: "ms", role: "quantity" },
          { label: "HTTP", role: "quantity" },
          { label: "bytes", role: "quantity" },
          { label: "结果", role: "status" },
        ],
        rows,
      },
    };
  },
};
