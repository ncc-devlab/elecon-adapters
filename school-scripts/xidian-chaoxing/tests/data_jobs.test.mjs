import assert from "node:assert/strict";
import test from "node:test";
import { queryPrefetch } from "../src/data_jobs.js";

const request = (weeks) => ({
  target: "schedule.week",
  maxQueries: 24,
  seed: {
    params: {},
    data: { term: "xyt:2026:1", week: 10, ...(weeks === undefined ? {} : { queryableWeeks: weeks }) },
  },
});

test("only explicit queryableWeeks create complete school-owned queries", () => {
  const input = request([8, 2, 31]);
  const plan = queryPrefetch({}, input);
  assert.deepEqual(
    plan.queries.map((q) => q.params),
    [2, 8, 31].map((week) => ({ term: "xyt:2026:1", week })),
  );
  assert.deepEqual(
    plan.queries.map((q) => q.identity),
    plan.queries.map((q) => q.params),
  );
  assert.equal(plan.nextCursor, undefined);
  assert.deepEqual(queryPrefetch({}, request()).queries, []);
  assert.deepEqual(input.seed.data.queryableWeeks, [8, 2, 31]);
});

test("a 24-query page can continue beyond week 24 without guessing", () => {
  const input = request(Array.from({ length: 60 }, (_, i) => i + 1));
  const pages = [],
    ids = [];
  let cursor;
  do {
    const page = queryPrefetch({}, { ...input, ...(cursor ? { cursor } : {}) });
    pages.push(page);
    ids.push(...page.queries.map((q) => q.id));
    cursor = page.nextCursor;
    assert.ok(!cursor || cursor.length <= 256);
  } while (cursor);
  assert.deepEqual(
    pages.map((p) => p.queries.length),
    [24, 24, 12],
  );
  assert.equal(new Set(ids).size, 60);
  assert.throws(
    () => queryPrefetch({}, { ...request([1, 2]), cursor: pages[0].nextCursor }),
    /cursor_invalid/,
  );
});

test("ambiguous declarations and unsupported targets fail closed", () => {
  for (const weeks of [[1, 1], [0], [61], ["2"], null])
    assert.throws(() => queryPrefetch({}, request(weeks)), /seed_invalid/);
  assert.throws(() => queryPrefetch({}, { ...request([1]), target: "grades.list" }), /data_job_invalid/);
});
