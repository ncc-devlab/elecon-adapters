import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const html = readFileSync(new URL("../assets/command_view.html", import.meta.url), "utf8");
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];

function createNode(tag, id = "") {
  return {
    tag,
    id,
    className: "",
    textContent: "",
    hidden: false,
    disabled: false,
    type: "",
    children: [],
    onclick: null,
    append(...nodes) {
      this.children.push(...nodes);
    },
  };
}

function renderCommandView(payload) {
  const byId = new Map(
    [...html.matchAll(/\bid="([^"]+)"/g)].map(([, id]) => [
      id,
      Object.assign(createNode("div", id), {
        hidden: ["subtitle", "fieldsCard", "bodyCard", "noteCard"].includes(id),
      }),
    ]),
  );
  const completed = [];
  const doc = {
    title: "",
    getElementById: (id) => byId.get(id),
    createElement: (tag) => createNode(tag),
    querySelectorAll: (selector) => (selector === "button" ? byId.get("actions").children : []),
  };
  vm.runInNewContext(script, {
    navigator: { language: "zh-CN" },
    document: doc,
    window: {
      eleconPage: {
        args: [payload],
        complete: async (value) => {
          completed.push(JSON.parse(JSON.stringify(value)));
        },
      },
    },
  });
  return { byId, doc, completed };
}

test("command_view renders badge, fields, body, note safely via textContent and submits chosen action", async () => {
  assert.equal(html.includes("innerHTML"), false, "command_view must not use innerHTML");
  const { byId, doc, completed } = renderCommandView({
    categoryLabel: "作业",
    title: "实验三 <script>alert(1)</script>",
    subtitle: "算法设计",
    fields: [
      { label: "截止时间", value: "2026-04-01 23:59" },
      { label: "", value: "ignored" },
    ],
    body: "请提交源码与实验报告。",
    note: "可点击下方按钮打开官方网页。",
    actions: [{ id: "open_web", label: "打开官方网页", primary: true }],
  });

  assert.equal(doc.title, "实验三 <script>alert(1)</script>");
  assert.equal(byId.get("badge").textContent, "作业");
  assert.equal(byId.get("title").textContent, "实验三 <script>alert(1)</script>");
  assert.equal(byId.get("subtitle").hidden, false);
  assert.equal(byId.get("subtitle").textContent, "算法设计");
  assert.equal(byId.get("fieldsCard").hidden, false);
  assert.equal(byId.get("fields").children.length, 1);
  assert.equal(byId.get("fields").children[0].children[0].textContent, "截止时间");
  assert.equal(byId.get("fields").children[0].children[1].textContent, "2026-04-01 23:59");
  assert.equal(byId.get("bodyCard").hidden, false);
  assert.equal(byId.get("bodyText").textContent, "请提交源码与实验报告。");
  assert.equal(byId.get("noteCard").hidden, false);
  assert.equal(byId.get("noteText").textContent, "可点击下方按钮打开官方网页。");

  const buttons = byId.get("actions").children;
  assert.equal(buttons.length, 2);
  assert.equal(buttons[0].textContent, "打开官方网页");
  assert.equal(buttons[0].className, "primary");
  assert.equal(buttons[1].textContent, "关闭");

  await buttons[0].onclick();
  assert.deepEqual(completed, [{ action: "open_web" }]);
  assert.equal(buttons[0].disabled, true);
  assert.equal(buttons[1].disabled, true);
});

test("command_view hides optional sections when omitted and closes cleanly", async () => {
  const { byId, completed } = renderCommandView({});
  assert.equal(byId.get("badge").textContent, "指令消息");
  assert.equal(byId.get("title").textContent, "指令消息");
  assert.equal(byId.get("subtitle").hidden, true);
  assert.equal(byId.get("fieldsCard").hidden, true);
  assert.equal(byId.get("bodyCard").hidden, true);
  assert.equal(byId.get("noteCard").hidden, true);

  const buttons = byId.get("actions").children;
  assert.equal(buttons.length, 1);
  assert.equal(buttons[0].textContent, "关闭");
  await buttons[0].onclick();
  assert.deepEqual(completed, [{ action: "close" }]);
});
