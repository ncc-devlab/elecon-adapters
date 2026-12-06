import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const html = readFileSync(new URL("../assets/checkin.html", import.meta.url), "utf8");
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];

async function openPage(records) {
  const elements = new Map(
    [...html.matchAll(/\bid="([^"]+)"/g)].map(([, id]) => [
      id,
      {
        value: id === "kind" ? "auto" : "",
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
        checkin: async (draft) => {
          submissions.push(JSON.parse(draft));
          return { status: "cancelled" };
        },
      },
    },
  });
  await new Promise((resolve) => setImmediate(resolve));
  return { get, submissions };
}

test("open, edit, reopen and remove persisted preferences without an attendance request", async () => {
  const records = new Map();
  const first = await openPage(records);
  first.get("place").value = "合成教室";
  first.get("place").oninput();
  await first.get("remember").onclick();
  first.get("code").value = "00001";
  await first.get("saveCode").onclick();
  assert.deepEqual(records.get("savedPlaces").value, ["合成教室"]);
  assert.equal(records.get("checkinDeviceCode").value, "00001");
  assert.deepEqual(first.submissions, []);
  const second = await openPage(records);
  assert.equal(second.get("code").value, "00001");
  assert.deepEqual(second.get("saved").options, ["", "合成教室"]);
  assert.equal(second.get("place").value, "");
  second.get("saved").value = "合成教室";
  second.get("saved").onchange();
  assert.equal(second.get("place").value, "合成教室");
  await second.get("forget").onclick();
  assert.equal(records.get("savedPlaces").value, null);
  assert.deepEqual(second.submissions, []);
  await second.get("start").onclick();
  assert.deepEqual(second.submissions, [{ kind: "auto", placeLabel: "合成教室" }]);
  assert.equal(second.get("result").textContent, "已取消。");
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
