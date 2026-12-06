import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { Ajv2020 } from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { queryPrefetch } from "../src/query_prefetch.js";

const ajv = new Ajv2020({ strict: false });
addFormats(ajv);
const validate = ajv.compile(
  JSON.parse(
    readFileSync(new URL("../../../contract/schema/classroom.prefetch.schema.json", import.meta.url)),
  ),
);
const request = (params, days = 3) => ({
  target: "classroom.available",
  days,
  todayDate: "2026-11-11",
  seed: { params, date: "2026-11-11", timeZone: "Asia/Shanghai" },
});

test("school builds full filters plans offline and preserves selected conditions", async () => {
  const filters = {
    date: "2026-11-11",
    building: "A",
    room: "101",
    timeRange: { start: "09:00", end: "10:00" },
    minimumTeachingSeats: 0,
    minimumExamSeats: 20,
    onlyAvailable: false,
  };
  const input = request({ filters });
  const plan = await queryPrefetch({}, input);
  assert.equal(validate(plan), true, JSON.stringify(validate.errors));
  assert.deepEqual(
    plan.queries,
    [12, 13, 14].map((day) => ({
      date: `2026-11-${day}`,
      params: { filters: { ...filters, date: `2026-11-${day}` } },
    })),
  );
  assert.equal(filters.date, "2026-11-11");
});

test("standard parameters preserve a unique explicit building and all existing conditions", async () => {
  const params = {
    date: "2026-11-11",
    buildingId: "A",
    building: "A教学楼",
    zone: "S",
    room: "101",
    start: "09:00",
    end: "10:00",
    timeZone: "Asia/Shanghai",
    onlyAvailable: true,
  };
  const plan = await queryPrefetch({}, request(params, 2));
  assert.deepEqual(
    plan.queries.map((row) => row.params),
    [12, 13].map((day) => ({ ...params, date: `2026-11-${day}` })),
  );
  const later = request(params);
  later.seed.date = later.seed.params.date = "2026-11-13";
  assert.deepEqual(
    (await queryPrefetch({}, later)).queries.map((row) => row.date),
    ["2026-11-14"],
  );
});

test("unknown, dependent, contradictory or missing school conditions produce no candidates", async () => {
  for (const params of [
    { filters: { date: "2026-11-11" } },
    { filters: { weekAnchor: "2026-11-11", site: "A" } },
    { filters: { date: "2026-11-11", building: "removed" } },
    { filters: { date: "2026-11-10", building: "A" } },
    { filters: { date: "2026-11-11", building: "A", roomTypes: ["lab"] } },
    { filters: { date: "2026-11-11", building: "A" }, week: 2 },
    { date: "2026-11-11" },
    { date: "2026-11-11", buildingId: "A", week: 3 },
    { date: "2026-11-11", buildingId: "A", zone: "N" },
    { date: "2026-11-11", buildingId: "A", building: "other" },
    { date: "2026-11-11", buildingId: "A", schoolPrivate: true },
  ])
    assert.deepEqual((await queryPrefetch({}, request(params))).queries, [], JSON.stringify(params));
  const wrongZone = request({ date: "2026-11-11", buildingId: "A" });
  wrongZone.seed.timeZone = "UTC";
  assert.deepEqual((await queryPrefetch({}, wrongZone)).queries, []);
});
