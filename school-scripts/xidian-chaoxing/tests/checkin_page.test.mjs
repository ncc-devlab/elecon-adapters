import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const html = readFileSync(new URL("../assets/checkin.html", import.meta.url), "utf8");
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];

async function openPage(records, invokeResult = { status: "cancelled" }) {
  const elements = new Map(
    [...html.matchAll(/\bid="([^"]+)"/g)].map(([, id]) => [
      id,
      {
        value: id === "coordSystem" ? "bd09" : "",
        hidden: id === "resultBox" || id === "rescan" || id === "loadPlaces" || id === "loadCode",
        dataset: {},
        options: [""],
        add(option) {
          this.options.push(option.value);
        },
        remove(index) {
          this.options.splice(index, 1);
        },
      },
    ]),
  );
  const get = (id) => elements.get(id);
  const submissions = [];
  function entry(key) {
    return records.get(key) ?? { revision: "0", value: null };
  }
  function commit(dataset, key, revision, value) {
    assert.equal(dataset, "checkin-preferences");
    const current = entry(key);
    if (current.revision !== revision) throw new Error("storage_conflict");
    records.set(key, { revision: String(Number(revision) + 1), value: structuredClone(value) });
  }
  vm.runInNewContext(script, {
    navigator: { language: "zh-CN" },
    Option: class {
      constructor(_text, value) {
        this.value = value;
      }
    },
    TextEncoder,
    document: { getElementById: get },
    window: {
      eleconPage: {
        storage: {
          entry: async (dataset, key) => {
            assert.equal(dataset, "checkin-preferences");
            return entry(key);
          },
          write: async (...args) => commit(...args),
          remove: async (...args) => commit(...args, null),
        },
        invoke: async (action, draft) => {
          assert.equal(action, "checkin");
          submissions.push(JSON.parse(draft));
          return typeof invokeResult === "function" ? invokeResult(submissions.length) : invokeResult;
        },
      },
    },
  });
  await new Promise((resolve) => setImmediate(resolve));
  return { get, submissions };
}

test("check-in page omits manual activity dropdown and saves/restores structured fixed places with coordinates", async () => {
  assert.equal(html.includes('id="kind"'), false, "activity type dropdown should be removed");
  const records = new Map();
  const first = await openPage(records);
  first.get("place").value = "合成教室";
  first.get("address").value = "合成南校区B楼 302";
  first.get("lat").value = "34.123456";
  first.get("lng").value = "108.834567";
  first.get("coordSystem").value = "gcj02";
  first.get("place").oninput();
  await first.get("remember").onclick();
  first.get("code").value = "00001";
  await first.get("saveCode").onclick();
  assert.deepEqual(records.get("savedPlaces").value, [
    {
      label: "合成教室",
      address: "合成南校区B楼 302",
      latitude: 34.123456,
      longitude: 108.834567,
      coordSystem: "gcj02",
      source: "manual",
    },
  ]);
  assert.equal(records.get("checkinDeviceCode").value, "00001");
  assert.deepEqual(first.submissions, []);

  const second = await openPage(records);
  assert.equal(second.get("code").value, "00001");
  assert.deepEqual(second.get("saved").options, ["", "合成教室"]);
  second.get("saved").value = "合成教室";
  second.get("saved").onchange();
  assert.equal(second.get("place").value, "合成教室");
  assert.equal(second.get("address").value, "合成南校区B楼 302");
  assert.equal(second.get("lat").value, "34.123456");
  assert.equal(second.get("lng").value, "108.834567");
  assert.equal(second.get("coordSystem").value, "gcj02");

  await second.get("start").onclick();
  assert.deepEqual(second.submissions, [
    {
      place: {
        label: "合成教室",
        address: "合成南校区B楼 302",
        latitude: 34.123456,
        longitude: 108.834567,
        coordSystem: "gcj02",
        source: "manual",
      },
    },
  ]);
  assert.equal(second.get("resultBox").hidden, false);
  assert.equal(second.get("result").textContent, "已取消扫码。");
  assert.equal(second.get("rescan").hidden, false);

  await second.get("forget").onclick();
  assert.equal(records.get("savedPlaces").value, null);
});

test("legacy string savedPlaces load cleanly and wrong QR prompts with inline rescan", async () => {
  const records = new Map([["savedPlaces", { revision: "1", value: ["旧版教室"] }]]);
  const h = await openPage(records, (attempt) =>
    attempt === 1 ? { status: "rejected", reason: "invalid_qr" } : { status: "succeeded" },
  );
  assert.deepEqual(h.get("saved").options, ["", "旧版教室"]);
  h.get("saved").value = "旧版教室";
  h.get("saved").onchange();
  assert.equal(h.get("place").value, "旧版教室");

  await h.get("start").onclick();
  assert.match(h.get("result").textContent, /未识别为学习通签到二维码/);
  assert.equal(h.get("resultBox").dataset.tone, "warn");
  assert.equal(h.get("rescan").hidden, false);

  await h.get("rescan").onclick();
  assert.equal(h.submissions.length, 2);
  assert.equal(h.get("result").textContent, "考勤记录已确认。");
  assert.equal(h.get("rescan").hidden, true);
});

test("a settings edit made elsewhere preserves the page draft and requires explicit reload", async () => {
  const records = new Map();
  const h = await openPage(records);
  h.get("code").value = "00002";
  records.set("checkinDeviceCode", { revision: "1", value: "00003" });
  await h.get("saveCode").onclick();
  assert.equal(records.get("checkinDeviceCode").value, "00003");
  assert.equal(h.get("code").value, "00002");
  assert.equal(h.get("loadCode").hidden, false);
  await h.get("loadCode").onclick();
  assert.equal(h.get("code").value, "00003");
  h.get("code").value = "";
  await h.get("saveCode").onclick();
  assert.equal(records.get("checkinDeviceCode").value, null);
  assert.deepEqual(h.submissions, []);
});
