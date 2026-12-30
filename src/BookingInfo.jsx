import { useEffect, useState } from "react";
import { apiRequest } from "./api";
import "./BookingInfo.css";

const clock = value => new Date(value).toLocaleTimeString([], {hour:"numeric", minute:"2-digit"});
const date = value => new Date(value).toLocaleDateString([], {weekday:"short", day:"numeric", month:"short"});
export const cutoff = b => Math.min(Date.parse(b.checkInDeadline),Date.parse(b.endAt));

export function BookingInfo({startAt,endAt}) {
  const [minutes,setMinutes] = useState(null);
  useEffect(() => {
    apiRequest("/api/booking-policy").then(p=>setMinutes(p.checkInGraceMinutes)).catch(()=>setMinutes(-1));
  },[]);
  const start = Date.parse(startAt), end = Date.parse(endAt);
  if (!(end > start)) return <p role="alert">Choose an end time after the start time.</p>;
  const deadline = Math.min(end,start+minutes*60000);
  return <div className="booking-info">
    <strong>{date(start)} · {clock(start)} – {date(end)!==date(start) && date(end)+" "}{clock(end)}</strong>
    <div>{Math.round((end-start)/60000)} minutes · Local time</div>
    {minutes == null ? "Loading check-in window…" : minutes < 0 ? "Check-in time unavailable. Check My Bookings after reserving." :
      <p>Check in through <b>My Bookings</b> from {clock(start)} to <b>{clock(deadline)}</b>. If you miss the deadline, your seat is released.</p>}
    Cancel in My Bookings before the start time if your plans change.
  </div>;
}

export function Reminder({page,onOpen}) {
  const [booking,setBooking] = useState(null);
  const [dismissed,setDismissed] = useState("");
  useEffect(()=>{
    let active = true, pending = false;
    async function refresh() {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const {bookings} = await apiRequest("/api/bookings/mine");
        const now = Date.now();
        const due = bookings.find(b=>b.status==="confirmed" && !b.checkedInAt &&
          Date.parse(b.startAt)<=now && now<cutoff(b));
        if (active) setBooking(due || null);
      } catch { if (active) setBooking(null); }
      finally { pending=false; }
    }
    refresh();
    const timer=setInterval(refresh,20000);
    document.addEventListener("visibilitychange",refresh);
    return ()=>{active=false;clearInterval(timer);document.removeEventListener("visibilitychange",refresh);};
  },[page]);
  if (!booking || Date.now()>=cutoff(booking)) return null;
  const urgent = cutoff(booking)-Date.now()<=120000;
  const key = booking.id+"-"+urgent;
  if (dismissed===key) return null;
  return <aside className="booking-reminder">
    <span role="status">{urgent?"Check-in closes soon":"Check-in is open"} · {booking.seatId}<br/>Check in by {clock(cutoff(booking))} to keep your seat.</span>
    <button onClick={onOpen}>My Bookings</button>
    <button aria-label="Dismiss reminder" onClick={()=>setDismissed(key)}>×</button>
  </aside>;
}

export function BookingAlert({bookings,now}) {
  const due=bookings.find(b=>b.status==="confirmed" && !b.checkedInAt && Date.parse(b.startAt)<=now && now<cutoff(b));
  if (!due) return null;
  return <p role="status" className="booking-info"><strong>{cutoff(due)-now<=120000?"Check-in closes soon":"Check-in is open"}</strong> · Select Check in for {due.seatId} by {clock(cutoff(due))} to keep your seat.</p>;
}
