import FloorPlan from "./FloorPlan";
import { useState, useCallback, Suspense, useRef, useEffect, useMemo } from "react";
import { Canvas }        from "@react-three/fiber";
import { OrbitControls, OrthographicCamera, PerspectiveCamera } from "@react-three/drei";
import { useThree, useFrame } from "@react-three/fiber";
import FloorScene3D      from "./FloorScene3D";
import SeatPanel3D       from "./SeatPanel3D";
import { floor3, floor4, buildSeatState, STATUS } from "./scene3DData";
import { apiRequest } from "./api";
import { tableDisplayLabel } from "./layoutLabels";
import "./LibraryMap3D.css";

export function mapSnapshot(response, localFloor, floorNumber) {
  const { label, layout, tables } = response;
  const labels = new Map();
  for (const table of tables) {
    const name = tableDisplayLabel(table, true);
    if (name) labels.set(name, (labels.get(name) ?? 0) + 1);
  }
  return {
    id: `floor-${floorNumber}`, label, layoutVersion: Number(response.layoutVersion),
    floorZones: layout.zones, wallSegments: layout.walls, doors: layout.doors,
    fences: layout.patioBoundaries, roomLabels: layout.roomLabels, shelves: layout.shelves,
    plants: layout.plants, entrance: layout.entrance, furniture: layout.furniture,
    cameraDefault: layout.cameraDefault, fitBounds: layout.fitBounds ?? localFloor.fitBounds ?? [29, 19],
    tables: tables.map((table) => ({ id: table.id, label: labels.get(tableDisplayLabel(table, true)) === 1 ? tableDisplayLabel(table, true) : table.id,
      fullLabel: tableDisplayLabel(table), seats: table.activeSeatCount ?? table.seatCount,
      seatRecords: table.seats, pos: table.position, size: table.dimensions, rotation: table.rotation ?? 0,
      outdoor: table.outdoor, round: table.id.startsWith("F4-ROUND"),
      displayTable: floorNumber === 3 || table.id !== "F4-PERIMETER",
      chairPositions: table.seats.map(({ position }) => [position.x-table.position[0], position.z-table.position[1], position.rotation]),
    })),
  };
}

function cachedLayout(floor) {
  try {
    const value = JSON.parse(localStorage.getItem(`seatspace-layout-v1-${floor}`));
    return value?.floorNumber === floor && Number.isInteger(Number(value.layoutVersion)) && value.layout?.zones && Array.isArray(value.tables) ? value : null;
  } catch { return null; }
}

function CameraFit({ view, cameraPosition, target, controlsRef, fitBounds }) {
  const camera = useThree((state) => state.camera);
  const size = useThree((state) => state.size);
  const fitted = useRef(false);

  useEffect(() => {

    camera.position.set(...cameraPosition);
    camera.up.set(...(view === "top" ? [0, 0, -1] : [0, 1, 0]));
    camera.lookAt(...target);
    if (camera.isOrthographicCamera) {
      // Fit the full patio-to-garden span with a small margin. Using both
      // viewport dimensions keeps the plan readable in narrow phone screens.
      camera.zoom = Math.min(size.width / fitBounds[0], size.height / fitBounds[1]) * 0.92;
      camera.updateProjectionMatrix();
    }
    const controls = controlsRef.current;
    if (controls) {
      controls.target.set(...target);
      controls.update();
      // OrbitControls owns the final camera quaternion, so re-apply the
      // top-down roll after its first update as well.
      if (view === "top") {
        camera.up.set(0, 0, -1);
        camera.lookAt(...target);
        camera.updateProjectionMatrix();
      }
    }
  }, [camera, cameraPosition, controlsRef, fitBounds, size.height, size.width, target, view]);

  useEffect(() => { fitted.current = false; }, [camera, size.height, size.width, view]);

  useFrame(() => {
    if (fitted.current) return;
    camera.position.set(...cameraPosition);
    camera.up.set(...(view === "top" ? [0, 0, -1] : [0, 1, 0]));
    camera.lookAt(...target);
    const controls = controlsRef.current;
    if (controls) {
      controls.target.set(...target);
      controls.update();
      camera.position.set(...cameraPosition);
      camera.up.set(...(view === "top" ? [0, 0, -1] : [0, 1, 0]));
      camera.lookAt(...target);
    }
    if (camera.isOrthographicCamera) {
      camera.zoom = Math.min(size.width / fitBounds[0], size.height / fitBounds[1]) * 0.92;
      camera.updateProjectionMatrix();
    }
    fitted.current = true;
  });

  return null;
}

