import { networkInterfaces } from "node:os";
import { createServer } from "vite";
import qr from "qrcode-terminal";

const addresses = Object.entries(networkInterfaces()).flatMap(([name, entries]) =>
  entries.filter(a => !a.internal && a.family === "IPv4" &&
    /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address))
    .map(a => ({name, address:a.address})));
function priority({name}) {
  if (/virtual|vethernet|vpn|docker|vmware|wsl/i.test(name)) return 2;
  return /wi-?fi|wireless|^wl/i.test(name) ? 0 : 1;
}
addresses.sort((a,b)=>priority(a)-priority(b));
const ip = process.argv[2] || addresses[0]?.address;
if (!addresses.some(a=>a.address===ip)) {
  console.error("Connect to a private Wi-Fi network and run npm run phone again.");
  process.exit(1);
}
const url = "http://" + ip + ":5173";
Object.assign(process.env, {CLIENT_ORIGIN:url, PORT:"4000", SEATSPACE_PHONE:"1"});
const vite = await createServer({server:{host:ip,port:5173,strictPort:true}});
await import("../server/index.js");
await vite.listen();
console.log("\nSeatSpace • Open on your phone or laptop\n" + url);
qr.generate(url,{small:true});
console.log("Use the same private Wi-Fi. Keep this terminal open. Ctrl+C stops both servers.");
for (const a of addresses.filter(a=>a.address!==ip)) {
  console.log("To use " + a.name + " instead, stop and run npm run phone -- " + a.address);
}
