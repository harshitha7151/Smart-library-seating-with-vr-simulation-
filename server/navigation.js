// Conservative, layout-derived virtual routes. No inter-floor connection is assumed.
const STEP = 0.20;
// Unity's CharacterController has a 0.27 m radius. Keep a small margin.
const CLEARANCE = 0.29;
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

function segmentDistance(p, a, b) {
  const dx = b.x - a.x, dz = b.z - a.z;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
  return distance(p, { x: a.x + t * dx, z: a.z + t * dz });
}

function inRect(p, x, z, w, d, angle = 0, margin = 0) {
  const dx = p.x - x, dz = p.z - z, c = Math.cos(angle), s = Math.sin(angle);
  return Math.abs(c * dx - s * dz) <= w + margin && Math.abs(s * dx + c * dz) <= d + margin;
}

// Patio rail segments can run alongside a mapped doorway. Only open a gap
// where the layout explicitly records a door, with room for the player.
function nearBoundary(p, wall, doors, clearance) {
  const a = { x: wall.x1, z: wall.z1 }, b = { x: wall.x2, z: wall.z2 };
  if (segmentDistance(p, a, b) >= clearance) return false;
  const dx = b.x - a.x, dz = b.z - a.z, length = Math.hypot(dx, dz);
  if (!length) return true;
  const project = (q) => ((q.x - a.x) * dx + (q.z - a.z) * dz) / length;
  const inDoor = doors.some((door) => segmentDistance(door, a, b) <= 0.4
    && Math.abs(project(p) - project(door)) < Math.max(0, door.width / 2 - CLEARANCE));
  return !inDoor;
}

export function createWalkability(layout, tables) {
  const zones = (layout.zones || []).filter((zone) => !/office|washroom|bag|restricted/i.test(zone.id || ""));
  const walls = layout.walls || [];
  const boundaries = layout.patioBoundaries || [];
  const shelves = layout.shelves || [];
  const furniture = Object.values(layout.furniture || {}).filter((item) => item?.pos?.length >= 2 && item?.size?.length >= 2);
  return (p) => {
    // Adjacent floor tiles can differ by one source pixel at a doorway.
    // Bridge only that rounding gap; walls and mapped obstacles still apply.
    if (!zones.some((z) => inRect(p, z.x, z.z, z.w / 2, z.d / 2, 0, 0.025))) return false;
    if (walls.some((w) => segmentDistance(p, { x: w.x1, z: w.z1 }, { x: w.x2, z: w.z2 }) < CLEARANCE + 0.09)) return false;
    if (boundaries.some((w) => nearBoundary(p, w, layout.doors || [], CLEARANCE + 0.09))) return false;
    if (shelves.some((s) => inRect(p, s.x, s.z, s.w / 2, s.d / 2, 0, CLEARANCE))) return false;
    if (furniture.some((f) => inRect(p, f.pos[0], f.pos[1], f.size[0] / 2, f.size[1] / 2, 0, CLEARANCE))) return false;
    if ((layout.plants || []).some((plant) => distance(p, plant) < CLEARANCE + 0.18 * (plant.scale || 1))) return false;
    for (const table of tables) {
      // Table dimensions are half-extents in the SeatSpace layout format.
      if (table.id !== "F4-PERIMETER" && inRect(p, table.position[0], table.position[1], table.dimensions[0], table.dimensions[1], table.rotation || 0, CLEARANCE)) return false;
      if ((table.seats || []).some((seat) => distance(p, seat.position) < CLEARANCE + 0.20)) return false;
    }
    return true;
  };
}

function clearSegment(a, b, walkable) {
  const n = Math.max(1, Math.ceil(distance(a, b) / 0.10));
  for (let i = 0; i <= n; i++) if (!walkable({ x: a.x + (b.x - a.x) * i / n, z: a.z + (b.z - a.z) * i / n })) return false;
  return true;
}

// Generate selectable landmarks from existing tables, never from invented corridors.
// Every non-entrance point must pass the same obstacle test as the route grid.
export function navigationStarts(layout, tables) {
  const walkable = createWalkability(layout, tables);
  const starts = layout.entrance?.pos ? [{ id: "entrance", label: "Floor entrance", position: { x: layout.entrance.pos[0], z: layout.entrance.pos[1] } }] : [];
  for (const table of tables) {
    if (table.id === "F4-PERIMETER" || !table.position || !table.dimensions) continue;
    const [x, z] = table.position, [w, d] = table.dimensions, angle = table.rotation || 0;
    let position = null;
    for (const extra of [0.45, 0.7, 1.0]) {
      for (const [dx, dz] of [[w+extra,0],[-w-extra,0],[0,d+extra],[0,-d-extra]]) {
        const p = { x: x + Math.cos(angle)*dx + Math.sin(angle)*dz, z: z - Math.sin(angle)*dx + Math.cos(angle)*dz };
        if (walkable(p)) { position = p; break; }
      }
      if (position) break;
    }
    if (position) starts.push({ id: `table:${table.id}`, label: `Mapped aisle point near ${table.id}`, position });
  }
  return starts;
}

