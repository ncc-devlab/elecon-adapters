import { errors } from "@elecon/sdk";
import { getText, loadHtml } from "elecon:html";
import { DAY, midnight } from "./academic.js";

// The summer selection grid and the second-degree grid use six blocks per
// day. Each block covers two or three of the regular 45-minute periods.
const BLOCKS = [
  ["08:00", "09:35"], ["09:50", "12:15"], ["13:30", "15:05"],
  ["15:20", "16:55"], ["17:05", "18:40"], ["19:20", "21:45"],
];

function invalid() {
  throw errors.invalidResponse("thu_schedule_grid_changed");
}

function weeksFor(label, count) {
  const text = label.replace(/\s+/g, "").replaceAll("，", ",");
  const choices = Array.from({ length: count }, (_, i) => i + 1);
  if (text === "全周") return choices;
  if (text === "单周") return choices.filter(w => w % 2);
  if (text === "双周") return choices.filter(w => !(w % 2));
  if (/^前[8八]周$/.test(text)) return choices.slice(0, 8);
  if (/^后[8八]周$/.test(text)) return choices.slice(-8);
  const numbers = text.replace(/^(?:第|week)/i, "").replace(/周$/, "");
  const result = new Set();
  for (const part of numbers.split(",")) {
    const range = /^(\d{1,2})(?:[-~](\d{1,2}))?$/.exec(part);
    if (!range) invalid();
    const first = Number(range[1]);
    const last = Number(range[2] ?? range[1]);
    if (first < 1 || last > count || first > last) invalid();
    for (let week = first; week <= last; week++) result.add(week);
  }
  return [...result];
}

// Only consume literal assignments. None of the surrounding script, page
// handlers or expressions are run. HTML inside a string is parsed as a DOM.
function literal(value) {
  const quoted = value.startsWith('"') ? value : '"' +
    value.slice(1, -1).replace(/\\.|"/g, part => {
      if (part === "\\'") return "'";
      return part === '"' ? '\\"' : part;
    }) + '"';
  try {
    return JSON.parse(quoted);
  } catch {
    invalid();
  }
}

function parseBlock(block, summer) {
  const cell = /\bgetElementById\s*\(\s*['"]([a-z])(\d)_(\d)['"]\s*\)/i.exec(block);
  if (!cell || (summer && cell[1] !== "a")) invalid();
  const day = Number(cell[3]);
  const times = BLOCKS[Number(cell[2]) - 1];
  if (!times || day < 1 || day > 7) invalid();

  const fragments = [];
  const fields = [];
  const assignments = /\b(strHTML1?)\s*\+?=\s*("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')/g;
  for (const match of block.matchAll(assignments)) {
    const value = literal(match[2]);
    if (match[1] === "strHTML") fragments.push(value);
    else if (value.startsWith("；")) fields.push(value.slice(1).trim());
  }
  const dom = loadHtml(fragments.join(""));
  const title = dom.one(summer ? "b" : "span[onmouseover]");
  const name = title?.readableText().trim();
  if (!name) invalid();
  const base = { day, nr: name, kssj: times[0], jssj: times[1] };
  if (summer) {
    if (fields.length < 3 || !fields[2]) invalid();
    return { ...base, fl: fields[1], pattern: fields[2], dd: fields[3] ?? "" };
  }
  const detail = title.attr("onmouseover").replace(/\s+/g, "");
  const room = /[（(]([^()（）'，]+)，/.exec(detail)?.[1];
  const pattern = /(?:[单双全]|[前后][八8]|第[\d,~-]+)周|Week[\d,~-]+/i.exec(detail)?.[0];
  if (!room || !pattern) invalid();
  return { ...base, fl: "二级课表", pattern, dd: room };
}

export function gridEvents(html, term, summer) {
  const doc = loadHtml(html);
  const scripts = doc.all("script").map(script => getText(script.raw))
    .filter(script => /\bfunction\s+setInitValue\s*\(/.test(script));
  if (scripts.length !== 1) invalid();
  const body = scripts[0].split(/\bfunction\s+setInitValue\s*\([^)]*\)\s*\{/)[1]?.split(/\binitTopLocal\b|\}/)[0];
  if (body === undefined) invalid();
  const blocks = body.split(/(?=\bstrHTML\s*=\s*["'])/).filter(part => part.startsWith("strHTML"));
  if (!blocks.length && (/\bstrHTML|\bgetElementById/.test(body) || !doc.has("#a1_1"))) invalid();

  const first = midnight(term.startDate);
  const end = midnight(term.endDate);
  const count = summer ? term.teachingWeeks : Math.min(term.teachingWeeks, 16);
  const events = [];
  for (const block of blocks) {
    const { day, pattern, ...row } = parseBlock(block, summer);
    for (const week of weeksFor(pattern, count)) {
      const timestamp = first + ((week - 1) * 7 + day - 1) * DAY;
      if (timestamp <= end) events.push({ ...row, nq: new Date(timestamp).toISOString().slice(0, 10) });
    }
  }
  return events;
}
