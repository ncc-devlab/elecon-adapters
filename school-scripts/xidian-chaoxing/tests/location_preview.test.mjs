import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { readLocationChoice, showLocationPreview } from "../src/location_preview.js";

test("document mount, user selection, completion and official map takeover", () => {
  let panel, click, mutation;
  const elements = [];
  const original = {
    offsetHeight: 480,
    childElementCount: 0,
    before(node) {
      panel = node;
    },
  };
  const context = vm.createContext({
    URLSearchParams,
    location: new URL("https://mobilelearn.chaoxing.com/newsign/preSign?activePrimaryId=3"),
    document: {
      getElementById: (key) => (key === "dituContent" ? original : panel),
      createElement(tag) {
        const node = {
          tag,
          style: {},
          dataset: {},
          append() {},
          setAttribute() {},
          remove() {
            panel = null;
          },
        };
        elements.push(node);
        return node;
      },
    },
    setTimeout() {},
    MutationObserver: class {
      constructor(callback) {
        mutation = callback;
      }
      observe() {}
      disconnect() {}
    },
    BMap: {
      Map: class {
        centerAndZoom() {}
        addOverlay() {}
        addEventListener(event, callback) {
          if (event === "click") click = callback;
        }
      },
      Point: class {},
      Marker: class {},
    },
  });
  const mount = (id) => vm.runInContext(`(${showLocationPreview})("${id}", null)`, context);
  const choice = () => vm.runInContext(`(${readLocationChoice})("3")`, context);
  mount("4");
  assert.equal(elements.length, 0);
  mount("3");
  const count = elements.length;
  mount("3");
  assert.equal(elements.length, count);
  const save = elements.find((node) => node.tag === "button");
  assert.equal(save.disabled, true);
  click({ point: { lng: 108, lat: 34 } });
  assert.equal(choice(), null);
  elements.find((node) => node.tag === "input").value = " Test ";
  save.onclick();
  assert.deepEqual(JSON.parse(JSON.stringify(choice())), {
    done: true,
    value: { longitude: 108, latitude: 34, label: "Test" },
  });
  original.childElementCount = 1;
  mutation();
  assert.equal(choice(), null);
});