export function planRoute(layout, tables, seatId, startPosition = null) {
  const targetTable = tables.find((table) => table.seats.some((seat) => seat.id === seatId));
  const seat = targetTable?.seats.find((item) => item.id === seatId);
  if (!seat || !layout.entrance?.pos) return null;
  const destination = { x: seat.position.x, z: seat.position.z };
  const entrance = startPosition || { x: layout.entrance.pos[0], z: layout.entrance.pos[1] };
  const walkable = createWalkability(layout, tables);
  if (startPosition && !walkable(startPosition)) return null;
  const zones = layout.zones || [];
  if (!zones.length) return null;
  const minX = Math.min(...zones.map((z) => z.x - z.w / 2)), maxX = Math.max(...zones.map((z) => z.x + z.w / 2));
  const minZ = Math.min(...zones.map((z) => z.z - z.d / 2)), maxZ = Math.max(...zones.map((z) => z.z + z.d / 2));
  const width = Math.ceil((maxX - minX) / STEP) + 1, height = Math.ceil((maxZ - minZ) / STEP) + 1;
  if (width * height > 50000) return null;
  const point = (id) => ({ x: minX + (id % width) * STEP, z: minZ + Math.floor(id / width) * STEP });
  const valid = new Uint8Array(width * height);
  for (let id = 0; id < valid.length; id++) valid[id] = walkable(point(id)) ? 1 : 0;
  const near = (p, radius) => Array.from(valid.keys()).filter((id) => valid[id] && distance(point(id), p) <= radius)
    .sort((a, b) => distance(point(a), p) - distance(point(b), p));
  const noBarrier = (a, b, ignoreTableId = null) => {
    const n = Math.max(1, Math.ceil(distance(a, b) / 0.08));
    for (let i = 0; i <= n; i++) {
      const p = { x: a.x + (b.x - a.x) * i / n, z: a.z + (b.z - a.z) * i / n };
      if ((layout.walls || []).some((w) => segmentDistance(p, { x: w.x1, z: w.z1 }, { x: w.x2, z: w.z2 }) < 0.12)) return false;
      if ((layout.patioBoundaries || []).some((w) => nearBoundary(p, w, layout.doors || [], 0.12))) return false;
      if ((layout.shelves || []).some((s) => inRect(p, s.x, s.z, s.w / 2, s.d / 2))) return false;
      if (Object.values(layout.furniture || {}).some((f) => f?.pos?.length >= 2 && f?.size?.length >= 2
        && inRect(p, f.pos[0], f.pos[1], f.size[0] / 2, f.size[1] / 2))) return false;
      if ((layout.plants || []).some((plant) => distance(p, plant) < 0.18 * (plant.scale || 1))) return false;
      if (tables.some((t) => t.id !== ignoreTableId && t.id !== "F4-PERIMETER" && inRect(p, t.position[0], t.position[1], t.dimensions[0], t.dimensions[1], t.rotation || 0))) return false;
      if (tables.some((t) => t.seats.some((s) => s.id !== seatId && distance(p, s.position) < 0.20))) return false;
    }
    return true;
  };
  const starts = near(entrance, 1.25).filter((id) => startPosition
    ? clearSegment(entrance, point(id), walkable) : noBarrier(entrance, point(id))).slice(0, 1);
  const goals = near(destination, 1.15).filter((id) => {
    const p = point(id);
    const outward = (p.x-destination.x)*(destination.x-targetTable.position[0]) + (p.z-destination.z)*(destination.z-targetTable.position[1]);
    return outward >= -0.05 && noBarrier(p, destination, targetTable.id);
  });
  if (!starts.length || !goals.length) return null;
  const goalSet = new Set(goals), open = new Set(starts), costs = new Map(starts.map((id) => [id, distance(point(id), entrance)]));
  const parent = new Map(), closed = new Set();
  const heuristic = (id) => Math.max(0, distance(point(id), destination) - 1.15);
  let end = null;
  while (open.size) {
    let current = null, best = Infinity;
    for (const id of open) { const score = costs.get(id) + heuristic(id); if (score < best) { best = score; current = id; } }
    if (goalSet.has(current)) { end = current; break; }
    open.delete(current); closed.add(current);
    const x = current % width, z = Math.floor(current / width);
    for (const [dx, dz] of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]]) {
      const nx = x + dx, nz = z + dz;
      if (nx < 0 || nz < 0 || nx >= width || nz >= height) continue;
      const next = nz * width + nx;
      if (!valid[next] || closed.has(next) || !clearSegment(point(current), point(next), walkable)) continue;
      const cost = costs.get(current) + STEP * Math.hypot(dx, dz);
      if (cost < (costs.get(next) ?? Infinity)) { costs.set(next, cost); parent.set(next, current); open.add(next); }
    }
  }
  if (end === null) return null;
  const raw = [];
  for (let id = end; id !== undefined; id = parent.get(id)) raw.push(point(id));
  raw.reverse();
  const points = [raw[0]];
  for (let i = 0; i < raw.length - 1;) {
    let j = raw.length - 1;
    while (j > i + 1 && !clearSegment(raw[i], raw[j], walkable)) j--;
    points.push(raw[j]); i = j;
  }
  if (startPosition && distance(startPosition, points[0]) > 0.001) points.unshift(startPosition);
  const steps = [];
  for (let i = 1; i < points.length; i++) {
    let instruction = i === 1 ? "Follow the route line" : "Continue straight";
    let turnDegrees = 0;
    if (i > 1) {
      const a = points[i-2], b = points[i-1], c = points[i];
      // Unity reflects layout Z, so compute yaw in Unity's X/forward axes.
      const turn = Math.atan2(c.x-b.x,b.z-c.z) - Math.atan2(b.x-a.x,a.z-b.z);
      const normalized = Math.atan2(Math.sin(turn),Math.cos(turn));
      turnDegrees = Math.round(normalized * 180 / Math.PI);
      if (Math.abs(normalized) > Math.PI * 0.8) instruction = "Turn back";
      else if (normalized > 0.35) instruction = "Turn right";
      else if (normalized < -0.35) instruction = "Turn left";
    }
    steps.push({ instruction, turnDegrees, distance: Math.round(distance(points[i-1], points[i]) * 10) / 10 });
  }
  return { start: points[0], destination, points, steps, tableId: targetTable.id, tableLabel: targetTable.label, seatId };
}
