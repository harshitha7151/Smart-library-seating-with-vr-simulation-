import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiRequest } from "./api";
import { tableDisplayLabel } from "./layoutLabels";
import "./AdminLayoutPage.css";
import AdminAssistant from "./AdminAssistant";

function activeSeatCount(table) {
  return table.seats.filter((seat) => seat.isActive).length;
}

function suggestSeats(table, count) {
  const [x, z] = table.position;
  const [halfW, halfD] = table.dimensions;
  return Array.from({ length: count }, (_, index) => {
    const eachSide = Math.ceil(count / 2);
    const slot = index % eachSide;
    const offsetX = -halfW + ((slot + 1) * (2 * halfW)) / (eachSide + 1);
    const isFarSide = index >= eachSide;
    return {
      number: index + 1,
      position: { x: x + offsetX, z: z + (isFarSide ? -halfD - 0.3 : halfD + 0.3), rotation: isFarSide ? Math.PI : 0 },
    };
  });
}

function planBounds(layout) {
  const zones = layout?.zones ?? [];
  if (!zones.length) return { minX: -12, minZ: -10, width: 24, height: 20 };
  const minX = Math.min(...zones.map((zone) => zone.x - zone.w / 2));
  const maxX = Math.max(...zones.map((zone) => zone.x + zone.w / 2));
  const minZ = Math.min(...zones.map((zone) => zone.z - zone.d / 2));
  const maxZ = Math.max(...zones.map((zone) => zone.z + zone.d / 2));
  return { minX, minZ, width: maxX - minX, height: maxZ - minZ };
}

function rotatedOffset(x, z, angle) {
  return [Math.cos(angle) * x + Math.sin(angle) * z, -Math.sin(angle) * x + Math.cos(angle) * z];
}

function rotatedFootprint(width, depth, angle) {
  return [Math.abs(Math.cos(angle)) * width + Math.abs(Math.sin(angle)) * depth,
    Math.abs(Math.sin(angle)) * width + Math.abs(Math.cos(angle)) * depth];
}

function planPoint(svg, event) {
  const matrix = svg.getScreenCTM();
  if (!matrix) return null;
  const point = svg.createSVGPoint();
  point.x = event.clientX;
  point.y = event.clientY;
  const mapped = point.matrixTransform(matrix.inverse());
  return [mapped.x, mapped.y];
}

function insideZone(layout, x, z, width = 0, depth = 0) {
  return (layout?.zones ?? []).some((zone) => x - width >= zone.x - zone.w / 2 && x + width <= zone.x + zone.w / 2
    && z - depth >= zone.z - zone.d / 2 && z + depth <= zone.z + zone.d / 2);
}

function rounded(value) { return Math.round(value * 100) / 100; }

