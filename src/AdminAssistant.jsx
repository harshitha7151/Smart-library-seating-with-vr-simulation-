import { useState } from "react";
import { apiRequest } from "./api";
import { tableDisplayLabel } from "./layoutLabels";

const labelMatches = (table, name) => Boolean(name) && (table.id.toUpperCase() === name
  || table.id.toUpperCase().endsWith(`-${name}`) || tableDisplayLabel(table, true).toUpperCase() === name
  || String(table.label ?? "").split(/\s/)[0].toUpperCase() === name);
function suggestedSeats(table, count) {
  const [x,z] = table.position, [w,d] = table.dimensions, angle = table.rotation || 0;
  const used = new Set(table.seats.map((seat) => seat.number));
  const result = [];
  for (let i=0; i<100 && result.length<count; i++) {
    const number = i+1;
    if (used.has(number)) continue;
    const side = i%4, slot = Math.floor(i/4), offset = (slot%3-1)*0.5;
    const lx = side===0 ? -w-0.4 : side===1 ? w+0.4 : offset;
    const lz = side===2 ? -d-0.4 : side===3 ? d+0.4 : offset;
    const px=x+Math.cos(angle)*lx+Math.sin(angle)*lz, pz=z-Math.sin(angle)*lx+Math.cos(angle)*lz;
    if (table.seats.some((s) => Math.hypot(s.position.x-px,s.position.z-pz)<0.48) || result.some((s) => Math.hypot(s.position.x-px,s.position.z-pz)<0.48)) continue;
    result.push({ number, position: { x:px,z:pz,rotation: Math.atan2(Math.sin(angle + Math.atan2(lx,lz)),Math.cos(angle + Math.atan2(lx,lz))) } });
  }
  return result;
}

