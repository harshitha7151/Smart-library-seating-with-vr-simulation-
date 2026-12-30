import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../UnityVirtualLibrary/Assets/Plugins/WebGL/SeatSpaceHttp.jslib", import.meta.url), "utf8");
function bridge(fetch) {
  const library = {};
  const context = { LibraryManager: { library }, mergeInto: Object.assign, UTF8ToString: value => value,
    URL, AbortController, setTimeout, clearTimeout, fetch,
    window: { location: { href: "http://192.168.0.103:5181/unity-player.html", origin: "http://192.168.0.103:5181" } } };
  vm.runInNewContext(source, context);
  context.SeatSpaceHttp = library.$SeatSpaceHttp;
  return { library, state: context.SeatSpaceHttp };
}
test("Unity HTTP bridge keeps requests same-origin and uses browser cookies", async () => {
  let call;
  const { library, state } = bridge(async (url, options) => {
    call = { url, options };
    return { status: 201, text: async () => '{"ok":true}' };
  });
  assert.equal(library.SSHttpStart("https://example.com/api", "GET", "", 1), 0);
  const id = library.SSHttpStart("/api/bookings", "POST", '{"seatId":"test"}', 1);
  assert.equal(library.SSHttpStatus(id), -1);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(library.SSHttpStatus(id), 201);
  assert.equal(call.url, "http://192.168.0.103:5181/api/bookings");
  assert.equal(call.options.credentials, "same-origin");
  assert.equal(call.options.headers["Content-Type"], "application/json");
  assert.equal(state.requests[id].text, '{"ok":true}');
  library.SSHttpFree(id);
  assert.equal(library.SSHttpStatus(id), 0);
});
test("Unity HTTP bridge reports network failure", async () => {
  const { library } = bridge(async () => { throw new Error("offline"); });
  const id = library.SSHttpStart("/api/health", "GET", "", 1);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(library.SSHttpStatus(id), 0);
  library.SSHttpFree(id);
});
