import { useMemo } from "react";
import { floor3,floor4 } from "./scene3DData";
import { mapSnapshot } from "./LibraryMap3D";
import FloorPlan from "./FloorPlan";
const noop=()=>{};
export default function RoutePreview({route,snapshot}) {
 const floor=useMemo(()=>mapSnapshot(snapshot,route.floorNumber===4?floor4:floor3,route.floorNumber),[snapshot,route]);
 const statuses=Object.fromEntries(floor.tables.flatMap(t=>(t.seatRecords||[]).map(s=>[s.id,"available"])));
 return <div className="nav-preview"><FloorPlan floor={floor} statuses={statuses} selected={route.seatId} selectSeat={noop} selectTable={noop}>
  <polyline points={route.points.map(p=>p.x+","+p.z).join(" ")} fill="none" stroke="#087b59" strokeWidth=".16" strokeLinecap="round" strokeLinejoin="round"/>
  <circle cx={route.points[0].x} cy={route.points[0].z} r=".32" fill="#166bcc" stroke="white" strokeWidth=".08"/>
  <circle cx={route.destination.x} cy={route.destination.z} r=".4" fill="#07845e" stroke="white" strokeWidth=".08"/>
 </FloorPlan></div>
}
