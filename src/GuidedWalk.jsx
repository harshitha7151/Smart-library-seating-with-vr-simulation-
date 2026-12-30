import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useThree } from "@react-three/fiber";
import { mapSnapshot } from "./LibraryMap3D";
import { floor3, floor4, STATUS, buildSeatState } from "./scene3DData";
import FloorScene3D from "./FloorScene3D";
import FloorPlan from "./FloorPlan";

const noop = () => {};
function CameraLink({ viewer }) {
  const scene = useThree();
  useEffect(() => {
    viewer.current = scene;
    return () => { viewer.current = null; };
  }, [scene, viewer]);
  return null;
}

export default function GuidedWalk({ route, snapshot, onBack, onChange, onUnity }) {
  const floor = useMemo(() => mapSnapshot(snapshot, route.floorNumber === 4 ? floor4 : floor3, route.floorNumber), [snapshot, route]);
  const statuses = useMemo(() => buildSeatState(floor.tables, {}, STATUS.UNKNOWN), [floor]);
  const [show3D, setShow3D] = useState(() => !!document.createElement("canvas").getContext("webgl2"));
  const [paused, setPaused] = useState(false);
  const [arrived, setArrived] = useState(false);
  const path = useRef(null);
  const guidance = useRef(null);
  const marker = useRef(null);
  const viewer = useRef(null);
  const distance = useRef(0);
  const { points, destination, seatId } = route;

  useEffect(() => {
    // The SVG uses the same world units as the floor. Sample its segments
    // directly so the camera and map never cut across a corner.
    const line = path.current;
    const length = line.getTotalLength();
    let frame, last;
    function tick(now) {
      const dt = Math.min((now - (last ?? now)) / 1000, 0.25);
      last = now;
      if (!paused && (!show3D || viewer.current)) distance.current = Math.min(length, distance.current + dt * 1.05);
      const d = distance.current;
      let left = d;
      let index = 0;
      while (index < points.length - 1) {
        const a = points[index], b = points[index+1];
        const span = Math.hypot(b.x-a.x,b.z-a.z);
        if (left < span) { left = span-left; break; }
        left -= span;
        index++;
      }
      const nextTurn = route.steps[index+1]?.instruction;
      guidance.current.textContent = d >= length ? "Look for the green marker above your chair." :
        Math.ceil(length-d) + " m remaining" + (nextTurn ? " · " + nextTurn + " in " + left.toFixed(1) + " m" : " · Continue to your seat");
      const here = line.getPointAtLength(d);
      marker.current.setAttribute("transform", `translate(${here.x} ${here.y})`);
      if (viewer.current) {
        const { camera, invalidate } = viewer.current;
        const next = line.getPointAtLength(Math.min(length, d + 1.6));
        const blend = Math.max(0, 1 - (length - d) / 1.6);
        camera.position.set(here.x, 1.65, here.y);
        camera.lookAt(next.x + blend * (destination.x - next.x), 0.42,
          next.y + blend * (destination.z - next.y));
        invalidate();
      }
      if (d >= length) setArrived(true);
      if ((show3D && !viewer.current) || (!paused && d < length)) frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [paused, destination, show3D, arrived, points, route.steps]);

  function replay() {
    distance.current = 0;
    setPaused(false);
    setArrived(false);
  }

  return <main style={{background:"#f7f7f0",padding:"3vw",minHeight:"100vh",color:"#154639"}}>
    <p>Floor {route.floorNumber} · From {route.startLabel}</p>
    <strong ref={guidance}/>
    <h2 role="status">{arrived ? "Arrived at" : paused ? "Paused on the way to" : "Walking to"} {route.tableLabel} · {seatId}</h2>
    <div style={{position:"relative",height:"65vh",borderRadius:16,overflow:"hidden",background:"#e6f7fc"}}>
      {show3D && <Canvas frameloop="demand" dpr={1} camera={{near:0.03,fov:70}}
        onCreated={({gl}) => gl.domElement.addEventListener("webglcontextlost", () => setShow3D(false), {once:true})}>
        <color attach="background" args={["#e6f7fc"]}/>
        <ambientLight intensity={1.1}/>
        <directionalLight position={[10,20,10]} intensity={1.3}/>
        <FloorScene3D floorData={floor} seatState={statuses} selectedSeat={seatId} onSelect={noop} onSelectTable={noop}/>
        <mesh position={[destination.x,0.78,destination.z]} rotation={[Math.PI,0,0]}>
          <coneGeometry args={[0.11,0.24,16]}/><meshBasicMaterial color="#039865"/>
        </mesh>
        <CameraLink viewer={viewer}/>
      </Canvas>}
      <div style={{position:"absolute",right:0,top:0,width:show3D?"30%":"100%",height:show3D?"34%":"100%",pointerEvents:"none"}}>
        <FloorPlan floor={floor} selected={seatId} statuses={statuses} selectTable={noop} selectSeat={noop}>
          <polyline ref={path} points={[...points,points.at(-1)].map(p=>[p.x,p.z].join(",")).join(" ")} stroke="#166bcc" strokeWidth=".14" fill="none"/>
          <circle cx={destination.x} cy={destination.z} r=".43" stroke="#008252" strokeWidth=".14" fill="none"/>
          <circle ref={marker} r=".3" fill="#1458ce" stroke="white" strokeWidth=".09"/>
        </FloorPlan>
      </div>
    </div>
    <div style={{display:"flex",flexWrap:"wrap",gap:10,marginTop:16}}>
      {!arrived && <button className="account-primary" onClick={()=>setPaused(!paused)}>{paused?"Resume":"Pause"}</button>}
      <button className="account-secondary" onClick={replay}>Replay walk</button>
      <button className="account-secondary" onClick={onChange}>Change start</button>
      <button className="account-secondary" onClick={onUnity}>Manual Unity view</button>
      <button className="account-secondary" onClick={onBack}>Back to bookings</button>
    </div>
  </main>;
}
