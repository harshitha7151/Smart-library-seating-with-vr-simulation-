import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

function setup() {
  const handlers = {}, windowHandlers = {}, toggleHandlers = {};
  const panel = { hidden: true, open: true, addEventListener: (name, fn) => { handlers[name] = fn; } };
  const toggle = { hidden: true, textContent: "Enter VR simulation", setAttribute() {},
    addEventListener: (name, fn) => { toggleHandlers[name] = fn; } };
  const status = { hidden: true };
  const canvas = { addEventListener() {}, focus() {} };
  const messages = [];
  const context = vm.createContext({
    setTimeout: () => 1, clearTimeout() {},
    document: { getElementById: id => ({ "walk-controls": panel, "simulation-toggle": toggle,
      "simulation-status": status })[id], addEventListener() {} },
    window: { addEventListener: (name, fn) => { windowHandlers[name] = fn; } },
  });
  vm.runInContext(readFileSync(new URL("../public/unity-controls.js", import.meta.url), "utf8"), context);
  context.enableLibraryControls(canvas, { SendMessage: (...args) => messages.push(args) });
  const mode = enabled => windowHandlers["seatspace-simulation-mode"]({ detail: { enabled } });
  const down = (id, key) => handlers.pointerdown({
    pointerId: id, preventDefault() {},
    target: { closest: () => ({ dataset: key ? { key } : {}, setPointerCapture() {} }) },
    clientX: 10, clientY: 10,
  });
  return { handlers, messages, down, panel, toggle, toggleHandlers, mode, status, windowHandlers };
}

test("simulation entry and exit wait for Unity acknowledgement", () => {
  const { toggle, toggleHandlers, panel, messages, mode } = setup();
  assert.equal(toggle.hidden, false);
  toggleHandlers.click();
  assert.deepEqual(messages.at(-1).slice(1), ["SetBrowserSimulation", "1"]);
  assert.equal(panel.hidden, true);
  mode(true);
  assert.equal(panel.hidden, false);
  assert.equal(toggle.textContent, "Exit VR simulation");
  toggleHandlers.click();
  assert.deepEqual(messages.at(-1).slice(1), ["SetBrowserSimulation", "0"]);
  mode(false);
  assert.equal(panel.hidden, true);
});

test("touch and mouse movement combine and release through Unity", () => {
  const { handlers, messages, down, mode, windowHandlers } = setup();
  mode(true);
  down(1, "W"); down(2, "D");
  handlers.pointerup({ pointerId: 1 });
  windowHandlers.blur();
  assert.deepEqual(messages.map(m => m.slice(1)), [
    ["SetVirtualWalkInput", "0,1,0"], ["SetVirtualWalkInput", "1,1,0"],
    ["SetVirtualWalkInput", "1,0,0"], ["SetVirtualWalkInput", "0,0,0"],
  ]);
});

test("look pad and failed simulation start are handled", () => {
  const { handlers, messages, down, mode, toggleHandlers, status, panel } = setup();
  toggleHandlers.click(); mode(false);
  assert.match(status.textContent, /could not start/);
  assert.equal(panel.hidden, true);
  mode(true); down(3);
  handlers.pointermove({ pointerId: 3, clientX: 18, clientY: 7 });
  assert.deepEqual(messages.at(-1).slice(1), ["AddVirtualLookInput", "8,-3"]);
});
