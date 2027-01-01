import assert from "node:assert/strict";
import test from "node:test";
import { validatorFor } from "../../test-support.mjs";
import { calendarAcademic, termList } from "../src/academic.js";

function sample(overrides = {}) {
  return {
    message: "success",
    result: { id: "term-a", xnxqmc: "合成学期甲", kssj: "2030-01-09", jssj: "2030-01-17", ...overrides },
    resultList: [],
  };
}

function validated(capability, result) {
  const validate = validatorFor(capability);
  assert.equal(validate(result), true, JSON.stringify(validate.errors));
  return result;
}

test("thu academic: map current and next terms, preserving source order and counting partial weeks", () => {
  const data = sample();
  data.resultList.push({ id: "term-b", xnxqmc: "合成学期乙", kssj: "2032-02-29", jssj: "2032-03-07" });
  assert.deepEqual(validated("term.list", termList(data)), {
    currentTerm: "term-a",
    items: [
      { id: "term-a", name: "合成学期甲", startDate: "2030-01-07", endDate: "2030-01-17", teachingWeeks: 2 },
      { id: "term-b", name: "合成学期乙", startDate: "2032-03-01", endDate: "2032-03-07", teachingWeeks: 1 },
    ],
  });
  assert.deepEqual(validated("calendar.academic", calendarAcademic(data)), {
    term: "term-a", startDate: "2030-01-07", endDate: "2030-01-17",
  });
});

test("thu academic: all weekdays map to Monday, weekends advance, and a week may cross years", () => {
  for (let day = 7; day <= 13; day++) {
    const input = sample({ kssj: "2030-01-" + String(day).padStart(2, "0") });
    const [term] = validated("term.list", termList(input)).items;
    assert.equal(term.startDate, day < 12 ? "2030-01-07" : "2030-01-14");
    assert.equal(term.teachingWeeks, day < 12 ? 2 : 1);
  }
  assert.equal(termList(sample({ kssj: "2030-01-01" })).items[0].startDate, "2029-12-31");
});

test("thu academic: switch weeks on Shanghai Monday and omit the week outside the term", () => {
  const data = sample();
  for (const [time, week] of [
    ["2030-01-06T15:59:59.999Z", undefined],
    ["2030-01-06T16:00:00.000Z", 1],
    ["2030-01-13T15:59:59.999Z", 1],
    ["2030-01-13T16:00:00.000Z", 2],
    ["2030-01-17T15:59:59.999Z", 2],
    ["2030-01-17T16:00:00.000Z", undefined],
  ]) {
    const result = validated("calendar.academic", calendarAcademic(data, Date.parse(time)));
    assert.equal(Object.hasOwn(result, "currentWeek"), week !== undefined);
    assert.equal(result.currentWeek, week);
  }
  assert.throws(() => calendarAcademic(data, NaN), { code: "input_invalid_request" });
});

test("thu academic: reject malformed envelopes, identities and impossible date ranges", () => {
  for (const payload of [
    null, { ...sample(), message: "failed" }, { ...sample(), result: null }, { ...sample(), resultList: {} },
    { ...sample(), resultList: [sample().result] }, { ...sample(), resultList: [null] },
    sample({ id: "" }), sample({ xnxqmc: "  " }), sample({ kssj: "2030-02-29", jssj: "2030-04-01" }),
    sample({ jssj: "bad" }), sample({ jssj: "2030-01-08" }),
    sample({ kssj: "2030-01-12", jssj: "2030-01-13" }),
  ]) {
    assert.throws(() => termList(payload), { code: "source_response_invalid" });
  }
});
