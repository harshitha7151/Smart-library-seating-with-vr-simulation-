import { randomUUID } from "node:crypto";
import express from "express";
import { z } from "zod";

const floorNumberSchema = z.coerce.number().int().refine((number) => number === 3 || number === 4, "Only floors 3 and 4 are enabled.");
const coordinate = z.number().finite().min(-1000).max(1000);
const positionSchema = z.tuple([coordinate, coordinate]);
const dimensionsSchema = z.tuple([z.number().finite().min(0.2).max(20), z.number().finite().min(0.2).max(20)]);
const seatPositionSchema = z.object({ x: coordinate, z: coordinate, rotation: z.number().finite().min(-Math.PI * 2).max(Math.PI * 2) });
const rotationSchema = z.number().finite().min(-Math.PI * 2).max(Math.PI * 2);
const expectedVersionsSchema = z.record(z.string(), z.number().int().min(1)).optional();
const createTableSchema = z.object({
  label: z.string().trim().min(1).max(80),
  seatCount: z.number().int().min(1).max(32),
  position: positionSchema,
  dimensions: dimensionsSchema,
  rotation: rotationSchema.default(0),
  outdoor: z.boolean().default(false),
  seats: z.array(z.object({ number: z.number().int().min(1).max(100), position: seatPositionSchema })).min(1).max(32),
  expectedVersions: expectedVersionsSchema,
});
const patchTableSchema = z.object({
  label: z.string().trim().min(1).max(80).optional(),
  position: positionSchema.optional(),
  dimensions: dimensionsSchema.optional(),
  rotation: rotationSchema.optional(),
  outdoor: z.boolean().optional(),
  targetFloorNumber: z.coerce.number().int().refine((number) => number === 3 || number === 4).optional(),
  confirmed: z.boolean().optional(),
  expectedVersions: expectedVersionsSchema,
}).refine((value) => Object.keys(value).some((key) => !["expectedVersions", "confirmed"].includes(key)), "Submit at least one table change.");
const createSeatSchema = z.object({
  number: z.number().int().min(1).max(100).optional(),
  position: seatPositionSchema,
  expectedVersions: expectedVersionsSchema,
});
const batchSeatSchema = z.object({
  seats: z.array(z.object({ number: z.number().int().min(1).max(100), position: seatPositionSchema })).min(1).max(32),
  expectedVersions: expectedVersionsSchema,
});

export function rotatedOffset(x, z, angle) {
  return [Math.cos(angle) * x + Math.sin(angle) * z, -Math.sin(angle) * x + Math.cos(angle) * z];
}

function rotatedFootprint(dimensions, angle) {
  const [w, d] = dimensions;
  return [Math.abs(Math.cos(angle)) * w + Math.abs(Math.sin(angle)) * d,
    Math.abs(Math.sin(angle)) * w + Math.abs(Math.cos(angle)) * d];
}
const moveSeatSchema = z.object({
  tableId: z.string().trim().min(1).max(120).optional(),
  confirmed: z.boolean().optional(),
  number: z.number().int().min(1).max(100).optional(),
  position: seatPositionSchema.optional(),
  expectedVersions: expectedVersionsSchema,
}).refine((value) => value.tableId || value.number || value.position, "Submit a seat move or edit.");

function httpError(message, status = 400, code = "LAYOUT_REQUEST_INVALID") {
  return Object.assign(new Error(message), { status, code });
}

function assertPositionInFloor(layout, position, footprint = [0, 0]) {
  const zones = Array.isArray(layout?.zones) ? layout.zones : [];
  const [x, z] = position;
  const inside = zones.some((zone) =>
    x - footprint[0] >= zone.x - zone.w / 2
    && x + footprint[0] <= zone.x + zone.w / 2
    && z - footprint[1] >= zone.z - zone.d / 2
    && z + footprint[1] <= zone.z + zone.d / 2
  );
  if (!inside) throw httpError("That position is outside the floor's defined walkable layout zones.", 422, "LAYOUT_POSITION_OUTSIDE_FLOOR");
}