export default function LibraryMap3D({ isAuthenticated = false, onRequireLogin, initialSelectedSeat, onClearPendingSeat, onOpenBookings, onBooked }) {
  const [graphicsError, setGraphicsError] = useState("");
  function openScene(mode) {
    const context = document.createElement("canvas").getContext("webgl2");
    if (!context) {
      setGraphicsError("WebGL 2 is unavailable. You can still select seats in Plan.");
      setView("plan");
      return;
    }
    context.getExtension("WEBGL_lose_context")?.loseContext();
    setGraphicsError("");
    setView(mode);
  }
  const [activeFloorNumber, setActiveFloorNumber] = useState(3);
  const [floorData, setFloorData] = useState(floor3);
  const floor = floorData.label;
  const [seatState, setSeatState] = useState(() => buildSeatState(floor3.tables, {}, STATUS.UNKNOWN));
  const [selectedSeat,setSelectedSeat]= useState(null);
  const [selectedTable, setSelectedTable] = useState(null);
  const [availabilityRange, setAvailabilityRange] = useState({startAt: null,endAt: null});
  const [findSeats, setFindSeats] = useState(false);
  const [finderQuery, setFinderQuery] = useState("");
  const [finderAvailableOnly, setFinderAvailableOnly] = useState(true);
  const [availabilityError, setAvailabilityError] = useState("");
  const [layoutError, setLayoutError] = useState("");
  const [bookingError, setBookingError] = useState("");
  const [bookingSuccess, setBookingSuccess] = useState("");
  const [view,        setView]        = useState("plan");
  const orbitRef = useRef();
  const availabilityRequest = useRef(0);
  const availabilityTime = useRef({ startAt: null, endAt: null });
  const selectedSeatRef = useRef(null);
  const camPreset   = floorData.cameraDefault;

  useEffect(() => {
    let active = true;
    let loadingLayout = false;
    let knownVersion = null;
    const localFloor = activeFloorNumber === 4 ? floor4 : floor3;
    const cached = cachedLayout(activeFloorNumber);
    const initial = cached ? mapSnapshot(cached, localFloor, activeFloorNumber) : localFloor;
    setFloorData(initial);
    setSeatState(buildSeatState(initial.tables, {}, STATUS.UNKNOWN));
    setSelectedSeat(null);
    setSelectedTable(null);
    setBookingError("");
    setBookingSuccess("");
    setLayoutError("");
    setAvailabilityError("");
    const loadLatestLayout = async () => {
      if (loadingLayout) return;
      loadingLayout = true;
      try {
        const versionResult = await apiRequest(`/api/floors/${activeFloorNumber}/layout/version`);
        const nextVersion = Number(versionResult.layoutVersion);
        if (!Number.isInteger(nextVersion) || (knownVersion !== null && nextVersion === knownVersion)) return;
        const response = await apiRequest(`/api/floors/${activeFloorNumber}/layout`);
        if (!active || Number(response.layoutVersion) < nextVersion) return;
        const mapped = mapSnapshot(response, localFloor, activeFloorNumber);
        // Only server responses are cached. The cache never writes to the API.
        try { localStorage.setItem(`seatspace-layout-v1-${activeFloorNumber}`, JSON.stringify(response)); } catch { /* Storage may be disabled. */ }
        setFloorData(mapped);
        setSeatState(buildSeatState(mapped.tables, {}, STATUS.UNKNOWN));
        knownVersion = Number(response.layoutVersion);
        setLayoutError("");
      } catch (error) {
        if (active && knownVersion === null) setLayoutError(error.message);
      } finally { loadingLayout = false; }
    };
    const refreshWhenVisible = () => { if (document.visibilityState === "visible") loadLatestLayout(); };
    loadLatestLayout();
    const timer = window.setInterval(loadLatestLayout, 15_000);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    window.addEventListener("focus", refreshWhenVisible);
    window.addEventListener("online", refreshWhenVisible);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
      window.removeEventListener("focus", refreshWhenVisible);
      window.removeEventListener("online", refreshWhenVisible);
    };
  }, [activeFloorNumber]);

  useEffect(() => {
    const seatId = typeof initialSelectedSeat === "string" ? initialSelectedSeat : initialSelectedSeat?.seatId;
    const pendingFloor = typeof initialSelectedSeat === "object" && initialSelectedSeat ? initialSelectedSeat.floorNumber : null;
    if (pendingFloor && pendingFloor !== activeFloorNumber) {
      setActiveFloorNumber(pendingFloor);
      return;
    }
    if (!seatId || seatState[seatId] !== STATUS.AVAILABLE) return;
    selectedSeatRef.current = seatId;
    setSelectedTable(null);
    setSelectedSeat(seatId);
    onClearPendingSeat?.();
  }, [activeFloorNumber, initialSelectedSeat, onClearPendingSeat, seatState]);

  const refreshAvailability = useCallback(async (startAt, endAt) => {
    if (startAt && endAt) {
      availabilityTime.current = { startAt, endAt };
      setAvailabilityRange({startAt,endAt});
    }
    const requestId = ++availabilityRequest.current;
    const query = startAt && endAt
      ? `?startAt=${encodeURIComponent(startAt)}&endAt=${encodeURIComponent(endAt)}`
      : "";
    try {
      const { seats } = await apiRequest(`/api/floors/${activeFloorNumber}/availability${query}`);
      if (requestId !== availabilityRequest.current) return;
      const statuses = Object.fromEntries(seats.map(({ seatId, status }) => [seatId, status]));
      const nextState = buildSeatState(floorData.tables, statuses);
      setSeatState(nextState);
      setAvailabilityError("");
    } catch (error) {
      if (requestId !== availabilityRequest.current) return;
      setSeatState(buildSeatState(floorData.tables, {}, STATUS.UNKNOWN));
      setAvailabilityError(`${error.message} Seat availability is hidden until the API is available.`);
    }
  }, [activeFloorNumber, floorData.tables]);

  useEffect(() => {
    const refresh = () => {
      const { startAt, endAt } = availabilityTime.current;
      refreshAvailability(startAt, endAt);
    };
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    refresh();
    const timer = setInterval(refresh, 30_000);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    window.addEventListener("focus", refreshWhenVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
      window.removeEventListener("focus", refreshWhenVisible);
      availabilityRequest.current += 1;
    };
  }, [refreshAvailability]);

  // ── Select a seat ─────────────────────────────────────────────────────────
  const handleSelect = useCallback((seatId) => {
    if (!Object.hasOwn(seatState, seatId)) return;
    const next = selectedSeat === seatId ? null : seatId;
    selectedSeatRef.current = next;
    setSelectedTable(null);
    setSelectedSeat(next);
  }, [selectedSeat, seatState]);

  const handleSelectTable = useCallback((tableId) => {
    const table = floorData.tables.find((item) => item.id === tableId);
    if (!table) return;
    selectedSeatRef.current = null;
    setSelectedSeat(null);
    setSelectedTable(table);
  }, [floorData.tables]);

  const selectedSeatDetails = selectedSeat
    ? floorData.tables.flatMap((table) => (table.seatRecords ?? []).map((seat) => ({ table, seat })))
      .find(({ seat }) => seat.id === selectedSeat)
    : null;

  // ── Clear selection ───────────────────────────────────────────────────────
  const clearSelection = useCallback(() => {
    selectedSeatRef.current = null;
    setSelectedSeat(null);
    setSelectedTable(null);
  }, []);

  const handleBook = useCallback(async (seatId, startAt, endAt) => {
    setBookingError("");
    setBookingSuccess("");
    if (!isAuthenticated) {
      onRequireLogin?.(seatId, activeFloorNumber);
      return;
    }
    try {
      const result = await apiRequest("/api/bookings", {
        method: "POST",
        body: JSON.stringify({ seatId, startAt, endAt }),
      });
      selectedSeatRef.current = null;
      setSelectedSeat(null);
      setSelectedTable(null);
      const booking = result.booking;
      const deadline = new Date(Math.min(Date.parse(booking.checkInDeadline), Date.parse(booking.endAt)));
      setBookingSuccess(`Seat ${seatId} confirmed. Check in through My Bookings from ${new Date(booking.startAt).toLocaleString()} to ${deadline.toLocaleTimeString()}.`);
      // Immediately re-fetch availability so the stats bar (available / booked /
      // checked-in counts) updates right after the booking is confirmed rather
      // than waiting up to 30 seconds for the next auto-refresh.
      const { startAt: rangeStart, endAt: rangeEnd } = availabilityTime.current;
      refreshAvailability(rangeStart, rangeEnd);
      onBooked?.(result.booking);
    } catch (error) {
      setBookingError(error.message);
    }
  }, [activeFloorNumber, isAuthenticated, onRequireLogin, refreshAvailability, onBooked]);

  // ── Seat stats ────────────────────────────────────────────────────────────
  const vals = Object.values(seatState);
  const stats = {
    total:     vals.length,
    available: vals.filter(s => s === STATUS.AVAILABLE || s === STATUS.SELECTED).length,
    booked:    vals.filter(s => s === STATUS.BOOKED).length,
    occupied:  vals.filter(s => s === STATUS.OCCUPIED).length,
  };

  // ── Camera config for current view mode ─────────────────────────────────
  const target3D   = camPreset.target ?? [0, 0, 0];
  const cameraPos = useMemo(() => view === "top"
    ? [target3D[0], 120, target3D[2]]
    : camPreset.position, [camPreset.position, target3D, view]);
  const enableRotate = view === "3d";

  useEffect(() => {
    const controls = orbitRef.current;
    if (!controls) return;

    controls.object.position.set(...cameraPos);
    controls.target.set(...target3D);
    controls.update();
  }, [view, cameraPos, target3D]);

  // ── Reset camera to default position ─────────────────────────────────────
  function resetCamera() {
    if (!orbitRef.current) return;
    const ctrl = orbitRef.current;
    const newPos = view === "top"
      ? [target3D[0], 120, target3D[2]]
      : camPreset.position;

    ctrl.object.position.set(...newPos);
    ctrl.target.set(...target3D);
    ctrl.update();
  }

  return (
    <div className="lm3d-page">
      {/* ── Top bar ── */}
      <div className="lm3d-topbar">
        <div className="lm3d-title-group">
          <span className="lm3d-tagline">RVCE LIBRARY · {activeFloorNumber === 3 ? "3RD" : "4TH"} FLOOR</span>
          <h1 className="lm3d-title">SeatSpace</h1>
        </div>
        <div className="lm3d-controls">
          <div className="lm3d-floor-btns" role="group" aria-label="Choose library floor">
            {[3, 4].map((floorNumber) => <button
              key={floorNumber}
              className={`lm3d-btn sm ${activeFloorNumber === floorNumber ? "active" : ""}`}
              aria-pressed={activeFloorNumber === floorNumber}
              onClick={() => setActiveFloorNumber(floorNumber)}
            >{floorNumber === 3 ? "3rd Floor" : "4th Floor"}</button>)}
          </div>
          {/* View toggle */}
          <div className="lm3d-view-btns">
            <button className={`lm3d-btn sm ${view === "plan" ? "active" : ""}`} onClick={() => setView("plan")}>Plan</button>
            <button
              className={`lm3d-btn sm ${view === "3d" ? "active" : ""}`}
              onClick={() => openScene("3d")}
              title="3D isometric view"
            >⬡ 3D</button>
            <button
              className={`lm3d-btn sm ${view === "top" ? "active" : ""}`}
              onClick={() => openScene("top")}
              title="Top-down view"
            >⊞ Top</button>
            <button
              className="lm3d-btn sm"
              onClick={resetCamera}
              title="Reset camera to default position"
            >⌖ Reset</button>
          </div>
        </div>
        {/* Stats bar */}
        <div className="lm3d-stats">
          <span className="chip avail">{stats.available} available</span>
          <span className="chip booked">{stats.booked} booked</span>
          <span className="chip occupied">{stats.occupied} checked in</span>
          <span className="chip total">{stats.total} total</span>
          <button className="lm3d-btn sm" aria-haspopup="dialog" onClick={() => setFindSeats(v=>!v)}>{findSeats ? "Close seat finder" : "Find a seat"}</button>
        </div>
      </div>

      {findSeats && <SeatFinder floor={floorData} floorNumber={activeFloorNumber} changeFloor={setActiveFloorNumber} seatState={seatState} error={availabilityError || layoutError}
        onlyAvailable={finderAvailableOnly} setOnlyAvailable={setFinderAvailableOnly} query={finderQuery} setQuery={setFinderQuery} selectedRange={availabilityRange}
        onSelect={(seatId) => {if (selectedSeat !== seatId) handleSelect(seatId); setFindSeats(false); }}
        onClose={() => setFindSeats(false)} />}
      {/* ── Scene + Panel ── */}
      <div className="lm3d-body">
        {/* 3D Canvas */}
        <div className="lm3d-canvas-wrap">
          {view === "plan" ? <FloorPlan floor={floorData} statuses={seatState} selected={selectedSeat}
            selectSeat={handleSelect} selectTable={handleSelectTable}/> : <Canvas
            dpr={1} frameloop="demand"
            onCreated={({gl}) => gl.domElement.addEventListener("webglcontextlost", () => {
              if (gl.domElement.isConnected) setView("plan");
            }, {once:true})}
            shadows={view === "3d"}
            camera={{ position: cameraPos, fov: 42, near: 0.1, far: 400 }}
            gl={{ antialias: true, alpha: false }}
          >
            {view === "top"
              ? <OrthographicCamera makeDefault position={cameraPos} near={0.1} far={400} zoom={1} />
              : <PerspectiveCamera makeDefault position={cameraPos} fov={42} near={0.1} far={400} />}
            <CameraFit view={view} cameraPosition={cameraPos} target={target3D} controlsRef={orbitRef} fitBounds={floorData.fitBounds ?? [29, 19]} />
            <color attach="background" args={["#e6f7fc"]} />
            {/* Lighting */}
            <ambientLight intensity={0.55} />
            <directionalLight
              position={[15, 25, 15]}
              intensity={1.1}
              castShadow={view === "3d"}
              shadow-mapSize={[2048, 2048]}
              shadow-camera-left={-30}
              shadow-camera-right={30}
              shadow-camera-top={30}
              shadow-camera-bottom={-30}
            />
            <directionalLight position={[-10, 15, -10]} intensity={0.3} />

            <Suspense fallback={null}>
              {/* The floor scene */}
              <FloorScene3D
                floorData={floorData}
                seatState={seatState}
                selectedSeat={selectedSeat}
                selectedTable={selectedTable?.id}
                onSelect={handleSelect}
                onSelectTable={handleSelectTable}
              />
            </Suspense>

            {/* Camera controls */}
            <OrbitControls
              ref={orbitRef}
              enableDamping
              dampingFactor={0.08}
              enableRotate={enableRotate}
              enablePan
              enableZoom
              minDistance={view === "top" ? 12 : 5}
              maxDistance={view === "top" ? 150 : 70}
              minPolarAngle={0}
              maxPolarAngle={Math.PI / 2.1}
              target={target3D}
            />
          </Canvas>}

          {graphicsError && <p role="alert" style={{position:"absolute",top:0,background:"white",color:"#192634",padding:10}}>{graphicsError}</p>}
        <div className="lm3d-legend">
            {availabilityError
              ? <span><i className="ldot unknown" />Seats shown · status not loaded</span>
              : <><span><i className="ldot av" />Available</span><span><i className="ldot bk" />Booked</span><span><i className="ldot oc" />Checked in</span><span><i className="ldot un" />Unavailable</span><span><i className="ldot sl" />Selected</span><span><i className="ldot hv" />Hover</span></>}
          </div>

          {/* Controls hint */}
          <div className="lm3d-hint">
            {view === "plan" ? "Select a table or chair" : "Drag · Scroll to zoom · Right-drag to pan"}
          </div>
        </div>

        {/* Seat info panel */}
        <div className="lm3d-panel-col">
          {selectedTable ? (
            <div className="sp3d" role="region" aria-label="Selected table details">
              <div className="sp3d-header">
                <span className="sp3d-badge">TABLE SELECTED</span>
                <button className="sp3d-close" onClick={clearSelection} aria-label="Clear table selection">×</button>
              </div>
              <h2>{selectedTable.fullLabel ?? selectedTable.label}</h2>
              <p className="sp3d-table-id">{selectedTable.id}</p>
              <p>{selectedTable.seats} individual seats · click a seat ID to inspect its live status.</p>
              <div className="sp3d-table-seats">
                {selectedTable.chairPositions.map((_, index) => {
                  const seatRecord = selectedTable.seatRecords?.[index];
                  const seatId = seatRecord?.id ?? `${selectedTable.id}-S${index + 1}`;
                  const status = seatState[seatId] ?? STATUS.UNKNOWN;
                  return <button key={seatId} className={`sp3d-table-seat st-${status}`} onClick={() => handleSelect(seatId)}>{selectedTable.label} · S{seatRecord?.number ?? index + 1} · {status}</button>;
                })}
              </div>
            </div>
          ) : <SeatPanel3D
            selectedSeat={selectedSeat}
            tableLabel={selectedSeatDetails?.table.fullLabel ?? selectedSeatDetails?.table.label}
            seatLabel={selectedSeatDetails ? `S${selectedSeatDetails.seat.number}` : undefined}
            floor={floor}
            seatState={seatState}
            onClear={clearSelection}
            onBook={handleBook}
            onAvailabilityRangeChange={refreshAvailability}
            isAuthenticated={isAuthenticated}
            bookingError={bookingError}
            bookingSuccess={bookingSuccess}
            availabilityWarning={availabilityError}
            onOpenBookings={onOpenBookings}
          />}
          {!selectedSeat && !selectedTable && (
            <div className="lm3d-no-sel">
              <span>🪑</span>
              <p>{availabilityError || layoutError || "Tap an available blue chair to view its seat details."}</p>
              {activeFloorNumber === 4 && <p className="lm3d-label-key">Table codes: U upper study · O open area · R round · T side tables · P perimeter. Select a chair to see its exact seat ID.</p>}
              <p style={{fontSize:"12px",color:"#94a3b8",marginTop:"8px"}}>{layoutError ? `Showing the local ${activeFloorNumber === 3 ? "third" : "fourth"}-floor drawing.` : "Layout and availability are read from the SeatSpace API."}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function SeatFinder({floor, floorNumber, changeFloor, seatState, error, onlyAvailable,
  setOnlyAvailable, query, setQuery, selectedRange, onSelect, onClose}) {
  const dialog = useRef(null);
  const [area, setArea] = useState("");
  useEffect(() => {
    const node = dialog.current;
    node.showModal();
    return () => node.close();
  }, []);

  const tables = floor.tables.filter(t => t.seatRecords?.length).map(t => {
    const [x,z] = t.pos;
    const zone = floor.floorZones.find(r => Math.abs(x-r.x)<=r.w/2 && Math.abs(z-r.z)<=r.d/2);
    const name = zone?.id?.replaceAll("-", " ") || (t.outdoor ? "outdoors" : "indoors");
    const seats = t.seatRecords.map(s => ({...s, status:seatState[s.id] ?? STATUS.UNKNOWN}));
    return { ...t, area:name.charAt(0).toUpperCase()+name.slice(1), seats };
  }).sort((a,b)=>a.id.localeCompare(b.id,undefined,{numeric:true}));
  const areas = [...new Set(tables.map(t=>t.area))].sort();
  const search = query.trim().toLowerCase();
  const groups = tables.filter(t=>!area || t.area===area).map(t=>({
    ...t, matches:t.seats.filter(s=>(!onlyAvailable || s.status===STATUS.AVAILABLE) &&
      [s.id,t.id,t.label,"S"+s.number,"Seat "+s.number].some(v=>String(v).toLowerCase().includes(search)))
  })).filter(t=>t.matches.length);
  const count = groups.reduce((n,t)=>n+t.matches.length,0);
  const time = new Intl.DateTimeFormat(undefined,{hour:"numeric",minute:"2-digit"});
  const loading = !tables.length || tables.every(t=>t.seats.every(s=>s.status===STATUS.UNKNOWN));
  return <dialog ref={dialog} className="seat-finder" aria-labelledby="finder-title" onCancel={onClose}>
    <header><h2 id="finder-title">Find a seat</h2><button onClick={onClose} aria-label="Close seat finder">×</button></header>
    {selectedRange.startAt && <p>{new Date(selectedRange.startAt).toLocaleDateString(undefined,{weekday:"short",month:"short",day:"numeric"})} · {time.format(new Date(selectedRange.startAt))} – {time.format(new Date(selectedRange.endAt))}</p>}
    <div className="finder-fields">
      <label>Floor<select value={floorNumber} onChange={e=>{setArea("");setQuery("");changeFloor(Number(e.target.value));}}>
        <option value="3">3rd floor</option><option value="4">4th floor</option>
      </select></label>
      <label>Area<select value={area} onChange={e=>setArea(e.target.value)}>
        <option value="">All areas</option>{areas.map(a=><option key={a}>{a}</option>)}
      </select></label>
      <label>Table or seat<input type="search" placeholder="Search" value={query} onChange={e=>setQuery(e.target.value)}/></label>
    </div>
    <div className="finder-meta"><label><input type="checkbox" checked={onlyAvailable} onChange={e=>setOnlyAvailable(e.target.checked)}/> Available only</label>
      <span role="status">{!error && !loading && count+" seats"}</span></div>
    <div className="finder-list" key={[floorNumber,area,search,onlyAvailable].join("|")}>
      {error || (loading ? "Checking availability…" : !count ? "No matching seats. Try another area or clear your search." :
        groups.map(t=><details key={t.id} name="finder-tables">
          <summary><span>{t.label?.replace(/\s*\(\d+\)$/,"") || t.id}<small>{t.area}</small></span>
            <span>{t.seats.filter(s=>s.status===STATUS.AVAILABLE).length} of {t.seats.length} free</span></summary>
          <div>{t.matches.map(s=><button key={s.id} disabled={s.status!==STATUS.AVAILABLE} onClick={()=>onSelect(s.id)}>
            Seat {s.number}<small>{{available:"Available",booked:"Booked",occupied:"Checked in",unknown:"Unknown"}[s.status] || "Unavailable"}</small>
          </button>)}</div>
        </details>))}
    </div>
  </dialog>;
}
