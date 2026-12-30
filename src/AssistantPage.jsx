import { BookingInfo } from "./BookingInfo";
import { useState } from "react";
import { apiRequest } from "./api";
import { requestedClockRange } from "../shared/assistant-time";
import { tableDisplayLabel } from "./layoutLabels";
import { notifyBookingChanged } from "./booking-events";
import "./AccountPages.css";

function localInput(date) {
  const d = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return d.toISOString().slice(0, 16);
}

export default function AssistantPage({ onHome, onNavigate, onSelectSeat, onBookings, onBooked }) {
  const [message, setMessage] = useState("");
  const [start, setStart] = useState(() => localInput(new Date(Date.now() + 15*60000)));
  const [end, setEnd] = useState(() => localInput(new Date(Date.now() + 75*60000)));
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  async function ask(event) {
    event.preventDefault(); setBusy(true); setError(""); setNotice(""); setResult(null);
    try {
      let startDate = new Date(start), endDate = new Date(end);
      const clock = requestedClockRange(message);
      if (clock?.invalid) throw new Error("Enter both times, for example 10 AM to 12 PM.");
      if (clock) {
        if (clock.start) startDate.setHours(clock.start.hour, clock.start.minute, 0, 0);
        endDate = clock.end ? new Date(startDate) : new Date(+startDate + clock.durationMinutes * 60_000);
        if (clock.end) endDate.setHours(clock.end.hour, clock.end.minute, 0, 0);
        setStart(localInput(startDate)); setEnd(localInput(endDate));
      }
      const response = await apiRequest("/api/assistant/interpret", { method: "POST", body: JSON.stringify({
        message, startAt: startDate.toISOString(), endAt: endDate.toISOString(), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      }) });
      setResult(response);
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }
  async function action(work, success) {
    setBusy(true); setError(""); setNotice("");
    try { await work(); setNotice(success); setResult(null); }
    catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }

  async function confirmBooking(seat) {
    setBusy(true); setError("");
    try {
      const { booking } = await apiRequest("/api/bookings", { method: "POST", body: JSON.stringify({ seatId: seat.seatId, startAt: result.startAt, endAt: result.endAt }) });
      if (!booking?.id) throw new Error("The server did not return a booking confirmation.");
      onBooked(booking);
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }
  return <main className="account-page"><header className="account-header"><button className="account-link" onClick={onHome}>← SeatSpace</button><span>Library assistant</span></header>
    <section className="account-card"><h1>Library assistant</h1><p className="account-intro">Seat searches use the time range below. Times written in a question use the selected start date and your local time zone. Actions require confirmation.</p>
      <form className="account-form" onSubmit={ask}>
        <label>Question<input required maxLength="500" value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Find available seats on the third floor" /></label>
        <label>Start time<input required type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} /></label>
        <label>End time<input required type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} /></label>
        <button className="account-primary" disabled={busy}>{busy ? "Working…" : "Ask assistant"}</button>
      </form>
      {error && <p className="account-error" role="alert">{error}</p>}{notice && <p className="account-success" role="status">{notice}</p>}
      {result && <section aria-live="polite"><p>{result.message}</p>
        {result.kind === "book" ? <BookingInfo startAt={result.startAt} endAt={result.endAt}/> : result.seats && <p>{new Date(result.startAt).toLocaleString()} – {new Date(result.endAt).toLocaleTimeString()}</p>}
        {result.seats?.map((seat) => <article className="account-row" key={seat.seatId}><div><strong>{seat.seatId}</strong><span>Floor {seat.floorNumber} · {seat.label}</span></div>
          {result.kind === "book" ? <button className="account-primary" disabled={busy} onClick={() => confirmBooking(seat)}>Confirm booking</button>
            : <button className="account-secondary" onClick={() => onSelectSeat(seat)}>View seat</button>}</article>)}
        {result.kind === "table-search" ? [result.tables, result.alternatives].filter(Boolean).map((group, index) => <div key={index}>
          {index === 1 && group.length > 0 && <h3>Closest available alternatives</h3>}
          {group.map((table) => <article className="account-row" key={table.tableId}><div>
            <strong>{tableDisplayLabel({ id: table.tableId, label: table.label })} · Floor {table.floorNumber}</strong><span>Table ID {table.tableId} · {table.availableCount} available of {table.capacity} active seats</span>
            <span>Available seats {table.seats.map((s) => `S${s.number}`).join(", ")}</span>
            <div className="account-actions">{table.seats.map((s) => <button key={s.seatId} className="account-secondary" onClick={() => onSelectSeat({ seatId: s.seatId, floorNumber: table.floorNumber })}>View S{s.number}</button>)}</div>
          </div></article>)}
        </div>) : result.tables?.map((table) => <p key={table.tableId}>{table.label} · Floor {table.floorNumber}</p>)}
        {result.bookings?.map((booking) => <article className="account-row" key={booking.id}><div><strong>{booking.seatId}</strong><span>Floor {booking.floorNumber} · {new Date(booking.startAt).toLocaleString()}</span></div>
          {result.kind === "navigate" && <button className="account-secondary" disabled={busy} onClick={() => action(() => onNavigate(booking.id), "Route opened.")}>Navigate</button>}
          {result.kind === "cancel" && !booking.checkedInAt && <button className="account-secondary" disabled={busy} onClick={() => {
            if (window.confirm(`Cancel booking for ${booking.seatId}?`)) action(async () => {
              await apiRequest(`/api/bookings/${booking.id}/cancel`, { method: "PATCH" });
              notifyBookingChanged();
            }, "Booking cancelled.");
          }}>Confirm cancellation</button>}</article>)}
      </section>}
      <button className="account-link" onClick={onBookings}>My bookings</button>
    </section></main>;
}