export default function AdminAssistant({ onChanged }) {
  const [command,setCommand]=useState("");
  const [proposal,setProposal]=useState(null);
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  async function prepare(event) {
    event.preventDefault(); setBusy(true); setProposal(null); setMessage("");
    try {
      const { parsed } = await apiRequest("/api/admin/assistant/interpret", { method:"POST",body:JSON.stringify({message:command}) });
      const floors = await Promise.all([3,4].map((n) => apiRequest(`/api/admin/layout/floors/${n}`)));
      const all = floors.flatMap((f) => f.tables.filter((t) => t.isActive).map((t) => ({...t,floor:f.floorNumber})));
      const versions = Object.fromEntries(floors.map((f) => [String(f.floorNumber),Number(f.layoutVersion)]));
      if (!parsed.operation) {
        if (parsed.intent === "search" && /\b(unavailable|blocked|reserved|booked|maintenance)\b/i.test(command)) {
          const matches = floors.filter((f) => !parsed.floor || f.floorNumber === parsed.floor).flatMap((f) =>
            f.tables.flatMap((t) => t.seats.filter((s) => !t.isActive || !s.isActive || s.bookingStatus !== "available")
              .map((s) => `Floor ${f.floorNumber} · ${tableDisplayLabel(t)} · S${s.number} · ${!t.isActive || !s.isActive ? "deactivated" : s.bookingStatus}`)));
          setMessage(matches.join(" | ") || "No unavailable seats were found.");
          return;
        }
        if (parsed.intent === "search") { setMessage(floors.filter((f) => !parsed.floor || f.floorNumber===parsed.floor).flatMap((f) => f.tables.filter((t) => t.isActive).map((t) => `${tableDisplayLabel(t)} · floor ${f.floorNumber} · ${t.seats.filter(s=>s.isActive).length} seats`)).join(" | ") || "No tables found."); return; }
        setMessage("Try Add six seats to T11, Move T8 to the fourth floor, or Deactivate seat S4 from T11."); return;
      }
      const find = (name) => all.filter((t) => labelMatches(t,name) && (!parsed.floor || t.floor===parsed.floor));
      if (!parsed.tables.length) { setMessage("Specify the table, for example Deactivate seat S4 from T11."); return; }
      const matches = find(parsed.tables[0]);
      // A floor in a move command is the destination, so resolve the source independently.
      const sources = parsed.operation === "move" ? all.filter((t) => labelMatches(t,parsed.tables[0])) : matches;
      if (sources.length!==1) { setMessage("Table is missing or ambiguous. Specify its floor and exact ID in the layout editor."); return; }
      const table=sources[0];
      if (parsed.operation === "add") {
        if (!parsed.count || parsed.count>32) { setMessage("Specify between 1 and 32 seats."); return; }
        const seats=suggestedSeats(table,parsed.count);
        if (seats.length!==parsed.count) { setMessage("Cannot suggest enough distinct positions. Use the layout editor."); return; }
        setProposal({ title:`Add ${seats.length} seats to ${tableDisplayLabel(table)} on floor ${table.floor}`, path:`/api/admin/layout/tables/${encodeURIComponent(table.id)}/seats`, method:"POST", body:{seats,expectedVersions:versions} });
      } else if (parsed.operation === "deactivate" && parsed.seat == null) {
        // Only an explicit, single-table command can deactivate a whole table.
        const wholeTable = /^(?:remove|deactivate)\s+(?:table\s+)?t\d+(?:\s+(?:on\s+)?(?:floor\s*[34]|(?:3rd|4th|third|fourth)\s+floor))?[.!]?$/i;
        if (!wholeTable.test(command.trim())) {
          setMessage("Specify one table (remove T25) or one seat (remove S4 from T25).");
          return;
        }
        const count = table.seats.filter(s => s.isActive).length;
        setProposal({
          title: `Deactivate table ${tableDisplayLabel(table)} on floor ${table.floor} and its ${count} active seats`,
          path: `/api/admin/layout/tables/${encodeURIComponent(table.id)}/deactivate`,
          method: "POST", body: { expectedVersions: versions },
        });
      } else if (parsed.operation === "deactivate") {
        const seat=table.seats.find((s) => s.number===parsed.seat && s.isActive);
        if (!seat) { setMessage("Specify an active seat number and its table."); return; }
        setProposal({title:`Deactivate ${seat.id}`,path:`/api/admin/layout/seats/${encodeURIComponent(seat.id)}/deactivate`,method:"POST",body:{expectedVersions:versions}});
      } else if (parsed.seat) {
        const seat=table.seats.find((s) => s.number===parsed.seat && s.isActive);
        const targets=all.filter((t) => labelMatches(t,parsed.tables[1] || ""));
        if (!seat || targets.length!==1) { setMessage("Specify the source seat and destination table unambiguously."); return; }
        const target=targets[0];
        const number=Array.from({length:100},(_,i)=>i+1).find((n)=>!target.seats.some((s)=>s.number===n));
        if (!number) { setMessage("The destination has no free seat numbers."); return; }
        setProposal({title:`Move ${seat.id} to ${tableDisplayLabel(target)}, floor ${target.floor}`,path:`/api/admin/layout/seats/${encodeURIComponent(seat.id)}`,method:"PATCH",
          body:{tableId:target.id,number,position:{...seat.position,x:target.position[0]+seat.position.x-table.position[0],z:target.position[1]+seat.position.z-table.position[1]},expectedVersions:versions}});
      } else {
        if (!parsed.floor) { setMessage("Specify the destination floor and enter its verified coordinates below."); return; }
        setProposal({title:`Move ${tableDisplayLabel(table)} to floor ${parsed.floor}`,path:`/api/admin/layout/tables/${encodeURIComponent(table.id)}`,method:"PATCH",needsPosition:true,
          body:{targetFloorNumber:parsed.floor,position:["",""],expectedVersions:versions}});
      }
      setMessage("Review the exact proposed change. The server will validate it again on confirmation.");
    } catch (failure) { setMessage(failure.message); }
    finally { setBusy(false); }
  }
  async function confirm() {
    if (!proposal || !window.confirm(proposal.title + "?")) return;
    if (proposal.needsPosition && proposal.body.position.some((v)=>v === "" || !Number.isFinite(Number(v)))) { setMessage("Enter both verified destination coordinates."); return; }
    setBusy(true);
    try {
      const body={...proposal.body, confirmed:true, ...(proposal.needsPosition ? {position:proposal.body.position.map(Number)} : {})};
      await apiRequest(proposal.path,{method:proposal.method,body:JSON.stringify(body)});
      setProposal(null); setMessage("Change saved."); onChanged();
    } catch (failure) { setMessage(failure.message); }
    finally { setBusy(false); }
  }
  return <section className="alp-section"><h2>Admin assistant</h2><form className="alp-form" onSubmit={prepare}>
    <label>Layout command<input value={command} disabled={busy} onChange={(e)=>{setCommand(e.target.value); setProposal(null); setMessage("");}} required maxLength="500" placeholder="Add six seats to T11" /></label>
    <button className="alp-secondary" disabled={busy}>Prepare proposal</button></form>
    {message && <p role="status">{message}</p>}
    {proposal && <><h3>{proposal.title}</h3>{proposal.needsPosition && [0,1].map((i)=><label key={i}>Verified destination {i ? "Z" : "X"}<input type="number" step="any" value={proposal.body.position[i]} onChange={(e)=>{const position=[...proposal.body.position];position[i]=e.target.value;setProposal({...proposal,body:{...proposal.body,position}});}} /></label>)}
      <pre>{JSON.stringify(proposal.body,null,2)}</pre><button className="alp-primary" disabled={busy} onClick={confirm}>Confirm change</button> <button className="alp-secondary" onClick={()=>setProposal(null)}>Cancel</button></>}
  </section>;
}