function versionFor(expectedVersions, floorNumber) {
  const value = expectedVersions?.[String(floorNumber)];
  if (!Number.isInteger(value)) throw httpError(`Reload floor ${floorNumber}; its current layout version is required.`, 428, "LAYOUT_VERSION_REQUIRED");
  return value;
}

async function lockFloors(client, floorNumbers, expectedVersions) {
  const unique = [...new Set(floorNumbers)].sort((a, b) => a - b);
  for (const floor of unique) await client.query("SELECT pg_advisory_xact_lock(hashtext('seatspace_layout_admin'), $1::integer)", [floor]);
  const result = await client.query(
    "SELECT floor_number, layout_version, layout FROM library_floors WHERE floor_number = ANY($1::smallint[]) ORDER BY floor_number FOR UPDATE",
    [unique],
  );
  if (result.rowCount !== unique.length) throw httpError("The selected floor is not available.", 404, "FLOOR_NOT_FOUND");
  const floors = new Map(result.rows.map((row) => [Number(row.floor_number), row]));
  for (const floor of unique) {
    const expected = versionFor(expectedVersions, floor);
    const actual = Number(floors.get(floor).layout_version);
    if (actual !== expected) throw httpError("The layout changed since you opened it. Reload the floor and review your edit.", 409, "LAYOUT_VERSION_CONFLICT");
  }
  return floors;
}

async function bumpVersions(client, floors, actorId, action, entityType, entityId, oldValues, newValues, auditFloorNumber = null) {
  const numbers = [...floors.keys()].sort((a, b) => a - b);
  const before = Object.fromEntries(numbers.map((number) => [number, Number(floors.get(number).layout_version)]));
  const result = await client.query(
    `UPDATE library_floors SET layout_version = layout_version + 1, updated_at = now()
     WHERE floor_number = ANY($1::smallint[]) RETURNING floor_number, layout_version`,
    [numbers],
  );
  const after = Object.fromEntries(result.rows.map((row) => [Number(row.floor_number), Number(row.layout_version)]));
  const primary = auditFloorNumber ?? numbers[0];
  const related = numbers.find((number) => number !== primary) ?? null;
  await client.query(
    `INSERT INTO layout_audit_events
      (actor_id, action, entity_type, entity_id, floor_number, related_floor_number, versions_before, versions_after, old_values, new_values)
     VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9::jsonb,$10::jsonb)`,
    [actorId, action, entityType, entityId, primary, related ?? null, JSON.stringify(before), JSON.stringify(after),
      oldValues == null ? null : JSON.stringify(oldValues), newValues == null ? null : JSON.stringify(newValues)],
  );
  return after;
}

async function hasFutureConfirmedBooking(client, seatOrTableId, isTable) {
  const query = isTable
    ? `SELECT EXISTS (SELECT 1 FROM bookings b JOIN seats s ON s.id=b.seat_id
       WHERE s.table_id=$1 AND b.status='confirmed' AND b.end_at>now()) AS exists`
    : `SELECT EXISTS (SELECT 1 FROM bookings b
       WHERE b.seat_id=$1 AND b.status='confirmed' AND b.end_at>now()) AS exists`;
  const result = await client.query(query, [seatOrTableId]);
  return result.rows[0].exists;
}

async function updateSeatCount(client, tableId) {
  await client.query("UPDATE library_tables SET seat_count=(SELECT count(*)::smallint FROM seats WHERE table_id=$1 AND is_active) WHERE id=$1", [tableId]);
}

