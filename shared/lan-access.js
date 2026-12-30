import { networkInterfaces } from "node:os";
import { isIPv4 } from "node:net";

function privateIPv4(address) {
  return /^10\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\./.test(address);
}

export function lanInterfaces(interfaces = networkInterfaces()) {
  return Object.entries(interfaces).flatMap(([name, entries]) =>
    /wi-?fi|wireless|ethernet|^wl|^en\d/i.test(name) && !/virtual|vethernet|vpn|docker|vmware|wsl/i.test(name)
      ? (entries || []).filter(entry => !entry.internal && entry.family === "IPv4" &&
          isIPv4(entry.address) && privateIPv4(entry.address) && isIPv4(entry.netmask))
          .map(entry => ({ name, address: entry.address, netmask: entry.netmask }))
      : []);
}

function number(address) {
  return address.split(".").reduce((value, part) => ((value << 8) | Number(part)) >>> 0, 0);
}

export function isLocalLanAddress(remote, interfaces = lanInterfaces()) {
  const address = String(remote || "").replace(/^::ffff:/i, "");
  if (address === "::1" || (isIPv4(address) && address.startsWith("127."))) return true;
  if (!isIPv4(address)) return false;
  return interfaces.some(entry => {
    const mask = number(entry.netmask);
    return (number(address) & mask) === (number(entry.address) & mask);
  });
}

export function lanOnly(req, res, next) {
  if (!isLocalLanAddress(req.socket.remoteAddress)) return res.status(403).end("Local network access only.");
  return next();
}

export function localWebOrigins(ports = [5173, 5180, 5181, 5182]) {
  return lanInterfaces().flatMap(({ address }) => ports.map(port => `http://${address}:${port}`));
}