export default function AdminLayoutPage({ onHome }) {
  const [floorNumber, setFloorNumber] = useState(3);
  const [snapshot, setSnapshot] = useState(null);
  const [selectedTableId, setSelectedTableId] = useState("");
  const [selectedSeatId, setSelectedSeatId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [tableForm, setTableForm] = useState(null);
  const [seatForm, setSeatForm] = useState(null);
  const [destinationSnapshot, setDestinationSnapshot] = useState(null);
  const [auditEvents, setAuditEvents] = useState(null);
  const [newTable, setNewTable] = useState({ label: "", seatCount: 4, x: 0, z: 0, width: 1.2, depth: 0.8, outdoor: false, placed: false });
  const [placingTable, setPlacingTable] = useState(false);
  const [flashId, setFlashId] = useState("");
  const [paletteGhost, setPaletteGhost] = useState(null);
  const planRef = useRef(null);
  const dragRef = useRef(null);
  const paletteRef = useRef(null);

  useEffect(() => {
    if (!flashId) return undefined;
    const timer = window.setTimeout(() => setFlashId(""), 3_000);
    return () => window.clearTimeout(timer);
  }, [flashId]);

  const loadFloor = useCallback(async (number = floorNumber, silent = false) => {
    if (!silent) setError("");
    try {
      const next = await apiRequest(`/api/admin/layout/floors/${number}`);
      setSnapshot((current) => current?.floorNumber === number && current.layoutVersion === next.layoutVersion ? current : next);
      setSelectedTableId((current) => next.tables.some((table) => table.id === current) ? current : "");
      setSelectedSeatId((current) => next.tables.some((table) => table.seats.some((seat) => seat.id === current)) ? current : "");
      setError("");
      return next;
    } catch (requestError) {
      setError(requestError.message);
      throw requestError;
    }
  }, [floorNumber]);

  useEffect(() => {
    loadFloor(floorNumber, true).catch(() => {});
    const timer = window.setInterval(() => loadFloor(floorNumber, true).catch(() => {}), 15_000);
    const onFocus = () => loadFloor(floorNumber, true).catch(() => {});
    window.addEventListener("focus", onFocus);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", onFocus); };
  }, [floorNumber, loadFloor]);

  const destinationFloor = seatForm?.destinationFloor;
  useEffect(() => {
    let active = true;
    setDestinationSnapshot(null);
    if (destinationFloor && destinationFloor !== floorNumber) {
      apiRequest(`/api/admin/layout/floors/${destinationFloor}`)
        .then((next) => { if (active) setDestinationSnapshot(next); })
        .catch((failure) => { if (active) setError(failure.message); });
    }
    return () => { active = false; };
  }, [destinationFloor, floorNumber]);

  const bounds = useMemo(() => planBounds(snapshot?.layout), [snapshot]);
  const selectedTable = snapshot?.tables.find((table) => table.id === selectedTableId) ?? null;
  const selectedSeat = snapshot?.tables.flatMap((table) => table.seats.map((seat) => ({ ...seat, table }))).find((seat) => seat.id === selectedSeatId) ?? null;
  const tableDraftChanged = Boolean(selectedTable && tableForm && (
    Number(tableForm.x) !== Number(selectedTable.position[0]) || Number(tableForm.z) !== Number(selectedTable.position[1])
    || Number(tableForm.width) !== Number(selectedTable.dimensions[0]) || Number(tableForm.depth) !== Number(selectedTable.dimensions[1])
    || Number(tableForm.rotation) !== Number(selectedTable.rotation || 0) || tableForm.label !== selectedTable.label
    || tableForm.outdoor !== selectedTable.outdoor || Number(tableForm.targetFloorNumber) !== floorNumber));
  const seatDraftChanged = Boolean(selectedSeat && seatForm && (
    Number(seatForm.x) !== Number(selectedSeat.position.x) || Number(seatForm.z) !== Number(selectedSeat.position.z)
    || Number(seatForm.rotation) !== Number(selectedSeat.position.rotation) || Number(seatForm.number) !== selectedSeat.number
    || seatForm.tableId !== selectedSeat.table.id || Number(seatForm.destinationFloor) !== floorNumber));
  const tableDraftFits = !tableForm || !selectedTable || Number(tableForm.targetFloorNumber) !== floorNumber || (() => {
    const x = Number(tableForm.x); const z = Number(tableForm.z);
    const delta = Number(tableForm.rotation) - Number(selectedTable.rotation || 0);
    const [width, depth] = rotatedFootprint(Number(tableForm.width), Number(tableForm.depth), Number(tableForm.rotation));
    return insideZone(snapshot?.layout, x, z, width, depth) && selectedTable.seats.every((seat) => {
      const [dx, dz] = rotatedOffset(Number(seat.position.x) - Number(selectedTable.position[0]),
        Number(seat.position.z) - Number(selectedTable.position[1]), delta);
      return insideZone(snapshot?.layout, x + dx, z + dz);
    });
  })();
  const seatDraftFits = !seatForm || !selectedSeat || Number(seatForm.destinationFloor) !== floorNumber
    || insideZone(snapshot?.layout, Number(seatForm.x), Number(seatForm.z));
  const newSeatFits = !seatForm || Boolean(selectedSeat) || !selectedTable || Array.from({ length: Math.max(0, Math.min(32, Number(seatForm.count || 1))) }, (_, index) =>
    insideZone(snapshot?.layout, Number(seatForm.x) + index * 0.55 * Math.cos(Number(selectedTable.rotation || 0)),
      Number(seatForm.z) - index * 0.55 * Math.sin(Number(selectedTable.rotation || 0)))).every(Boolean);
  const newTableSeats = newTable.placed ? suggestSeats({ position: [Number(newTable.x), Number(newTable.z)],
    dimensions: [Number(newTable.width), Number(newTable.depth)] }, Math.max(0, Math.min(32, Number(newTable.seatCount) || 0))) : [];
  const [newHalfWidth, newHalfDepth] = rotatedFootprint(Number(newTable.width), Number(newTable.depth), 0);
  const newTableFits = newTable.placed && insideZone(snapshot?.layout, Number(newTable.x), Number(newTable.z), newHalfWidth, newHalfDepth)
    && newTableSeats.every((seat) => insideZone(snapshot?.layout, seat.position.x, seat.position.z));

  function selectFloor(number) {
    dragRef.current = null;
    setFloorNumber(number);
    setSnapshot(null);
    setSelectedTableId("");
    setSelectedSeatId("");
    setTableForm(null);
    setSeatForm(null);
    setPlacingTable(false);
    setNewTable((current) => ({ ...current, placed: false }));
  }

  function startNewTable() {
    setSelectedTableId(""); setSelectedSeatId(""); setTableForm(null); setSeatForm(null);
    setPlacingTable(true); setError(""); setNotice("Click an open area on the map to place the new table, then save it.");
  }

  function dropFurniture(kind, event) {
    const svg = planRef.current;
    if (!svg || !snapshot) return;
    const rect = svg.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) return;
    const point = planPoint(svg, event);
    if (!point || !insideZone(snapshot.layout, ...point)) { setError("Drop furniture inside a floor area."); return; }
    const [x, z] = point.map(rounded);
    if (kind === "table") {
      startNewTable();
      setNewTable(current => ({ ...current, x, z, placed: true }));
      setNotice("Table preview placed. Review its details before saving.");
    } else {
      const tables = snapshot.tables.filter(table => table.isActive);
      if (!tables.length) { setError("Add a table before adding a chair."); return; }
      const table = tables.reduce((a, b) => Math.hypot(a.position[0]-x,a.position[1]-z) < Math.hypot(b.position[0]-x,b.position[1]-z) ? a : b);
      setSelectedTableId(table.id); setSelectedSeatId(""); setTableForm(null); setPlacingTable(false);
      setSeatForm({ number: Math.max(0, ...table.seats.map(s => s.number)) + 1, x, z, rotation: 0, count: 1 });
      setError(""); setNotice("Chair preview placed. Review the assigned table before saving.");
    }
  }

  function beginDrag(event, kind, item, table) {
    if (event.button !== 0 || !item.isActive || !table.isActive) return;
    event.stopPropagation();
    const start = planPoint(planRef.current, event);
    if (!start) return;
    const same = kind === "table" ? selectedTableId === item.id && tableForm && !selectedSeatId
      : selectedSeatId === item.id && seatForm;
    if (!same) { if (kind === "table") selectTable(table); else selectSeat(item, table); }
    setPlacingTable(false);
    const origin = kind === "table"
      ? (same ? [Number(tableForm.x), Number(tableForm.z)] : table.position)
      : (same ? [Number(seatForm.x), Number(seatForm.z)] : [item.position.x, item.position.z]);
    dragRef.current = { kind, id: item.id, start, origin };
    planRef.current.setPointerCapture(event.pointerId);
  }

  function moveDrag(event) {
    const drag = dragRef.current;
    if (!drag) return;
    const point = planPoint(planRef.current, event);
    if (!point) return;
    const x = rounded(drag.origin[0] + point[0] - drag.start[0]);
    const z = rounded(drag.origin[1] + point[1] - drag.start[1]);
    if (drag.kind === "table") setTableForm((current) => current ? { ...current, x, z } : current);
    else setSeatForm((current) => current ? { ...current, x, z } : current);
  }

  function endDrag(event) {
    if (!dragRef.current) return;
    dragRef.current = null;
    if (planRef.current?.hasPointerCapture(event.pointerId)) planRef.current.releasePointerCapture(event.pointerId);
  }

  function placeTable(event) {
    if (!placingTable || dragRef.current || !snapshot) return;
    const point = planPoint(planRef.current, event);
    if (!point) return;
    setNewTable((current) => ({ ...current, x: rounded(point[0]), z: rounded(point[1]), placed: true }));
    setNotice("Table preview placed. Enter its label and seats, then save to publish it.");
  }

  async function runAction(action, successText) {
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await action();
      setNotice(successText);
      await loadFloor(floorNumber, true);
      return result;
    } catch (actionError) {
      setError(actionError.message);
      if (actionError.code === "LAYOUT_VERSION_CONFLICT") await loadFloor(floorNumber, true).catch(() => {});
      return null;
    } finally { setBusy(false); }
  }

  async function saveTable(event) {
    event?.preventDefault();
    if (!selectedTable || !tableForm) return;
    if (!tableDraftFits) return setError("The table or an attached chair would be outside the selected floor area.");
    const target = Number(tableForm.targetFloorNumber);
    if (target !== floorNumber && !window.confirm(`Move ${tableDisplayLabel(selectedTable)} and all its seats from Floor ${floorNumber} to Floor ${target}? Existing current or upcoming bookings will block this move.`)) return;
    const expectedVersions = { [String(floorNumber)]: Number(snapshot.layoutVersion) };
    if (target !== floorNumber) {
      const targetSnapshot = await apiRequest(`/api/admin/layout/floors/${target}`);
      expectedVersions[String(target)] = Number(targetSnapshot.layoutVersion);
    }
    const result = await runAction(() => apiRequest(`/api/admin/layout/tables/${encodeURIComponent(selectedTable.id)}`, {
      method: "PATCH",
      body: JSON.stringify({ label: tableForm.label, position: [Number(tableForm.x), Number(tableForm.z)],
        dimensions: [Number(tableForm.width), Number(tableForm.depth)], rotation: Number(tableForm.rotation), outdoor: tableForm.outdoor,
        targetFloorNumber: target, confirmed: target !== floorNumber, expectedVersions }),
    }), target === floorNumber ? "Table changes saved." : "Table moved. Both floor versions were updated.");
    if (result) setFlashId(selectedTable.id);
    if (result && target !== floorNumber) {
      selectFloor(target); setSelectedTableId(selectedTable.id);
      setTableForm({ ...tableForm, targetFloorNumber: target });
    }
  }

  async function addTable(event) {
    event.preventDefault();
    if (!snapshot) return;
    const seatCount = Number(newTable.seatCount);
    const halfDimensions = [Number(newTable.width), Number(newTable.depth)];
    const draft = { position: [Number(newTable.x), Number(newTable.z)], dimensions: halfDimensions };
    const seats = suggestSeats(draft, seatCount);
    if (!newTableFits) return setError("Place the table and all its chairs inside a floor area before saving.");
    const result = await runAction(() => apiRequest(`/api/admin/layout/floors/${floorNumber}/tables`, {
      method: "POST",
      body: JSON.stringify({ label: newTable.label, seatCount, position: draft.position, dimensions: halfDimensions,
        outdoor: newTable.outdoor, seats, expectedVersions: { [String(floorNumber)]: Number(snapshot.layoutVersion) } }),
    }), "Table added. Review its suggested chair positions on the floor plan.");
    if (result) {
      setPlacingTable(false);
      setSelectedTableId(result.tableId);
      setTableForm({ label: newTable.label, x: Number(newTable.x), z: Number(newTable.z), width: Number(newTable.width),
        depth: Number(newTable.depth), rotation: 0, outdoor: newTable.outdoor, targetFloorNumber: floorNumber });
      setFlashId(result.tableId);
      setNewTable({ label: "", seatCount: 4, x: 0, z: 0, width: 1.2, depth: 0.8, outdoor: false, placed: false });
    }
  }

  async function addSeat(event) {
    event.preventDefault();
    if (!selectedTable || !seatForm || !snapshot) return;
    if (!newSeatFits) return setError("Place every new chair inside a floor area before saving.");
    const first = Number(seatForm.number);
    const last = first + Number(seatForm.count || 1) - 1;
    if (last > 100) return setError("Seat numbers cannot exceed 100.");
    const used = selectedTable.seats.find(s => s.number >= first && s.number <= last);
    if (used) return setError("Seat S" + used.number + " already exists at this table. Choose a free number.");
    const angle = Number(selectedTable.rotation || 0);
    const seats = Array.from({ length: Number(seatForm.count || 1) }, (_, index) => ({ number: Number(seatForm.number) + index,
      position: { x: Number(seatForm.x) + index * 0.55 * Math.cos(angle),
        z: Number(seatForm.z) - index * 0.55 * Math.sin(angle), rotation: Number(seatForm.rotation) } }));
    const result = await runAction(() => apiRequest(`/api/admin/layout/tables/${encodeURIComponent(selectedTable.id)}/seats`, {
      method: "POST", body: JSON.stringify({ seats,
        expectedVersions: { [String(floorNumber)]: Number(snapshot.layoutVersion) } }),
    }), "Seats added. Review their positions on the map.");
    if (result) {
      setSeatForm({ tableId: selectedTable.id, destinationFloor: floorNumber, number: result.seatNumber,
        x: seats[0].position.x, z: seats[0].position.z, rotation: seats[0].position.rotation });
      setSelectedSeatId(result.seatId);
      setFlashId(result.seatId);
    }
  }

  async function saveSeat(event) {
    event?.preventDefault();
    if (!selectedSeat || !seatForm || !snapshot) return;
    if (!seatDraftFits) return setError("Place the chair inside a floor area before saving.");
    const targetFloor = seatForm.destinationFloor || floorNumber;
    const targetSnapshot = targetFloor === floorNumber ? snapshot : destinationSnapshot;
    const destination = targetSnapshot?.tables.find((table) => table.id === seatForm.tableId && table.isActive);
    if (!destination) return setError("Choose an active destination table.");
    if (destination.id !== selectedSeat.table.id && !window.confirm(`Move ${selectedSeat.id} to ${tableDisplayLabel(destination)} on floor ${targetFloor}? Its ID and history will remain unchanged.`)) return;
    const expectedVersions = { [String(floorNumber)]: Number(snapshot.layoutVersion), [String(targetFloor)]: Number(targetSnapshot.layoutVersion) };
    const result = await runAction(() => apiRequest(`/api/admin/layout/seats/${encodeURIComponent(selectedSeat.id)}`, {
      method: "PATCH", body: JSON.stringify({ tableId: destination.id, number: Number(seatForm.number), confirmed: destination.id !== selectedSeat.table.id,
        position: { x: Number(seatForm.x), z: Number(seatForm.z), rotation: Number(seatForm.rotation) },
        expectedVersions }),
    }), "Seat changes saved.");
    if (result) {
      if (targetFloor !== floorNumber) {
        selectFloor(targetFloor); setSelectedTableId(destination.id);
        setSeatForm({ ...seatForm, destinationFloor: targetFloor });
      }
      setSelectedSeatId(selectedSeat.id);
      setFlashId(selectedSeat.id);
    }
  }

  async function deactivateSeat() {
    if (!selectedSeat || !window.confirm(`Deactivate ${selectedSeat.id}? The seat record and booking history will be retained. Current or upcoming confirmed bookings block this action.`)) return;
    await runAction(() => apiRequest(`/api/admin/layout/seats/${encodeURIComponent(selectedSeat.id)}/deactivate`, {
      method: "POST", body: JSON.stringify({ confirmed: true, expectedVersions: { [String(floorNumber)]: Number(snapshot.layoutVersion) } }),
    }), "Seat deactivated; its record and history were retained.");
  }

  async function deactivateTable() {
    if (!selectedTable || !window.confirm(`Deactivate ${tableDisplayLabel(selectedTable)} and its seats? Records and history will be retained. Current or upcoming confirmed bookings block this action.`)) return;
    await runAction(() => apiRequest(`/api/admin/layout/tables/${encodeURIComponent(selectedTable.id)}/deactivate`, {
      method: "POST", body: JSON.stringify({ confirmed: true, expectedVersions: { [String(floorNumber)]: Number(snapshot.layoutVersion) } }),
    }), "Table and seats deactivated; records and history were retained.");
  }

  function selectTable(table) {
    setSelectedTableId(table.id); setSelectedSeatId(""); setSeatForm(null);
    setPlacingTable(false);
    setTableForm({ label: table.label, x: table.position[0], z: table.position[1], width: table.dimensions[0], depth: table.dimensions[1], rotation: table.rotation || 0, outdoor: table.outdoor, targetFloorNumber: floorNumber });
  }

  function selectSeat(seat, table) {
    setSelectedTableId(table.id); setSelectedSeatId(seat.id); setTableForm(null);
    setPlacingTable(false);
    setSeatForm({ tableId: table.id, destinationFloor: floorNumber, number: seat.number, x: seat.position.x, z: seat.position.z, rotation: seat.position.rotation });
  }

  function changeDestinationTable(tableId) {
    const targetSnapshot = (seatForm.destinationFloor || floorNumber) === floorNumber ? snapshot : destinationSnapshot;
    const target = targetSnapshot?.tables.find((table) => table.id === tableId);
    if (!target || !selectedSeat) return;
    const [sourceX, sourceZ] = selectedSeat.table.position;
    setSeatForm({ ...seatForm, tableId, x: target.position[0] + selectedSeat.position.x - sourceX,
      z: target.position[1] + selectedSeat.position.z - sourceZ });
  }

  return (
    <main className="admin-layout-page">
      <header className="alp-header">
        <div><p className="alp-eyebrow">SEATSPACE ADMINISTRATION</p><h1>Library layout</h1><p>Edits are versioned and saved to PostgreSQL. Existing seat IDs and booking history are retained.</p></div>
        <button className="alp-secondary" onClick={onHome}>Back to SeatSpace</button>
      </header>
      <div className="alp-toolbar">
        <div className="alp-floor-tabs" aria-label="Choose a floor">
          {[3, 4].map((floor) => <button key={floor} className={floorNumber === floor ? "active" : ""} aria-pressed={floorNumber === floor} onClick={() => selectFloor(floor)}>{floor === 3 ? "3rd Floor" : "4th Floor"}</button>)}
        </div>
        <span className="alp-version">{snapshot ? `Layout version ${snapshot.layoutVersion}` : "Loading layout…"}</span>
        <button className="alp-secondary" disabled={busy} onClick={() => loadFloor(floorNumber)}>Refresh</button>
        <button className="alp-secondary" onClick={async () => {
          try { setAuditEvents((await apiRequest("/api/admin/layout/audit")).events); }
          catch (failure) { setError(failure.message); }
        }}>View change history</button>
      </div>
      {auditEvents && <section className="alp-section"><h2>Layout change history</h2>
        <button className="alp-secondary" onClick={() => setAuditEvents(null)}>Close history</button>
        {auditEvents.length === 0 && <p>No layout changes recorded.</p>}
        {auditEvents.map((event) => <details key={event.id}><summary>{new Date(event.occurredAt).toLocaleString()} · {event.actor} · {event.action} · {event.entityId}</summary>
          <pre>{JSON.stringify({ before: event.oldValues, after: event.newValues }, null, 2)}</pre></details>)}
      </section>}
      {error && <div className="alp-message error" role="alert">{error}</div>}
      {notice && <div className="alp-message success" role="status">{notice}</div>}
      <AdminAssistant onChanged={() => loadFloor(floorNumber, true).catch(() => {})} />
      {!snapshot ? <div className="alp-loading" role="status">Loading the database-backed floor plan…</div> : (
        <div className="alp-workspace">
          <section className="alp-plan-card" aria-label={`${snapshot.label} layout editor`}>
            <div className="alp-plan-heading"><div><h2>{snapshot.label}</h2><p>Drag a table or blue chair to preview its position. Save to show the change to students.</p></div><span>{snapshot.tables.filter((table) => table.isActive).length} active tables · {snapshot.tables.reduce((total, table) => total + activeSeatCount(table), 0)} active seats</span></div>
            {floorNumber === 4 && <p className="alp-label-key">Layout codes: U = upper study · O = open area · R = round table · T = side table · P = perimeter seats. These are map identifiers, not verified physical signs.</p>}
            <div className="alp-plan-actions">
              {["table", "chair"].map(kind => <button key={kind} type="button" className="alp-secondary alp-palette-item"
                onPointerDown={event => {
                  if (event.button !== 0) return;
                  event.currentTarget.setPointerCapture(event.pointerId);
                  paletteRef.current = { x: event.clientX, y: event.clientY };
                }}
                onPointerMove={event => {
                  if (paletteRef.current) setPaletteGhost({ kind, x: event.clientX, y: event.clientY });
                }}
                onPointerCancel={() => { paletteRef.current = null; setPaletteGhost(null); }}
                onLostPointerCapture={() => { paletteRef.current = null; setPaletteGhost(null); }}
                onPointerUp={event => {
                  if (!paletteRef.current) return;
                  const moved = Math.hypot(event.clientX-paletteRef.current.x,event.clientY-paletteRef.current.y) > 5;
                  paletteRef.current = null; setPaletteGhost(null);
                  if (moved) dropFurniture(kind, event);
                  else if (kind === "table") startNewTable();
                  else setNotice("Select a table and choose Add seat, or drag the chair onto the plan.");
                }}
                onClick={event => {
                  if (event.detail === 0) {
                    if (kind === "table") startNewTable();
                    else setNotice("Select a table and choose Add seat, or drag the chair onto the plan.");
                  }
                }}> {kind === "table" ? "▰ Place table" : "● Place chair"} </button>)}
              {paletteGhost && <span aria-hidden="true" className={`alp-ghost ${paletteGhost.kind}`} style={{left:paletteGhost.x,top:paletteGhost.y}} />}
              {tableDraftChanged && <><span role="status">{tableDraftFits ? "Unsaved table preview" : "Table or chair is outside a floor area"}</span><button type="button" className="alp-primary" disabled={busy || !tableDraftFits} onClick={() => saveTable()}>Save table position</button><button type="button" className="alp-secondary" onClick={() => selectTable(selectedTable)}>Undo preview</button></>}
              {seatDraftChanged && <><span role="status">{seatDraftFits ? "Unsaved seat preview" : "Seat is outside a floor area"}</span><button type="button" className="alp-primary" disabled={busy || !seatDraftFits} onClick={() => saveSeat()}>Save seat position</button><button type="button" className="alp-secondary" onClick={() => selectSeat(selectedSeat, selectedSeat.table)}>Undo preview</button></>}
              {placingTable && <span role="status">Click the floor plan to place a new table.</span>}
            </div>
            <svg ref={planRef} className={`alp-plan ${placingTable ? "placing" : ""}`} viewBox={`${bounds.minX} ${bounds.minZ} ${bounds.width} ${bounds.height}`} role="img" aria-label={`${snapshot.label} floor plan with selectable tables and seats`} onPointerDown={placeTable} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag}>
              {(snapshot.layout.zones ?? []).map((zone) => <rect key={zone.id} x={zone.x-zone.w/2} y={zone.z-zone.d/2} width={zone.w} height={zone.d} fill={zone.color || "#f6f0df"} stroke="#a7b0b9" strokeWidth="0.04" />)}
              {(snapshot.layout.walls ?? []).map((wall, index) => <line key={`wall-${index}`} x1={wall.x1} y1={wall.z1} x2={wall.x2} y2={wall.z2} stroke="#18212b" strokeWidth="0.22" strokeLinecap="square" />)}
              {snapshot.tables.map((table) => {
                const tableSelected = selectedTableId === table.id;
                const draft = tableSelected && tableForm && !selectedSeatId && Number(tableForm.targetFloorNumber) === floorNumber ? tableForm : null;
                const [x, z] = draft ? [Number(draft.x), Number(draft.z)] : table.position;
                const [halfW, halfD] = draft ? [Number(draft.width), Number(draft.depth)] : table.dimensions;
                const rotation = draft ? Number(draft.rotation) : Number(table.rotation || 0);
                const deltaRotation = rotation - Number(table.rotation || 0);
                return <g key={table.id} className={`alp-table ${table.isActive ? "" : "inactive"} ${flashId === table.id ? "flashed" : ""}`} onPointerDown={(event) => beginDrag(event, "table", table, table)} onKeyDown={(event) => { if (table.isActive && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); selectTable(table); } }} role="button" tabIndex={table.isActive ? 0 : -1} aria-disabled={!table.isActive} aria-label={`${tableDisplayLabel(table)}, ${activeSeatCount(table)} active seats`}>
                  <title>{tableDisplayLabel(table)} · {table.id}</title>
                  <rect transform={`rotate(${-rotation * 180 / Math.PI} ${x} ${z})`} x={x-halfW} y={z-halfD} width={Math.max(halfW*2,0.45)} height={Math.max(halfD*2,0.35)} rx="0.08" fill={tableSelected ? "#75b8a1" : table.isActive ? "#bb8a56" : "#8f969c"} stroke={tableSelected ? "#0f5947" : "#593c25"} strokeWidth={tableSelected ? "0.10" : "0.045"} strokeDasharray={table.isActive ? undefined : "0.16 0.1"} />
                  <text x={x} y={z} textAnchor="middle" dominantBaseline="middle">{tableDisplayLabel({ ...table, label: draft?.label ?? table.label }, true)}</text>
                  {table.seats.map((seat) => {
                    const [dx, dz] = draft ? rotatedOffset(Number(seat.position.x) - Number(table.position[0]), Number(seat.position.z) - Number(table.position[1]), deltaRotation) : [0, 0];
                    const seatDraft = selectedSeatId === seat.id && seatForm && Number(seatForm.destinationFloor) === floorNumber ? seatForm : null;
                    const sx = seatDraft ? Number(seatDraft.x) : draft ? x + dx : seat.position.x;
                    const sz = seatDraft ? Number(seatDraft.z) : draft ? z + dz : seat.position.z;
                    return <g key={seat.id}>
                      <circle className={`alp-seat ${seat.isActive ? "" : "inactive"} ${selectedSeatId === seat.id ? "selected" : ""} ${flashId === seat.id ? "flashed" : ""}`} cx={sx} cy={sz} r="0.15" fill={seat.isActive ? "#196dc2" : "#9aa3ad"} stroke={selectedSeatId === seat.id ? "#f4ba3e" : "#ffffff"} strokeWidth="0.055" onPointerDown={(event) => beginDrag(event, "seat", seat, table)} role="button" tabIndex={seat.isActive ? 0 : -1} aria-label={`${tableDisplayLabel(table)} seat S${seat.number} ${seat.bookingStatus}, ${seat.id}`} onKeyDown={(event) => { if (seat.isActive && (event.key === "Enter" || event.key === " ")) { event.stopPropagation(); event.preventDefault(); selectSeat(seat, table); } }}><title>{tableDisplayLabel(table)} · S{seat.number} · {seat.id}</title></circle>
                      {floorNumber === 4 && <text className="alp-seat-number" x={sx} y={sz} textAnchor="middle" dominantBaseline="central">{seat.number}</text>}
                    </g>;
                  })}
                </g>;
              })}
              {newTable.placed && !selectedTable && !selectedSeat && <g className={`alp-new-table ${newTableFits ? "" : "invalid"}`} pointerEvents="none" aria-hidden="true">
                <rect x={Number(newTable.x)-Number(newTable.width)} y={Number(newTable.z)-Number(newTable.depth)} width={Number(newTable.width)*2} height={Number(newTable.depth)*2} rx="0.08" />
                <text x={Number(newTable.x)} y={Number(newTable.z)} textAnchor="middle" dominantBaseline="middle">{newTable.label || "NEW"}</text>
                {newTableSeats.map((seat) => <circle key={seat.number} cx={seat.position.x} cy={seat.position.z} r="0.14" />)}
              </g>}
              {seatForm && !selectedSeat && selectedTable && <g className="alp-new-seat" pointerEvents="none" aria-hidden="true">
                {Array.from({ length: Math.max(0, Math.min(32, Number(seatForm.count || 1))) }, (_, index) => <circle key={index}
                  cx={Number(seatForm.x) + index * 0.55 * Math.cos(Number(selectedTable.rotation || 0))}
                  cy={Number(seatForm.z) - index * 0.55 * Math.sin(Number(selectedTable.rotation || 0))} r="0.16" />)}
              </g>}
            </svg>
            {newTable.placed && !newTableFits && <p className="alp-placement-warning" role="alert">Move the preview so the table and all chairs fit inside a floor area.</p>}
          </section>
          <aside className="alp-side-panel">
            {selectedTable && tableForm && (
              <section className="alp-section"><p className="alp-eyebrow">TABLE · {selectedTable.id}</p><h2>Edit table</h2>
                <form onSubmit={saveTable} className="alp-form">
                  <label>Label<input value={tableForm.label} onChange={(event) => setTableForm({ ...tableForm, label: event.target.value })} required maxLength="80" /></label>
                  <div className="alp-grid2"><label>Center X<input type="number" step="0.01" value={tableForm.x} onChange={(event) => setTableForm({ ...tableForm, x: event.target.value })} required /></label><label>Center Z<input type="number" step="0.01" value={tableForm.z} onChange={(event) => setTableForm({ ...tableForm, z: event.target.value })} required /></label></div>
                  <div className="alp-grid2"><label>Half-width<input type="number" step="0.01" min="0.2" value={tableForm.width} onChange={(event) => setTableForm({ ...tableForm, width: event.target.value })} required /></label><label>Half-depth<input type="number" step="0.01" min="0.2" value={tableForm.depth} onChange={(event) => setTableForm({ ...tableForm, depth: event.target.value })} required /></label></div>
                  <label>Table rotation (radians)<input type="number" min={-2*Math.PI} max={2*Math.PI} step="any" value={tableForm.rotation} onChange={(event) => setTableForm({ ...tableForm, rotation: event.target.value })} required /></label>
                  <label>Move to floor<select value={tableForm.targetFloorNumber} onChange={(event) => setTableForm({ ...tableForm, targetFloorNumber: Number(event.target.value) })}><option value="3">3rd Floor</option><option value="4">4th Floor</option></select></label>
                  <label className="alp-check"><input type="checkbox" checked={tableForm.outdoor} onChange={(event) => setTableForm({ ...tableForm, outdoor: event.target.checked })} /> Outdoor table</label>
                  <p className="alp-hint">Moving or rotating the table also moves its seats. Current or upcoming bookings block a move.</p>
                  <button className="alp-primary" disabled={busy}>Save table</button>
                </form>
                <div className="alp-row-actions"><button className="alp-secondary" onClick={() => { setSeatForm({ number: Math.max(0,...selectedTable.seats.map((seat) => seat.number))+1, x: selectedTable.position[0], z: selectedTable.position[1]+selectedTable.dimensions[1]+0.3, rotation: 0 }); setSelectedSeatId(""); }}>Add seat</button><button className="alp-danger" disabled={busy} onClick={deactivateTable}>Deactivate table</button></div>
                <h3>Seats</h3><div className="alp-seat-list">{selectedTable.seats.map((seat) => <button key={seat.id} className={selectedSeatId === seat.id ? "selected" : ""} onClick={() => selectSeat(seat, selectedTable)}><span>{`S${seat.number}`}</span><small>{seat.isActive ? seat.bookingStatus : "Inactive"} · {seat.id}</small></button>)}</div>
              </section>
            )}
            {selectedSeat && seatForm && (
              <section className="alp-section"><p className="alp-eyebrow">SEAT · {selectedSeat.id}</p><h2>Edit seat</h2><p className="alp-hint">Seat ID stays the same when you move it. Current/upcoming bookings prevent a move or deactivation.</p>
                <form onSubmit={saveSeat} className="alp-form">
                  <label>Destination floor<select value={seatForm.destinationFloor || floorNumber} onChange={(event) => setSeatForm({ ...seatForm, destinationFloor: Number(event.target.value), tableId: "" })}><option value={3}>3rd Floor</option><option value={4}>4th Floor</option></select></label>
                  <label>Destination table<select required value={seatForm.tableId} onChange={(event) => changeDestinationTable(event.target.value)}><option value="">Choose a table</option>{((seatForm.destinationFloor || floorNumber) === floorNumber ? snapshot : destinationSnapshot)?.tables.filter((table) => table.isActive).map((table) => <option key={table.id} value={table.id}>{tableDisplayLabel(table)} · {table.id}</option>)}</select></label>
                  <label>Seat number / label<input type="number" min="1" max="100" value={seatForm.number} onChange={(event) => setSeatForm({ ...seatForm, number: event.target.value })} required /></label>
                  <div className="alp-grid2"><label>X<input type="number" step="0.01" value={seatForm.x} onChange={(event) => setSeatForm({ ...seatForm, x: event.target.value })} required /></label><label>Z<input type="number" step="0.01" value={seatForm.z} onChange={(event) => setSeatForm({ ...seatForm, z: event.target.value })} required /></label></div>
                  <label>Facing rotation (radians)<input type="number" step="0.01" value={seatForm.rotation} onChange={(event) => setSeatForm({ ...seatForm, rotation: event.target.value })} required /></label>
                  <button className="alp-primary" disabled={busy}>Save seat</button>
                </form>
                {selectedSeat.isActive && <button className="alp-danger wide" disabled={busy} onClick={deactivateSeat}>Deactivate seat</button>}
              </section>
            )}
            {seatForm && !selectedSeat && selectedTable && (
              <section className="alp-section"><p className="alp-eyebrow">NEW SEAT</p><h2>Add to {tableDisplayLabel(selectedTable)}</h2><form onSubmit={addSeat} className="alp-form">
                <label>Number of seats<input type="number" min="1" max="32" value={seatForm.count || 1} onChange={(event) => setSeatForm({ ...seatForm, count: event.target.value })} required /></label>
                <p className="alp-hint">Additional seats are spaced 0.55 units along the table. Review their positions after saving.</p>
                <label>Seat number<input type="number" min="1" max="100" value={seatForm.number} onChange={(event) => setSeatForm({ ...seatForm, number: event.target.value })} required /></label>
                <div className="alp-grid2"><label>X<input type="number" step="0.01" value={seatForm.x} onChange={(event) => setSeatForm({ ...seatForm, x: event.target.value })} required /></label><label>Z<input type="number" step="0.01" value={seatForm.z} onChange={(event) => setSeatForm({ ...seatForm, z: event.target.value })} required /></label></div>
                <label>Facing rotation (radians)<input type="number" step="0.01" value={seatForm.rotation} onChange={(event) => setSeatForm({ ...seatForm, rotation: event.target.value })} required /></label>
                {!newSeatFits && <p className="alp-placement-warning" role="alert">Place every new chair inside a floor area.</p>}
                <div className="alp-row-actions"><button type="button" className="alp-secondary" onClick={() => setSeatForm(null)}>Cancel</button><button className="alp-primary" disabled={busy || !newSeatFits}>Add seat</button></div>
              </form></section>
            )}
            {!selectedTable && !selectedSeat && (
              <section className="alp-section"><p className="alp-eyebrow">CREATE</p><h2>Add table</h2><p className="alp-hint">Click “Place new table,” then click an open spot on the plan. The preview includes every chair. Save to publish to students.</p>
                <form onSubmit={addTable} className="alp-form">
                  <label>Table label<input value={newTable.label} onChange={(event) => setNewTable({ ...newTable, label: event.target.value })} placeholder="e.g. T25" required maxLength="80" /></label>
                  <label>Number of seats<input type="number" min="1" max="32" value={newTable.seatCount} onChange={(event) => setNewTable({ ...newTable, seatCount: event.target.value })} required /></label>
                  <div className="alp-grid2"><label>Center X<input type="number" step="0.01" value={newTable.x} onChange={(event) => setNewTable({ ...newTable, x: event.target.value, placed: true })} required /></label><label>Center Z<input type="number" step="0.01" value={newTable.z} onChange={(event) => setNewTable({ ...newTable, z: event.target.value, placed: true })} required /></label></div>
                  <div className="alp-grid2"><label>Half-width<input type="number" step="0.01" min="0.2" value={newTable.width} onChange={(event) => setNewTable({ ...newTable, width: event.target.value })} required /></label><label>Half-depth<input type="number" step="0.01" min="0.2" value={newTable.depth} onChange={(event) => setNewTable({ ...newTable, depth: event.target.value })} required /></label></div>
                  <label className="alp-check"><input type="checkbox" checked={newTable.outdoor} onChange={(event) => setNewTable({ ...newTable, outdoor: event.target.checked })} /> Outdoor table</label>
                  <button className="alp-primary" disabled={busy || !newTableFits}>Add table and seats</button>
                </form>
              </section>
            )}
          </aside>
        </div>
      )}
    </main>
  );
}
