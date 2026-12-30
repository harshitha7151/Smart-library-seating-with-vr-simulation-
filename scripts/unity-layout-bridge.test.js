import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const html = readFileSync(new URL("../public/unity-player.html", import.meta.url), "utf8");
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];

function player() {
  const handlers = new Map();
  const messages = [];
  const calls = [];
  const parent = { postMessage: (...args) => messages.push(args) };
  const elements = new Map();
  const element = () => ({ style: {}, addEventListener() {}, focus() {}, appendChild() {},
    getContext: () => ({ getExtension: () => null }) });
  let loader;
  const body = { appendChild: (child) => { loader = child; } };
  const window = {
    location: { origin: "http://localhost:5181" }, parent,
    addEventListener: (name, callback) => handlers.set(name, callback),
    setTimeout() {},
  };
  const document = {
    querySelector: (selector) => {
      if (!elements.has(selector)) elements.set(selector, element());
      return elements.get(selector);
    },
    createElement: element, body,
  };
  let finish;
  const instance = { SendMessage: (...args) => calls.push(args), SetFullscreen() {} };
  vm.runInNewContext(script, { window, document, Event: class {}, enableLibraryControls() {},
    createUnityInstance: () => new Promise((resolve) => { finish = () => resolve(instance); }) });
  return { handlers, messages, calls, parent, start: () => loader.onload(), finish: () => finish(), window };
}

test("iframe bridge accepts only same-origin parent messages after Unity announces support", async () => {
  const harness = player();
  const dispatch = (data, origin = harness.window.location.origin, source = harness.parent) =>
    harness.handlers.get("message")({ data, origin, source });
  const change = { source: "seatspace-react", type: "layout-changed", floorNumber: 4 };
  dispatch(change);
  assert.equal(harness.calls.length, 0);
  harness.handlers.get("seatspace-layout-bridge-ready")();
  assert.equal(harness.messages.length, 0);
  harness.start();
  harness.finish();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(harness.messages.map(([message]) => message.type), ["ready", "layout-bridge-ready"]);
  dispatch(change, "https://other.example");
  dispatch(change, harness.window.location.origin, {});
  dispatch({ ...change, floorNumber: 5 });
  assert.equal(harness.calls.length, 0);
  dispatch(change);
  assert.deepEqual(harness.calls, [["SeatSpace Virtual Library", "RefreshLayoutFromHost", "4"]]);
});

test("booking handoff requires a ready navigation bridge and a valid booking reference", async () => {
  const harness = player();
  const request = { source: "seatspace-react", type: "navigate-booking", bookingId: "00000000-0000-0000-0000-000000000001", start: "entrance" };
  const dispatch = (data, origin = harness.window.location.origin, source = harness.parent) =>
    harness.handlers.get("message")({ data, origin, source });
  harness.start(); harness.finish();
  await new Promise((resolve) => setImmediate(resolve));
  dispatch(request);
  assert.equal(harness.calls.length, 0);
  harness.handlers.get("seatspace-navigation-bridge-ready")();
  assert.equal(harness.messages.at(-1)[0].type, "navigation-bridge-ready");
  dispatch(request, "https://other.example");
  dispatch(request, harness.window.location.origin, {});
  dispatch({ ...request, bookingId: "invalid" });
  assert.equal(harness.calls.length, 0);
  dispatch(request);
  assert.deepEqual(harness.calls, [["SeatSpace Virtual Library", "ReceiveNavigationFromHost", JSON.stringify({ bookingId: request.bookingId, start: request.start })]]);
});
