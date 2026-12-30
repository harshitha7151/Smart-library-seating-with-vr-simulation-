const colors = { available: "#2475cf", booked: "#ef9941", occupied: "#d84555", selected: "#16b988" };

export default function FloorPlan({ floor, statuses, selected, selectSeat, selectTable, children }) {
  const zones = floor.floorZones;
  const x = Math.min(...zones.map(z => z.x - z.w/2)) - 1;
  const y = Math.min(...zones.map(z => z.z - z.d/2)) - 1;
  const width = Math.max(...zones.map(z => z.x + z.w/2)) - x + 1;
  const height = Math.max(...zones.map(z => z.z + z.d/2)) - y + 1;
  return <svg aria-label={floor.label + " seating plan"} viewBox={[x,y,width,height].join(" ")}
    style={{position:"absolute",inset:0,width:"100%",height:"100%",background:"#e6f7fc"}}>
    {zones.map(z => <rect key={z.id} x={z.x-z.w/2} y={z.z-z.d/2} width={z.w} height={z.d} fill={z.color || "#fff5dd"}/>)}
    {floor.wallSegments.map((w,i) => <line key={i} x1={w.x1} y1={w.z1} x2={w.x2} y2={w.z2} stroke="#273542" strokeWidth=".16"/>)}
    {floor.tables.map(t => {
      const [cx,cz] = t.pos, [w,d] = t.size;
      return <g key={t.id} style={{cursor:"pointer"}}>
        {t.displayTable !== false && <g transform={`translate(${cx} ${cz}) rotate(${-(t.rotation || 0)*180/Math.PI})`}
          onClick={() => selectTable(t.id)}>
          <rect x={-w} y={-d} width={2*w} height={2*d} rx=".08" fill="#d7ad78" stroke="#946639" strokeWidth=".04"/>
          <text textAnchor="middle" dominantBaseline="central" fontSize=".26">{t.label || t.id}</text>
        </g>}
        {t.seatRecords?.map(s => <circle key={s.id} cx={s.position.x} cy={s.position.z} r=".195"
          fill={colors[selected === s.id ? "selected" : statuses[s.id]] || "#788795"} stroke="white" strokeWidth=".045"
          onClick={() => selectSeat(s.id)}><title>{t.label} · S{s.number} · {statuses[s.id]}</title></circle>)}
      </g>;
    })}
    {children}
  </svg>;
}
