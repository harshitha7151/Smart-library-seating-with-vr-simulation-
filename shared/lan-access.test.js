import test from "node:test";
import assert from "node:assert/strict";
import { isLocalLanAddress, lanInterfaces } from "./lan-access.js";

const interfaces = lanInterfaces({
  "Wi-Fi": [{ family: "IPv4", internal: false, address: "192.168.0.103", netmask: "255.255.255.0" }],
  "vEthernet (WSL)": [{ family: "IPv4", internal: false, address: "172.20.0.1", netmask: "255.255.0.0" }],
});
test("LAN access permits only loopback and the physical private subnet", () => {
  assert.equal(interfaces.length, 1);
  for (const address of ["127.0.0.1", "::1", "::ffff:192.168.0.45", "192.168.0.103"])
    assert.equal(isLocalLanAddress(address, interfaces), true);
  for (const address of ["192.168.1.45", "172.20.0.2", "8.8.8.8", "unknown"])
    assert.equal(isLocalLanAddress(address, interfaces), false);
});
