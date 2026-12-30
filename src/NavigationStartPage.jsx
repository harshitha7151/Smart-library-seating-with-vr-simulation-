import GuidedWalk from "./GuidedWalk";
import RoutePreview from "./RoutePreview";
import { useEffect, useState } from "react";
import { apiRequest } from "./api";
import "./GuidedWalk.css";
import "./AccountPages.css";

export default function NavigationStartPage({ bookingId, onUnity, onBack }) {
  const [walk, setWalk] = useState(null);
  const [data, setData] = useState(null);
  const [start, setStart] = useState("entrance");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(null);

  useEffect(() => {
    let active = true;
    apiRequest(`/api/navigation/bookings/${encodeURIComponent(bookingId)}?listStarts=1`)
      .then((result) => { if (active) { setData(result); setStart(result.starts[0]?.id ?? ""); } })
      .catch((failure) => { if (active) setError(failure.message); });
    return () => { active = false; };
  }, [bookingId]);

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const route = await apiRequest(`/api/navigation/bookings/${encodeURIComponent(bookingId)}?start=${encodeURIComponent(start)}`);
      const snapshot = await apiRequest(`/api/floors/${route.floorNumber}/layout`);
      if (String(snapshot.layoutVersion) !== String(route.layoutVersion))
        throw new Error("The floor layout changed. Please start again for a new route.");
      setPreview({ route, snapshot });
    }
    catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }

  if (walk) return <GuidedWalk {...walk} onBack={onBack} onChange={() => { setWalk(null); setPreview(null); }} onUnity={() => onUnity(start)} />;
  if (preview) return <main className="account-page"><section className="account-card"><p className="eyebrow">SeatSpace navigation</p><h1>Route to your seat</h1>
    <p>Starting at <strong>{preview.route.startLabel}</strong>, follow the route through the library to <strong>{preview.route.tableLabel}, seat {preview.route.seatId}</strong>.</p>
    <RoutePreview route={preview.route} snapshot={preview.snapshot}/>
    <p><strong style={{color:"#166bcc"}}>Blue ● Start</strong> · <strong style={{color:"#087b59"}}>Green ● Your seat</strong></p>
    <ol>{preview.route.steps.map((step,i)=><li key={i}>{i===0?"Walk straight":step.instruction} for {step.distance} m</li>)}</ol>
    <div className="nav-actions"><button className="account-primary" onClick={() => setWalk(preview)}>Start walk</button><button className="account-secondary" onClick={() => setPreview(null)}>Choose another starting point</button><button className="account-secondary" onClick={onBack}>Back to bookings</button></div>
  </section></main>;

  return <main className="account-page">
    <section className="account-card">
      <p className="eyebrow">SeatSpace navigation</p>
      <h1>Find your seat</h1>
      <p>Choose a familiar place in the library. We’ll show the route before the walk begins.</p>
      {!data && !error && <p role="status">Finding routes to your seat…</p>}
      {error && <p className="account-error" role="alert">{error}</p>}
      {data && !data.starts.length && <p role="status">No mapped starting point can reach this seat on floor {data.floorNumber}. Please ask library staff for directions.</p>}
      {data?.starts.length > 0 && <form className="account-form" onSubmit={submit}>
        <label htmlFor="navigation-start">Floor {data.floorNumber} starting point</label>
        <select id="navigation-start" value={start} disabled={busy} onChange={(event) => { setStart(event.target.value); setError(""); }}>
          {data.starts.map((point) => <option key={point.id} value={point.id}>{point.label} · {point.metres} m</option>)}
        </select>
        <button className="account-primary" type="submit" disabled={busy || !data.starts.length}>{busy ? "Checking route…" : "Preview route"}</button>
      </form>}
      <button className="account-secondary" type="button" onClick={onBack}>Back to bookings</button>
    </section>
  </main>;
}
