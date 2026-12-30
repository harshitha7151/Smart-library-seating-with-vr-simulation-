import { useMemo, useState } from "react";
import { tableDisplayLabel } from "./layoutLabels";
import { boundarySegments, routeMatchesDestination, routeMapBounds } from "./booked-route.js";
import "./BookedRoutePreview.css";

const pointString = (points) => points.map((p) => `${p.x},${p.z}`).join(" ");
const isPoint = (p) => p && Number.isFinite(p.x) && Number.isFinite(p.z);

export default function BookedRoutePreview({ destination, preview, error, loading, onRetry, onChooseStart }) {
  const [zoom, setZoom] = useState(1);
  const [step, setStep] = useState(0);
  const layout = preview?.layout;
  const route = preview?.route;
  const bounds = useMemo(() => routeMapBounds(layout?.zones), [layout]);
  const valid = routeMatchesDestination(route, destination) && bounds && Array.isArray(route?.points) && route.points.every(isPoint);
  const steps = valid ? route.steps || [] : [];
  const selectedStep = Math.min(step, Math.max(0, steps.length - 1));
  const view = bounds && (() => {
    const width = bounds.width / zoom, height = bounds.height / zoom;
    const cx = zoom === 1 ? bounds.x + bounds.width / 2 : destination?.position?.x ?? bounds.x + bounds.width / 2;
    const cz = zoom === 1 ? bounds.z + bounds.height / 2 : destination?.position?.z ?? bounds.z + bounds.height / 2;
    return `${cx - width / 2} ${cz - height / 2} ${width} ${height}`;
  })();
  const label = tableDisplayLabel({ id: destination.tableId, label: destination.tableLabel });

  return <section className="booked-route" aria-label="Booked seat route preview">
    <div className="booked-route-heading">
      <div><p className="booked-route-kicker">Confirmed destination</p>
        <h2>Floor {destination.floorNumber} · {label} · Seat {destination.seatNumber}</h2>
        <p>Seat ID {destination.seatId} · Table ID {destination.tableId}</p></div>
      <button type="button" onClick={onChooseStart}>Change starting point</button>
    </div>
    {loading && <p role="status">Checking the route and current floor layout…</p>}
    {error && <div role="alert" className="booked-route-error"><p>{error}</p>
      <button type="button" onClick={onRetry}>Retry route</button> <button type="button" onClick={onChooseStart}>Choose another mapped start</button></div>}
    {!loading && !error && preview && !valid && <p role="alert">The route does not match this booking. Refresh the route before continuing.</p>}
    {valid && <>
      <p>Starting point · {route.startLabel}. Follow the blue line to the seat approach. The red marker is your booked seat.</p>
      <div className="booked-route-map">
        <svg viewBox={view} role="img" aria-label={`Floor ${destination.floorNumber} map showing the route to ${destination.seatId}`}>
          {(layout.zones || []).map((z, i) => <rect key={`zone-${i}`} x={z.x-z.w/2} y={z.z-z.d/2} width={z.w} height={z.d}
            fill={/office|washroom|bag|restricted/i.test(z.id || "") ? "#e0e5e8" : "#f5e8ce"} stroke="#c8bca6" strokeWidth=".025" />)}
          {(layout.shelves || []).map((s, i) => <rect key={`shelf-${i}`} x={s.x-s.w/2} y={s.z-s.d/2} width={s.w} height={s.d} fill="#87633e" />)}
          {Object.entries(layout.furniture || {}).filter(([, f]) => f?.pos?.length >= 2 && f?.size?.length >= 2).map(([id, f]) =>
            <rect key={id} x={f.pos[0]-f.size[0]/2} y={f.pos[1]-f.size[1]/2} width={f.size[0]} height={f.size[1]} rx=".08" fill="#a98560" />)}
          {(layout.plants || []).map((p, i) => <circle key={`plant-${i}`} cx={p.x} cy={p.z} r={.18*(p.scale || 1)} fill="#567a47" />)}
          {(preview.tables || []).map((t) => <g key={t.id}>
            {t.id !== "F4-PERIMETER" && t.dimensions?.[0] > 0 && t.dimensions?.[1] > 0 &&
              <rect x={t.position[0]-t.dimensions[0]} y={t.position[1]-t.dimensions[1]} width={2*t.dimensions[0]} height={2*t.dimensions[1]}
                transform={`rotate(${-(t.rotation || 0)*180/Math.PI} ${t.position[0]} ${t.position[1]})`} fill="#bb8956" stroke="#79532f" strokeWidth=".035" />}
            {(t.seats || []).filter((s) => isPoint(s.position)).map((s) => <circle key={s.id} cx={s.position.x} cy={s.position.z} r=".14" fill="#738391" />)}
          </g>)}
          {[...(layout.walls || []), ...(layout.patioBoundaries || []).flatMap((w) => boundarySegments(w, layout.doors || []))].map((w, i) => <line key={`wall-${i}`} x1={w.x1} y1={w.z1} x2={w.x2} y2={w.z2} stroke="#303c47" strokeWidth=".11" strokeLinecap="round" />)}
          <polyline points={pointString(route.points)} fill="none" stroke="#136bb4" strokeWidth=".13" strokeLinejoin="round" strokeLinecap="round" />
          {route.points[selectedStep] && route.points[selectedStep + 1] && <line x1={route.points[selectedStep].x} y1={route.points[selectedStep].z}
            x2={route.points[selectedStep+1].x} y2={route.points[selectedStep+1].z} stroke="#00a4b3" strokeWidth=".21" strokeLinecap="round" />}
          <circle cx={route.start.x} cy={route.start.z} r=".22" fill="#26744f" stroke="white" strokeWidth=".07" />
          <circle cx={destination.position.x} cy={destination.position.z} r=".48" fill="none" stroke="#c33136" strokeWidth=".07" />
          <circle cx={destination.position.x} cy={destination.position.z} r=".30" fill="#c33136" stroke="white" strokeWidth=".08" />
          <text x={destination.position.x + .52} y={destination.position.z - .35} fontSize=".42" fontWeight="700"
            fill="#a51e27" stroke="white" strokeWidth=".09" paintOrder="stroke">S{destination.seatNumber}</text>
        </svg>
        <div className="booked-route-zoom">
          <button type="button" aria-label="Zoom in" onClick={() => setZoom(Math.min(4, zoom + .5))} disabled={zoom >= 4}>+</button>
          <button type="button" aria-label="Zoom out" onClick={() => setZoom(Math.max(1, zoom - .5))} disabled={zoom <= 1}>−</button>
          <button type="button" onClick={() => setZoom(1)}>Fit floor</button>
        </div>
      </div>
      <div className="booked-route-legend"><span><i className="route-start" />Start</span><span><i className="route-line" />Route</span><span><i className="route-end" />Booked seat</span></div>
      <h3>Step-by-step directions</h3>
      {steps.length > 0 ? <ol className="booked-route-steps">{steps.map((s, i) => <li key={i}>
        <button type="button" aria-pressed={selectedStep === i} onClick={() => setStep(i)}>{s.instruction} · {s.distance} m</button>
      </li>)}</ol> : <p>You are at the seat approach.</p>}
      <p>At the end of the line, look for {label}, seat {destination.seatNumber}. Distances are estimates from the mapped layout.</p>
    </>}
  </section>;
}
