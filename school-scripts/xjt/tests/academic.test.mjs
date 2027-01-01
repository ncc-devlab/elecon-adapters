import assert from "node:assert/strict";
import test from "node:test";
import { validatorFor } from "../../test-support.mjs";
import { parseUndergraduateExams } from "../src/academic.js";

const validate = validatorFor("exam.list");
const payload = (...rows) => ({ datas: { wdksap: { rows } } });
const example = { KCM: " 合成课甲 ", KSSJMS: "2028-02-29 ９：２０－１１：５０（星期二）", JASMC: " 测试楼 A ", ZWH: "007" };

test("xjt: exam.list retains the queried term, exact UTC interval, room and seat", () => {
  const result = parseUndergraduateExams(payload(example), "2027-2028-2");
  assert.equal(validate(result), true, JSON.stringify(validate.errors));
  assert.deepEqual(result, {
    term: "2027-2028-2",
    items: [{
      courseName: "合成课甲",
      examAt: "2028-02-29T01:20:00.000Z",
      examEndAt: "2028-02-29T03:50:00.000Z",
      room: "测试楼 A", seat: "007",
    }],
  });
});

test("xjt: exam.list accepts local time separators and omits unknown locations", () => {
  for (const separator of ["-", "至", "~", "—", "–"]) {
    const result = parseUndergraduateExams(payload({
      KCM: "合成课乙", KSSJMS: `2028-01-01 7: 30 ${separator} 09:10`, JASMC: " ", ZWH: null,
    }));
    assert.equal(validate(result), true, JSON.stringify(validate.errors));
    assert.deepEqual(result.items, [{
      courseName: "合成课乙", examAt: "2027-12-31T23:30:00.000Z", examEndAt: "2028-01-01T01:10:00.000Z",
    }]);
  }
});

test("xjt: empty exam rows are distinct from a missing or malformed result", () => {
  const empty = parseUndergraduateExams(payload());
  assert.equal(validate(empty), true, JSON.stringify(validate.errors));
  assert.deepEqual(empty, { items: [] });
  for (const bad of [null, {}, { datas: { wdksap: { rows: {} } } }, payload(null), payload({ KCM: " " })]) {
    assert.throws(() => parseUndergraduateExams(bad), { code: "source_response_invalid" });
  }
  assert.throws(() => parseUndergraduateExams(payload(), " "), { code: "input_invalid_request" });
});

test("xjt: an undecided time or malformed later exam rejects the whole result", () => {
  for (const KSSJMS of [
    "待定", null, "2027-02-29 10:00-11:00", "2028-02-29 11:00-11:00", "2028-02-29 12:00-10:00",
    "2028-02-29 09:12-24:00", "2028-02-29 10:65-12:00", "2028-02-29 09:00",
  ]) {
    assert.throws(() => parseUndergraduateExams(payload(example, { KCM: "合成课丙", KSSJMS })), {
      code: "source_response_invalid",
    });
  }
});
