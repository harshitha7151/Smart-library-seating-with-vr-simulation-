import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

function setup() {
  const handlers = {};
  const panel = { hidden: true, open: true, addEventListener: (name, fn) => { handlers[name] = fn; } };
  const shortcuts = { checked: true, addEventListener() {} };
  const canvas = { focus() {}, addEventListener() {} };
  const messages = [];
  const context = vm.createContext({
    document: { getElementById: id => id === "walk-controls" ? panel : shortcuts, body: {} },
    window: { matchMedia: () => ({ matches: true }), innerWidth: 400, addEventListener() {} },
  });
  vm.runInContext(readFileSync(new URL("../public/unity-controls.js", import.meta.url), "utf8"), context);
  context.enableLibraryControls(canvas, { SendMessage: (...args) => messages.push(args) });
  const down = (id, key) => handlers.pointerdown({
    pointerId: id, preventDefault() {},
    target: { closest: () => ({ dataset: key ? { key } : {}, setPointerCapture() {} }) },
    clientX: 10, clientY: 10,
  });
  return { handlers, messages, down, panel };
}

test("touch movement combines directions and releases them through Unity", () => {
  const { handlers, messages, down, panel } = setup();
  assert.equal(panel.open, false);
  down(1, "W");
  down(2, "D");
  handlers.lostpointercapture({ pointerId: 1 });
  handlers.lostpointercapture({ pointerId: 2 });
  assert.deepEqual(messages.map(m => m.slice(1)), [
    ["SetVirtualWalkInput", "0,1,0"], ["SetVirtualWalkInput", "1,1,0"],
    ["SetVirtualWalkInput", "1,0,0"], ["SetVirtualWalkInput", "0,0,0"],
  ]);
});

test("touch look uses the Unity bridge", () => {
  const { handlers, messages, down } = setup();
  down(3);
  handlers.pointermove({ pointerId: 3, clientX: 18, clientY: 7 });
  assert.deepEqual(messages.at(-1).slice(1), ["AddVirtualLookInput", "8,-3"]);
});
