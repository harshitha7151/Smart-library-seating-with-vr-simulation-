import { useState } from "react";
import { apiRequest } from "./api";
import { requestedClockRange, requestedDay } from "../shared/assistant-time";
import { tableDisplayLabel } from "./layoutLabels";
import { notifyBookingChanged } from "./booking-events";
import "./AssistantPage.css";
import "./AccountPages.css";

function localInput(date) {
  return new Date(+date-date.getTimezoneOffset()*60000).toISOString().slice(0,16);
}
const suggestions = ["Find 4 seats together on floor 3", "Which seats are booked on floor 4?", "How do I cancel my booking?", "Show my current booking"];
const initialRange = () => ({start:localInput(new Date(Date.now()+15*60000)),end:localInput(new Date(Date.now()+75*60000))});

export default function AssistantPage({ onHome, onNavigate, onSelectSeat, onBookings, onBooked }) {
  const [range,setRange]=useState(initialRange);
  const [message,setMessage]=useState("");
  const [history,setHistory]=useState([]);
  const [context,setContext]=useState({});
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [selectedTime,setSelectedTime]=useState(false);
  const [expanded,setExpanded]=useState({});

  async function ask(question, override) {
    const q=question.trim(); if (!q || busy) return;
    setBusy(true); setError(""); setMessage("");
    setHistory(h=>[...h,{role:"user",text:q}]);
    try {
      let start=new Date(range.start), end=new Date(range.end);
      const clock=requestedClockRange(q);
      if (clock?.invalid) throw new Error("Enter both times, for example 10 AM to 12 PM.");
      if (clock) {
        setSelectedTime(true);
        const day=requestedDay(q);
        if (day) { start=new Date(); if(day==="tomorrow") start.setDate(start.getDate()+1); }
        if (clock.start) start.setHours(clock.start.hour,clock.start.minute,0,0);
        end=clock.end ? new Date(start) : new Date(+start+clock.durationMinutes*60000);
        if (clock.end) end.setHours(clock.end.hour,clock.end.minute,0,0);
        setRange({start:localInput(start),end:localInput(end)});
      }
      const response=await apiRequest("/api/assistant/interpret",{method:"POST",body:JSON.stringify({message:q,
        startAt:start.toISOString(),endAt:end.toISOString(),timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone,
        useSelectedTime:selectedTime || !!clock,context:override || context})});
      setContext(response.context || {});
      setHistory(h=>[...h,{role:"assistant",result:response}]);
    } catch (failure) {
      setError(failure.message || "The assistant is unavailable. Please try again.");
    } finally { setBusy(false); }
  }
  async function confirmBooking(seat,result) {
    if (busy) return;
    setBusy(true); setError("");
    try {
      const {booking}=await apiRequest("/api/bookings",{method:"POST",body:JSON.stringify({seatId:seat.seatId,startAt:result.startAt,endAt:result.endAt})});
      if (!booking?.id) throw new Error("The server did not confirm the booking.");
      notifyBookingChanged();
      setHistory(h=>[...h,{role:"assistant",text:`Booking confirmed for ${seat.label} · S${seat.number}, floor ${seat.floorNumber}.`,booking}]);
      onBooked?.(booking);
    } catch (failure) { setError(failure.message); } finally { setBusy(false); }
  }
  async function cancelBooking(booking) {
    if (!window.confirm("Cancel this booking and release the seat?")) return;
    setBusy(true); setError("");
    try {
      await apiRequest(`/api/bookings/${encodeURIComponent(booking.id)}/cancel`,{method:"PATCH"});
      notifyBookingChanged(); setContext({});
      setHistory(h=>[...h,{role:"assistant",text:"Your booking was cancelled."}]);
    } catch (failure) { setError(failure.message); } finally { setBusy(false); }
  }
  function discuss(table,seat,floor) {
    const item={table,seat:seat || null,floor};
    ask("Show this one",{floor,table,seat:seat || null,results:[item]});
  }
  function reset() { setHistory([]); setContext({}); setMessage(""); setError(""); setExpanded({}); }

  return <main className="account-page"><header className="account-header"><button className="account-link" onClick={onHome}>← SeatSpace</button><span>Library assistant</span></header>
    <section className="account-card assistant-card"><div className="assistant-heading"><div><h1>Library assistant</h1><p className="account-intro">Ask about seats, bookings, floors or directions. Seat results come from the live library data.</p></div>
      <button className="account-secondary" disabled={busy || !history.length} onClick={reset}>New chat</button></div>
      <div className="assistant-times"><label>Start time<input type="datetime-local" value={range.start} onChange={e=>{setRange({...range,start:e.target.value});setSelectedTime(true);}}/></label>
        <label>End time<input type="datetime-local" value={range.end} onChange={e=>{setRange({...range,end:e.target.value});setSelectedTime(true);}}/></label></div>
      <label className="assistant-check"><input type="checkbox" checked={selectedTime} onChange={e=>setSelectedTime(e.target.checked)}/> Use selected time for searches and status (otherwise check now). Bookings use the selected time.</label>
      {!history.length && <div className="assistant-suggestions"><p>Try asking</p>{suggestions.map(s=><button key={s} className="account-secondary" disabled={busy} onClick={()=>ask(s)}>{s}</button>)}</div>}
      <div className="assistant-history" role="log" aria-live="polite" aria-label="Conversation">
        {history.map((entry,index)=><article key={index} className={`assistant-message ${entry.role}`}><small>{entry.role==="user" ? "You" : "Library assistant"}</small>
          {entry.text && <p>{entry.text}</p>}
          {entry.booking && <button className="account-secondary" onClick={()=>onNavigate(entry.booking.id)}>Navigate to my seat</button>}
          {entry.result && <><p className="assistant-answer">{entry.result.message}</p>
            {entry.result.responseMode && <small>{entry.result.responseMode === "gemini" ? "Answered with Gemini" : "Local fallback"}</small>}
            {entry.result.startAt && <p className="assistant-muted">{new Date(entry.result.endAt)-new Date(entry.result.startAt)<=1 ? "Current status" : `${new Date(entry.result.startAt).toLocaleString()} – ${new Date(entry.result.endAt).toLocaleString()}`}</p>}
            {[...(entry.result.tables || []),...(entry.result.alternatives || [])].slice(0,expanded[`tables-${index}`] ? undefined : 5).map(t=><div className="assistant-result" key={t.tableId}>
              {entry.result.alternatives?.includes(t) && <small>Alternative</small>}
              <strong>{tableDisplayLabel({id:t.tableId,label:t.label})} · Floor {t.floorNumber}</strong>
              {t.availableCount != null && <span>{t.availableCount} available of {t.capacity} active seats</span>}
              {t.seats && <span>Available: {t.seats.map(s=>`S${s.number}`).join(", ")}</span>}
              <button className="account-secondary" disabled={busy} onClick={()=>discuss(t.tableId,null,t.floorNumber)}>Discuss table</button>
              {(t.seats?.length > 0 || t.seatId) && <button className="account-secondary" onClick={()=>onSelectSeat({seatId:t.seats?.[0]?.seatId || t.seatId,floorNumber:t.floorNumber})}>View table on map</button>}
              {t.seats && <div className="assistant-chips">{t.seats.map(s=><button key={s.seatId} disabled={busy} onClick={()=>discuss(t.tableId,s.seatId,t.floorNumber)}>S{s.number}</button>)}</div>}
            </div>)}
            {(entry.result.tables?.length || 0)+(entry.result.alternatives?.length || 0)>5 && <button className="account-link" onClick={()=>setExpanded({...expanded,[`tables-${index}`]:!expanded[`tables-${index}`]})}>{expanded[`tables-${index}`] ? "Show fewer tables" : "Show all matching tables"}</button>}
            {entry.result.byTable?.length > 0 && <p className="assistant-muted">{entry.result.byTable.map(t=>`${tableDisplayLabel({id:t.tableId,label:t.label})} · Floor ${t.floorNumber}: ${t.count}`).join(" | ")}</p>}
            {entry.result.kind==="seat-history" && <><div className="assistant-result-list">{entry.result.seats.slice(0,expanded[index] ? undefined : 20).map(s=><div className="assistant-result" key={s.seatId}>
              <strong>{tableDisplayLabel({id:s.tableId,label:s.label})} · S{s.number} · Floor {s.floorNumber}</strong>
              <span>{s.bookingCount} booking records · {s.active ? "Active seat" : "Inactive seat"}</span>
              {s.active && <button className="account-secondary" onClick={()=>onSelectSeat(s)}>View seat on map</button>}
            </div>)}</div>{entry.result.seats.length>20 && <button className="account-link" onClick={()=>setExpanded({...expanded,[index]:!expanded[index]})}>{expanded[index] ? "Show less" : `Show all ${entry.result.seats.length} seats`}</button>}</>}
            {entry.result.seats && entry.result.kind!=="seat-history" && <><div className="assistant-result-list">{[...new Set(entry.result.seats.map(s=>s.status || "available"))].map(status=>{
              const rows=entry.result.seats.filter(s=>(s.status || "available")===status);
              const visible=expanded[index] ? rows : rows.slice(0,20);
              return <div key={status}><h3 className="assistant-status-title">{status} · {rows.length}</h3>{visible.map(s=><div key={s.seatId} className="assistant-result">
              <strong>{tableDisplayLabel({id:s.tableId,label:s.label})} · S{s.number} · Floor {s.floorNumber}</strong>{s.status && <span>Status · {s.status}</span>}
              {entry.result.kind==="book" ? <button className="account-primary" disabled={busy} onClick={()=>confirmBooking(s,entry.result)}>Confirm booking</button> : <div className="account-actions">
                {(!s.status || s.status==="available") && <button className="account-secondary" onClick={()=>onSelectSeat(s)}>View seat</button>}
                <button className="account-secondary" disabled={busy} onClick={()=>discuss(s.tableId,s.seatId,s.floorNumber)}>Discuss</button></div>}
            </div>)}</div>;
            })}</div>{entry.result.seats.length>20 && <button className="account-link" onClick={()=>setExpanded({...expanded,[index]:!expanded[index]})}>{expanded[index] ? "Show less" : `Show all ${entry.result.seats.length} seats`}</button>}</>}
            {entry.result.bookings?.map(b=><div className="assistant-result" key={b.id}><strong>{b.tableLabel || b.tableId} · {b.seatNumber!=null ? `S${b.seatNumber}` : b.seatId} · Floor {b.floorNumber}</strong>
              <span>{new Date(b.startAt).toLocaleString()} – {new Date(b.endAt).toLocaleString()}</span>
              {b.status && <span>Status · {b.status.replaceAll("_"," ")}</span>}
              {entry.result.kind==="navigate" && <button className="account-secondary" onClick={()=>onNavigate(b.id)}>Navigate</button>}
              {entry.result.kind==="cancel" && !b.checkedInAt && <button className="account-secondary" disabled={busy} onClick={()=>cancelBooking(b)}>Cancel booking</button>}
            </div>)}
            {entry.result.entrances?.map(e=><button className="account-secondary" key={e.floorNumber} onClick={()=>onSelectSeat({floorNumber:e.floorNumber})}>View floor {e.floorNumber} plan</button>)}
          </>}
        </article>)}
        {busy && <p role="status">Library assistant is checking…</p>}
      </div>
      {error && <p className="account-error" role="alert">{error}</p>}
      <form className="assistant-compose" onSubmit={e=>{e.preventDefault();ask(message);}}><label htmlFor="assistant-question">Your question</label>
        <input id="assistant-question" required maxLength={500} value={message} onChange={e=>setMessage(e.target.value)} placeholder="Ask a question or follow up…"/>
        <button className="account-primary" disabled={busy || !message.trim()}>{busy ? "Working…" : "Ask assistant"}</button></form>
      <button className="account-link" onClick={onBookings}>My bookings</button>
    </section></main>;
}