export function registerLayoutAdminRoutes(app, { pool, withTransaction, requireUser, requireAdministrator }) {
  const router = express.Router();
  router.use(requireUser, requireAdministrator);

  router.get("/floors/:floorNumber", async (req, res, next) => {
    try {
      const floorNumber = floorNumberSchema.parse(req.params.floorNumber);
      const result = await pool.query(
        `SELECT f.floor_number AS "floorNumber", f.label, f.layout, f.layout_version AS "layoutVersion",
          COALESCE(jsonb_agg(jsonb_build_object(
            'id',t.id,'label',t.label,'seatCount',t.seat_count,'activeSeatCount',
              (SELECT count(*)::int FROM seats sa WHERE sa.table_id=t.id AND sa.is_active),
            'position',t.position,'dimensions',t.dimensions,'rotation',t.rotation,'outdoor',t.outdoor,'isActive',t.is_active,
            'seats',(SELECT COALESCE(jsonb_agg(jsonb_build_object('id',s.id,'number',s.seat_number,
              'position',s.position,'isActive',s.is_active,'bookingStatus',CASE
                WHEN EXISTS(SELECT 1 FROM seat_maintenance m WHERE m.seat_id=s.id AND m.start_at<=now() AND m.end_at>now()) THEN 'maintenance'
                WHEN EXISTS(SELECT 1 FROM bookings b WHERE b.seat_id=s.id AND b.status='confirmed' AND b.end_at>now()) THEN 'reserved'
                ELSE 'available' END) ORDER BY s.seat_number),'[]'::jsonb)
              FROM seats s WHERE s.table_id=t.id)
          ) ORDER BY t.id) FILTER (WHERE t.id IS NOT NULL),'[]'::jsonb) AS tables
         FROM library_floors f LEFT JOIN library_tables t ON t.floor_number=f.floor_number
         WHERE f.floor_number=$1 GROUP BY f.floor_number`,
        [floorNumber],
      );
      if (!result.rowCount) return res.status(404).json({ error: "That floor has not been configured." });
      return res.json(result.rows[0]);
    } catch (error) { return next(error); }
  });

  router.get("/audit", async (_req, res, next) => {
    try {
      const result = await pool.query(`SELECT e.id,e.action,e.entity_type AS "entityType",e.entity_id AS "entityId",
        e.floor_number AS "floorNumber",e.related_floor_number AS "relatedFloorNumber",e.occurred_at AS "occurredAt",
        u.display_name AS "actor",e.old_values AS "oldValues",e.new_values AS "newValues"
        FROM layout_audit_events e JOIN users u ON u.id=e.actor_id ORDER BY e.occurred_at DESC LIMIT 100`);
      return res.json({ events: result.rows });
    } catch (error) { return next(error); }
  });

  router.post("/floors/:floorNumber/tables", async (req, res, next) => {
    try {
      const floorNumber = floorNumberSchema.parse(req.params.floorNumber);
      const input = createTableSchema.parse(req.body);
      const positions = input.seats;
      if (positions.length !== input.seatCount || new Set(positions.map(({ number }) => number)).size !== positions.length) {
        throw httpError("Provide one unique seat number and position for each seat.");
      }
      const result = await withTransaction(async (client) => {
        const floors = await lockFloors(client, [floorNumber], input.expectedVersions);
        const duplicate = await client.query("SELECT 1 FROM library_tables WHERE floor_number=$1 AND lower(trim(label))=lower(trim($2))", [floorNumber,input.label]);
        if (duplicate.rowCount) throw httpError("A table with this label already exists on this floor. Choose another label.",409,"TABLE_LABEL_EXISTS");
        const half = rotatedFootprint(input.dimensions, input.rotation);
        assertPositionInFloor(floors.get(floorNumber).layout, input.position, half);
        const tableId = `F${floorNumber}-ADM-${randomUUID()}`;
        await client.query(
          `INSERT INTO library_tables (id,floor_number,label,seat_count,position,dimensions,outdoor,is_active,rotation)
           VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7,true,$8)`,
          [tableId, floorNumber, input.label, input.seatCount, JSON.stringify(input.position), JSON.stringify(input.dimensions), input.outdoor, input.rotation],
        );
        for (const seat of positions) {
          assertPositionInFloor(floors.get(floorNumber).layout, [seat.position.x, seat.position.z]);
          const id = `${tableId}-S${seat.number}`;
          await client.query(
            `INSERT INTO seats (id,table_id,seat_number,position,is_active) VALUES ($1,$2,$3,$4::jsonb,true)`,
            [id, tableId, seat.number, JSON.stringify(seat.position)],
          );
        }
        const versions = await bumpVersions(client, floors, req.user.id, "table.created", "table", tableId, null,
          { floorNumber, label: input.label, seatCount: input.seatCount, position: input.position, dimensions: input.dimensions, rotation: input.rotation, outdoor: input.outdoor, seatIds: positions.map(({ number }) => `${tableId}-S${number}`) });
        return { tableId, versions };
      });
      return res.status(201).json(result);
    } catch (error) { return next(error); }
  });

  router.patch("/tables/:tableId", async (req, res, next) => {
    try {
      const tableId = z.string().trim().min(1).max(120).parse(req.params.tableId);
      const input = patchTableSchema.parse(req.body);
      const result = await withTransaction(async (client) => {
        const preview = await client.query("SELECT floor_number FROM library_tables WHERE id=$1", [tableId]);
        if (!preview.rowCount) throw httpError("Table not found.", 404, "TABLE_NOT_FOUND");
        const sourceFloor = Number(preview.rows[0].floor_number);
        const targetFloor = input.targetFloorNumber ?? sourceFloor;
        if (targetFloor !== sourceFloor && !input.confirmed) throw httpError("Confirm the cross-floor move before saving.", 400, "CONFIRMATION_REQUIRED");
        const floors = await lockFloors(client, [sourceFloor, targetFloor], input.expectedVersions);
        const found = await client.query("SELECT * FROM library_tables WHERE id=$1 FOR UPDATE", [tableId]);
        const table = found.rows[0];
        if (!table || Number(table.floor_number) !== sourceFloor) throw httpError("The table's floor changed. Reload the layout before editing.", 409, "LAYOUT_VERSION_CONFLICT");
        if (!table.is_active) throw httpError("A deactivated table cannot be edited.", 409, "TABLE_INACTIVE");
        const oldPosition = table.position;
        const nextPosition = input.position ?? oldPosition;
        const nextDimensions = input.dimensions ?? table.dimensions;
        const nextRotation = input.rotation ?? Number(table.rotation);
        const deltaRotation = nextRotation - Number(table.rotation);
        assertPositionInFloor(floors.get(targetFloor).layout, nextPosition, rotatedFootprint(nextDimensions, nextRotation));
        const changedPosition = JSON.stringify(oldPosition) !== JSON.stringify(nextPosition);
        const changedFloor = sourceFloor !== targetFloor;
        const changedDimensions = JSON.stringify(table.dimensions) !== JSON.stringify(nextDimensions);
        const attachedSeats = await client.query("SELECT id,position FROM seats WHERE table_id=$1 ORDER BY id FOR UPDATE", [tableId]);
        if ((changedPosition || changedFloor || changedDimensions || deltaRotation !== 0) && await hasFutureConfirmedBooking(client, tableId, true)) {
          throw httpError("This table has a current or upcoming confirmed booking. Move it after those reservations end.", 409, "TABLE_HAS_BOOKINGS");
        }
        const oldValues = { floorNumber: sourceFloor, label: table.label, position: oldPosition, dimensions: table.dimensions, rotation: table.rotation, outdoor: table.outdoor };
        for (const seat of (changedPosition || changedFloor || deltaRotation !== 0 ? attachedSeats.rows : [])) {
          const [dx, dz] = rotatedOffset(Number(seat.position.x) - oldPosition[0], Number(seat.position.z) - oldPosition[1], deltaRotation);
          const rotation = Math.atan2(Math.sin(Number(seat.position.rotation) + deltaRotation), Math.cos(Number(seat.position.rotation) + deltaRotation));
          const position = { ...seat.position, x: nextPosition[0] + dx, z: nextPosition[1] + dz, rotation };
          assertPositionInFloor(floors.get(targetFloor).layout, [position.x, position.z]);
          await client.query("UPDATE seats SET position=$2::jsonb WHERE id=$1", [seat.id, JSON.stringify(position)]);
        }
        await client.query(
          `UPDATE library_tables SET floor_number=$2,label=$3,position=$4::jsonb,dimensions=$5::jsonb,outdoor=$6,rotation=$7 WHERE id=$1`,
          [tableId, targetFloor, input.label ?? table.label, JSON.stringify(nextPosition), JSON.stringify(nextDimensions), input.outdoor ?? table.outdoor, nextRotation],
        );
        const newValues = { floorNumber: targetFloor, label: input.label ?? table.label, position: nextPosition, dimensions: nextDimensions, rotation: nextRotation, outdoor: input.outdoor ?? table.outdoor };
        const versions = await bumpVersions(client, floors, req.user.id, changedFloor ? "table.moved_between_floors" : changedPosition ? "table.moved" : "table.updated", "table", tableId, oldValues, newValues, sourceFloor);
        return { tableId, floorNumber: targetFloor, versions };
      });
      return res.json(result);
    } catch (error) { return next(error); }
  });

  router.post("/tables/:tableId/seats", async (req, res, next) => {
    try {
      const tableId = z.string().trim().min(1).max(120).parse(req.params.tableId);
      const input = (req.body?.seats ? batchSeatSchema : createSeatSchema).parse(req.body);
      const result = await withTransaction(async (client) => {
        const preview = await client.query("SELECT floor_number FROM library_tables WHERE id=$1", [tableId]);
        if (!preview.rowCount) throw httpError("An active table must be selected.", 404, "TABLE_NOT_FOUND");
        const floorNumber = Number(preview.rows[0].floor_number);
        const floors = await lockFloors(client, [floorNumber], input.expectedVersions);
        const tableResult = await client.query("SELECT * FROM library_tables WHERE id=$1 FOR UPDATE", [tableId]);
        const table = tableResult.rows[0];
        if (!table || !table.is_active || Number(table.floor_number) !== floorNumber) throw httpError("The destination table changed. Reload this floor.", 409, "LAYOUT_VERSION_CONFLICT");
        const numberResult = await client.query("SELECT COALESCE(max(seat_number),0)::int+1 AS number FROM seats WHERE table_id=$1", [tableId]);
        const entries = input.seats ?? [{ number: input.number ?? numberResult.rows[0].number, position: input.position }];
        if (new Set(entries.map((seat) => seat.number)).size !== entries.length || entries.some((seat) => seat.number > 100))
          throw httpError("Seat numbers must be unique and between 1 and 100.");
        const created = [];
        for (const entry of entries) {
          assertPositionInFloor(floors.get(floorNumber).layout, [entry.position.x, entry.position.z]);
          const numberedId = `${tableId}-S${entry.number}`;
          const existingId = await client.query("SELECT 1 FROM seats WHERE id=$1", [numberedId]);
          // A moved seat keeps its ID even after leaving its original table.
          const seatId = existingId.rowCount ? `F${floorNumber}-ADM-${randomUUID()}-S${entry.number}` : numberedId;
          await client.query("INSERT INTO seats (id,table_id,seat_number,position,is_active) VALUES ($1,$2,$3,$4::jsonb,true)",
            [seatId, tableId, entry.number, JSON.stringify(entry.position)]);
          created.push({ seatId, number: entry.number, position: entry.position });
        }
        await updateSeatCount(client, tableId);
        const versions = await bumpVersions(client, floors, req.user.id, "seats.created", "table", tableId, null,
          { floorNumber, tableId, seats: created });
        return { seatId: created[0].seatId, seatNumber: created[0].number, seats: created, tableId, versions };
      });
      return res.status(201).json(result);
    } catch (error) { return next(error); }
  });

  router.patch("/seats/:seatId", async (req, res, next) => {
    try {
      const seatId = z.string().trim().min(1).max(120).parse(req.params.seatId);
      const input = moveSeatSchema.parse(req.body);
      const result = await withTransaction(async (client) => {
        const preview = await client.query(
          `SELECT s.table_id,t.floor_number FROM seats s JOIN library_tables t ON t.id=s.table_id WHERE s.id=$1`, [seatId]);
        if (!preview.rowCount) throw httpError("Active seat not found.", 404, "SEAT_NOT_FOUND");
        const sourceTableId = preview.rows[0].table_id;
        const targetTableId = input.tableId ?? sourceTableId;
        const targetPreview = targetTableId === sourceTableId ? { rows: [preview.rows[0]], rowCount: 1 }
          : await client.query("SELECT id,floor_number FROM library_tables WHERE id=$1", [targetTableId]);
        if (!targetPreview.rowCount) throw httpError("Choose an active destination table.", 404, "TARGET_TABLE_NOT_FOUND");
        const sourceFloor = Number(preview.rows[0].floor_number);
        const targetFloor = Number(targetPreview.rows[0].floor_number);
        if (targetFloor !== sourceFloor && !input.confirmed) throw httpError("Confirm the cross-floor move before saving.", 400, "CONFIRMATION_REQUIRED");
        const floors = await lockFloors(client, [sourceFloor, targetFloor], input.expectedVersions);
        const tableIds = [...new Set([sourceTableId, targetTableId])].sort();
        const lockedTables = new Map();
        for (const id of tableIds) {
          const locked = await client.query("SELECT * FROM library_tables WHERE id=$1 FOR UPDATE", [id]);
          if (!locked.rowCount || !locked.rows[0].is_active) throw httpError("Choose active source and destination tables.", 409, "TABLE_INACTIVE");
          lockedTables.set(id, locked.rows[0]);
        }
        if (Number(lockedTables.get(sourceTableId).floor_number) !== sourceFloor || Number(lockedTables.get(targetTableId).floor_number) !== targetFloor) {
          throw httpError("A table moved while this seat edit was being prepared. Reload the floor.", 409, "LAYOUT_VERSION_CONFLICT");
        }
        const seatResult = await client.query("SELECT * FROM seats WHERE id=$1 FOR UPDATE", [seatId]);
        const seat = seatResult.rows[0];
        if (!seat || !seat.is_active || seat.table_id !== sourceTableId) throw httpError("The seat changed. Reload the floor before editing.", 409, "LAYOUT_VERSION_CONFLICT");
        if (!seat.is_active) throw httpError("Active seat not found.", 404, "SEAT_NOT_FOUND");
        if (await hasFutureConfirmedBooking(client, seatId, false)) throw httpError("This seat has a current or upcoming confirmed booking. Move it after that reservation ends.", 409, "SEAT_HAS_BOOKINGS");
        const nextNumber = input.number ?? Number(seat.seat_number);
        const nextPosition = input.position ?? seat.position;
        assertPositionInFloor(floors.get(targetFloor).layout, [nextPosition.x, nextPosition.z]);
        const collision = await client.query("SELECT EXISTS(SELECT 1 FROM seats WHERE table_id=$1 AND seat_number=$2 AND id<>$3) AS exists", [targetTableId, nextNumber, seatId]);
        if (collision.rows[0].exists) throw httpError("That seat number is already used on the destination table. Choose another number.", 409, "SEAT_NUMBER_IN_USE");
        const oldValues = { tableId: sourceTableId, floorNumber: sourceFloor, seatNumber: Number(seat.seat_number), position: seat.position };
        await client.query("UPDATE seats SET table_id=$2,seat_number=$3,position=$4::jsonb WHERE id=$1", [seatId, targetTableId, nextNumber, JSON.stringify(nextPosition)]);
        await updateSeatCount(client, sourceTableId);
        if (targetTableId !== sourceTableId) await updateSeatCount(client, targetTableId);
        const versions = await bumpVersions(client, floors, req.user.id, sourceFloor !== targetFloor ? "seat.moved_between_floors" : targetTableId !== sourceTableId ? "seat.moved_between_tables" : "seat.updated", "seat", seatId, oldValues,
          { tableId: targetTableId, floorNumber: targetFloor, seatNumber: nextNumber, position: nextPosition }, sourceFloor);
        return { seatId, tableId: targetTableId, floorNumber: targetFloor, seatNumber: nextNumber, versions };
      });
      return res.json(result);
    } catch (error) { return next(error); }
  });

  router.post("/seats/:seatId/deactivate", async (req, res, next) => {
    try {
      const seatId = z.string().trim().min(1).max(120).parse(req.params.seatId);
      const input = z.object({ expectedVersions: expectedVersionsSchema, confirmed: z.literal(true) }).parse(req.body);
      const result = await withTransaction(async (client) => {
        const preview = await client.query("SELECT s.table_id,t.floor_number FROM seats s JOIN library_tables t ON t.id=s.table_id WHERE s.id=$1", [seatId]);
        if (!preview.rowCount) throw httpError("Active seat not found.", 404, "SEAT_NOT_FOUND");
        const tableId = preview.rows[0].table_id;
        const floorNumber = Number(preview.rows[0].floor_number);
        const floors = await lockFloors(client, [floorNumber], input.expectedVersions);
        const tableResult = await client.query("SELECT id,floor_number,is_active FROM library_tables WHERE id=$1 FOR UPDATE", [tableId]);
        if (!tableResult.rowCount || !tableResult.rows[0].is_active || Number(tableResult.rows[0].floor_number) !== floorNumber) throw httpError("The seat's table changed. Reload the floor.", 409, "LAYOUT_VERSION_CONFLICT");
        const found = await client.query("SELECT * FROM seats WHERE id=$1 FOR UPDATE", [seatId]);
        const seat = found.rows[0];
        if (!seat || !seat.is_active || seat.table_id !== tableId) throw httpError("Active seat not found.", 404, "SEAT_NOT_FOUND");
        if (await hasFutureConfirmedBooking(client, seatId, false)) throw httpError("This seat has a current or upcoming confirmed booking and cannot be deactivated.", 409, "SEAT_HAS_BOOKINGS");
        const oldValues = { seatId, tableId: seat.table_id, seatNumber: Number(seat.seat_number), position: seat.position, isActive: true };
        await client.query("UPDATE seats SET is_active=false WHERE id=$1", [seatId]);
        await updateSeatCount(client, tableId);
        const versions = await bumpVersions(client, floors, req.user.id, "seat.deactivated", "seat", seatId, oldValues, { ...oldValues, isActive: false });
        return { seatId, isActive: false, versions };
      });
      return res.json(result);
    } catch (error) { return next(error); }
  });

  router.post("/tables/:tableId/deactivate", async (req, res, next) => {
    try {
      const tableId = z.string().trim().min(1).max(120).parse(req.params.tableId);
      const input = z.object({ expectedVersions: expectedVersionsSchema, confirmed: z.literal(true) }).parse(req.body);
      const result = await withTransaction(async (client) => {
        const preview = await client.query("SELECT floor_number FROM library_tables WHERE id=$1", [tableId]);
        if (!preview.rowCount) throw httpError("Active table not found.", 404, "TABLE_NOT_FOUND");
        const floorNumber = Number(preview.rows[0].floor_number);
        const floors = await lockFloors(client, [floorNumber], input.expectedVersions);
        const found = await client.query("SELECT * FROM library_tables WHERE id=$1 FOR UPDATE", [tableId]);
        const table = found.rows[0];
        if (!table || !table.is_active || Number(table.floor_number) !== floorNumber) throw httpError("The table changed. Reload the floor.", 409, "LAYOUT_VERSION_CONFLICT");
        await client.query("SELECT id FROM seats WHERE table_id=$1 ORDER BY id FOR UPDATE", [tableId]);
        if (await hasFutureConfirmedBooking(client, tableId, true)) throw httpError("This table has a current or upcoming confirmed booking and cannot be deactivated.", 409, "TABLE_HAS_BOOKINGS");
        const oldValues = { tableId, floorNumber, label: table.label, position: table.position, isActive: true };
        await client.query("UPDATE library_tables SET is_active=false WHERE id=$1", [tableId]);
        await client.query("UPDATE seats SET is_active=false WHERE table_id=$1", [tableId]);
        await updateSeatCount(client, tableId);
        const versions = await bumpVersions(client, floors, req.user.id, "table.deactivated", "table", tableId, oldValues, { ...oldValues, isActive: false });
        return { tableId, isActive: false, versions };
      });
      return res.json(result);
    } catch (error) { return next(error); }
  });

  app.use("/api/admin/layout", router);
}
