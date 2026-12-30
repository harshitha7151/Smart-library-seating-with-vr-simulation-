// Match the server route to the independently verified booking before drawing it.
export function routeMatchesDestination(route, destination) {
  if (!route || !destination || !route.destination || !destination.position) return false;
  return route.bookingId === destination.bookingId && route.seatId === destination.seatId
    && route.tableId === destination.tableId && route.floorNumber === destination.floorNumber
    && Number.isFinite(destination.position.x) && Number.isFinite(destination.position.z)
    && route.destination.x === destination.position.x && route.destination.z === destination.position.z
    && Array.isArray(route.points) && route.points.length > 0
    && route.points.every((p) => Number.isFinite(p?.x) && Number.isFinite(p?.z));
}

export function routeMapBounds(zones) {
  const usable = (Array.isArray(zones) ? zones : []).filter((z) =>
    [z?.x, z?.z, z?.w, z?.d].every(Number.isFinite) && z.w > 0 && z.d > 0);
  if (!usable.length) return null;
  const x = Math.min(...usable.map((z) => z.x - z.w / 2)) - .4;
  const z = Math.min(...usable.map((v) => v.z - v.d / 2)) - .4;
  return { x, z, width: Math.max(...usable.map((v) => v.x + v.w / 2)) + .4 - x,
    height: Math.max(...usable.map((v) => v.z + v.d / 2)) + .4 - z };
}

export function destinationKey(destination) {
  if (!destination) return "";
  const { bookingId, seatId, tableId, floorNumber, position } = destination;
  return JSON.stringify([bookingId, seatId, tableId, floorNumber, position?.x, position?.z]);
}

// Draw openings in patio boundaries at the same mapped doors used by routing.
export function boundarySegments(wall, doors = []) {
  const dx = wall.x2 - wall.x1, dz = wall.z2 - wall.z1, length = Math.hypot(dx, dz);
  if (!length) return [];
  const intervals = [];
  for (const door of doors) {
    if (![door.x, door.z, door.width].every(Number.isFinite) || door.width <= 0) continue;
    const t = ((door.x - wall.x1) * dx + (door.z - wall.z1) * dz) / (length * length);
    const nearest = Math.max(0, Math.min(1, t));
    if (Math.hypot(door.x - wall.x1 - nearest * dx, door.z - wall.z1 - nearest * dz) > .4) continue;
    const half = door.width / (2 * length);
    intervals.push([Math.max(0, t - half), Math.min(1, t + half)]);
  }
  intervals.sort((a, b) => a[0] - b[0]);
  const segments = [];
  const add = (a, b) => {
    if (b > a) segments.push({ x1: wall.x1 + a * dx, z1: wall.z1 + a * dz,
      x2: wall.x1 + b * dx, z2: wall.z1 + b * dz });
  };
  let cursor = 0;
  for (const [start, end] of intervals) { add(cursor, start); cursor = Math.max(cursor, end); }
  add(cursor, 1);
  return segments;
}
