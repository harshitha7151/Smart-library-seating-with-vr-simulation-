// Pixel-derived model of the approved third-floor reference image.
export const STATUS = { AVAILABLE: "available", BOOKED: "booked", OCCUPIED: "occupied", UNAVAILABLE: "unavailable", SELECTED: "selected", UNKNOWN: "unknown" };
const sx = x => (x - 680) / 50;
const sz = z => (z - 400) / 50;
const zone = (id, x1, z1, x2, z2, color, y=0) => ({ id, x:(sx(x1)+sx(x2))/2, z:(sz(z1)+sz(z2))/2, w:sx(x2)-sx(x1), d:sz(z2)-sz(z1), color, y });
const wall = (x1,z1,x2,z2) => ({x1:sx(x1),z1:sz(z1),x2:sx(x2),z2:sz(z2)});
function chairsAround(seats,w,d) {
  const a=[];
  const push=(x,z,rot)=>a.push([x,z,rot]);
  if(seats===4){push(0,-d/2-.25,Math.PI);push(0,d/2+.25,0);push(-w/2-.25,0,-Math.PI/2);push(w/2+.25,0,Math.PI/2);return a;}
  if(seats===14){for(let i=0;i<6;i++){let x=-w/2+(i+1)*w/7;push(x,-d/2-.24,Math.PI);push(x,d/2+.24,0);}push(-w/2-.26,0,-Math.PI/2);push(w/2+.26,0,Math.PI/2);return a;}
  if(seats===8 && d>w){
    for(let i=0;i<3;i++){let z=-d/2+(i+1)*d/4;push(-w/2-.24,z,-Math.PI/2);push(w/2+.24,z,Math.PI/2);}
    push(0,-d/2-.24,Math.PI);push(0,d/2+.24,0);return a;
  }
  for(let i=0;i<3;i++){let x=-w/2+(i+1)*w/4;push(x,-d/2-.24,Math.PI);push(x,d/2+.24,0);}push(-w/2-.25,0,-Math.PI/2);push(w/2+.25,0,Math.PI/2);return a;
}
function table(id,label,seats,x,z,w,d,outdoor=false){const halfW=w/100,halfD=d/100;return {id,label,seats,pos:[sx(x),sz(z)],size:[halfW,halfD],outdoor,chairPositions:chairsAround(seats,halfW,halfD).map(p=>[p[0],p[1],p[2]])};}
const tables=[];
[["T1",200], ["T2",295], ["T3",393], ["T4",490], ["T5",605]].forEach(([id,y])=>tables.push(table(id,id+"\n(4)",4,170,y,60,60,true)));
[["T7",220,400],["T8",300,400],["T9",375,400],["T10",220,530],["T11",300,530],["T14",375,530]].forEach(([id,y,x])=>tables.push(table(id,id+"\n(4)",4,x,y,58,48)));
tables.push(table("T6","T6\n(14)",14,460,455,200,48));
[["T12",493],["T13",554],["T15",615],["T16",677],["T24",740]].forEach(([id,y])=>tables.push(table(id,id+"\n(8)",8,862,y,56,54)));
[["T17",964],["T18",1024],["T19",1081],["T20",1140],["T21",1192],["T22",1250],["T23",1305]].forEach(([id,x])=>tables.push(table(id,id+"\n(8)",8,x,375,54,68,true)));
const floorZones=[zone("left-patio",19,100,272,752,"#bfc0bf",0.004),zone("main-hall",272,80,742,500,"#fff8df"),zone("main-east",742,80,922,478,"#fff8df"),zone("bookshelf-wing",288,500,625,650,"#fff8df"),zone("south-corridor",742,478,951,779,"#fff8df"),zone("garden-patio",922,248,1342,506,"#bfc0bf",0.004),zone("shelf-room",951,60,1313,236,"#fff8df")];
const wallSegments=[
wall(272,80,687,80),wall(687,60,772,60),wall(835,60,951,60),wall(951,36,1313,36),wall(1313,36,1313,238),wall(951,236,1313,236),wall(951,60,951,236),
wall(272,80,272,134),wall(272,167,272,263),wall(272,296,272,393),wall(272,426,272,650),wall(272,650,625,650),
 wall(345,94,520,94),wall(345,94,345,165),wall(345,180,435,180),wall(463,180,520,180),wall(520,94,520,180),
 wall(520,180,560,180),wall(588,180,688,180),wall(688,60,688,180),
// Keep the reception-side corridor open to the main hall.
wall(608,181,608,400),wall(742,779,815,779),wall(951,506,951,779),wall(815,779,951,779),
wall(950,236,950,248),wall(950,506,950,650),wall(275,500,625,500),wall(289,512,607,512),wall(289,650,625,650)
];
const doors=[
 {id:"entry-left",x:sx(772),z:sz(61),width:.62,rotation:Math.PI/2},{id:"entry-right",x:sx(835),z:sz(61),width:.62,rotation:-Math.PI/2},
 {id:"office",x:sx(435),z:sz(180),width:.56,rotation:-Math.PI/2},
 {id:"washroom",x:sx(560),z:sz(180),width:.56,rotation:-Math.PI/2},
 {id:"patio-door-north",x:sx(272),z:sz(134),width:.58,rotation:0},
 {id:"patio-door-middle",x:sx(272),z:sz(263),width:.58,rotation:0},
 {id:"patio-door-south",x:sx(272),z:sz(393),width:.58,rotation:0},
 {id:"shelf-room",x:sx(951),z:sz(158),width:.62,rotation:0}
];
const fences=[
 [19,100,288,100],[288,100,288,752],[288,752,19,752],[19,752,19,100],
 [922,248,1342,248],[1342,248,1342,506],[1342,506,922,506],[922,506,922,248]
].map(([x1,z1,x2,z2])=>wall(x1,z1,x2,z2));
const roomLabels=[{id:"office",label:"Office",x:sx(434),z:sz(130),color:"#1737b5"},{id:"washrooms",label:"Washrooms",x:sx(608),z:sz(130),color:"#1737b5"}];
const shelves=[{x:sx(1117),z:sz(80),w:5.3,d:.5},{x:sx(1117),z:sz(121),w:5.3,d:.5},{x:sx(1117),z:sz(158),w:5.3,d:.5},{x:sx(1117),z:sz(199),w:5.3,d:.5},{x:sx(447),z:sz(537),w:6.3,d:.48},{x:sx(447),z:sz(579),w:6.3,d:.48},{x:sx(447),z:sz(622),w:6.3,d:.48},{x:sx(28),z:sz(426),w:.48,d:11.2},{x:sx(710),z:sz(128),w:.46,d:2.1}];
const plants=[];
[52,102,153,205,257,309,361,414,466,521,575,628,681,731].forEach(y=>plants.push({x:sx(55),z:sz(y),scale:.9}));
[52,102,153,205,257,309,361,414,466,521,575,628,681,731].forEach(y=>plants.push({x:sx(247),z:sz(y),scale:.9}));
[82,124,166,208,250].forEach(x=>plants.push({x:sx(x),z:sz(107),scale:.9},{x:sx(x),z:sz(743),scale:.9}));
[944,998,1052,1107,1162,1217,1272,1325].forEach(x=>plants.push({x:sx(x),z:sz(266),scale:.85},{x:sx(x),z:sz(487),scale:.85}));
[620,800].forEach(x=>plants.push({x:sx(x),z:sz(456),scale:.72}));
const furniture={reception:{pos:[sx(710),sz(446)],size:[156/50,48/50]},sofa:{pos:[sx(883),sz(158)],size:[64/50,125/50]}};
export const floor3={id:"floor-3",label:"3rd Floor",floorZones,wallSegments,doors,fences,roomLabels,shelves,plants,tables,entrance:{pos:[sx(804),sz(48)],label:"Entrance"},furniture,cameraDefault:{position:[0,20,24],target:[0,0,0]}};
export function buildSeatState(layoutTables,statuses={},fallback=STATUS.UNAVAILABLE){const state={};for(const t of layoutTables){const ids=Array.isArray(t.seatRecords)?t.seatRecords.map((seat)=>seat.id):Array.from({length:t.seats},(_,i)=>t.id+"-S"+(i+1));for(const id of ids)state[id]=statuses[id]??fallback;}return state;}

// Reference-derived 4th-floor layout. Pixel coordinates use the attached plan
// (1536×1024), converted at the same 50 px/metre scale as floor 3.
const f4x = x => (x - 800) / 50;
const f4z = y => (y - 500) / 50;
const f4zone = (id, x1, y1, x2, y2, color = "#fff3d9") => ({
  id, x: (f4x(x1) + f4x(x2)) / 2, z: (f4z(y1) + f4z(y2)) / 2,
  w: (x2 - x1) / 50, d: (y2 - y1) / 50, color,
});
const f4wall = (x1, y1, x2, y2) => ({ x1: f4x(x1), z1: f4z(y1), x2: f4x(x2), z2: f4z(y2) });
function f4Table(id, label, x, y, w, d, chairPoints, { outdoor = false, round = false, displayTable = true } = {}) {
  const pos = [f4x(x), f4z(y)];
  const chairPositions = chairPoints.map(([cx, cy, rotation]) => [f4x(cx) - pos[0], f4z(cy) - pos[1], rotation]);
  return { id, label, seats: chairPositions.length, pos, size: [w / 100, d / 100], outdoor, round, displayTable, chairPositions };
}
const upperSeats = [
  ...Array.from({ length: 12 }, (_, i) => [580 + i * 48, 35, 0]),
  ...Array.from({ length: 11 }, (_, i) => [580 + i * 53, 302, Math.PI]),
  ...Array.from({ length: 4 }, (_, i) => [514, 102 + i * 45, -Math.PI / 2]),
  ...Array.from({ length: 4 }, (_, i) => [1122, 102 + i * 45, Math.PI / 2]),
];
const fourChairSide = (cx, cy, side = 1) => [
  [cx - side * 48, cy - 19, -Math.PI / 2], [cx - side * 48, cy + 19, -Math.PI / 2],
  [cx + side * 48, cy - 19, Math.PI / 2], [cx + side * 48, cy + 19, Math.PI / 2],
];
const sixChairLong = (cx, cy) => [
  ...Array.from({ length: 3 }, (_, i) => [cx - 28, cy - 40 + i * 40, -Math.PI / 2]),
  ...Array.from({ length: 3 }, (_, i) => [cx + 28, cy - 40 + i * 40, Math.PI / 2]),
];
const fourChairRound = (cx, cy) => [[cx, cy - 43, 0], [cx + 43, cy, Math.PI / 2], [cx, cy + 43, Math.PI], [cx - 43, cy, -Math.PI / 2]];

const floor4Zones = [
  f4zone("upper-study", 484, 4, 1203, 337),
  f4zone("main-library", 263, 338, 1038, 911),
  f4zone("east-passage", 1038, 451, 1238, 842),
  f4zone("bag-area", 125, 349, 275, 606),
  // The labeled Glass Room occupies the lower-right enclosed room; the room
  // with the visible T table above it remains part of the library layout.
  f4zone("hod-office", 1238, 738, 1490, 839, "#e9f5f4"),
  f4zone("washroom", 1010, 842, 1490, 927, "#eee9e1"),
];
const floor4Walls = [
  // Upper study perimeter, including the opening toward the main library.
  f4wall(502, 4, 1170, 4), f4wall(1170, 4, 1201, 23), f4wall(1201, 23, 1201, 315),
  f4wall(1201, 315, 1174, 337), f4wall(1174, 337, 780, 337), f4wall(685, 337, 500, 337),
  f4wall(500, 337, 478, 313), f4wall(478, 313, 478, 28), f4wall(478, 28, 502, 4),
  // Bag room and its rounded lower corner represented by short wall segments.
  f4wall(125, 349, 180, 349), f4wall(263, 349, 598, 349), f4wall(125, 349, 125, 575),
  f4wall(125, 575, 146, 603), f4wall(146, 603, 226, 603), f4wall(226, 603, 255, 585), f4wall(255, 585, 275, 554),
  // Two offices below the upper room.
  f4wall(268, 351, 426, 351), f4wall(426, 351, 426, 451), f4wall(268, 451, 301, 451), f4wall(354, 451, 426, 451),
  f4wall(444, 351, 598, 351), f4wall(444, 351, 444, 451), f4wall(444, 451, 476, 451), f4wall(529, 451, 598, 451), f4wall(598, 351, 598, 451),
  // Main library right-side partitions, HOD office, and washroom.
  f4wall(829, 339, 829, 447), f4wall(889, 339, 889, 451), f4wall(889, 451, 1038, 451),
  f4wall(1038, 451, 1202, 451), f4wall(1202, 451, 1202, 583), f4wall(1202, 583, 1238, 583),
  f4wall(1238, 583, 1238, 839), f4wall(1238, 839, 1490, 839), f4wall(1490, 839, 1490, 504),
  f4wall(1490, 504, 1270, 504), f4wall(1270, 504, 1242, 526), f4wall(1242, 526, 1242, 716),
  f4wall(1242, 716, 1265, 738), f4wall(1265, 738, 1490, 738),
  f4wall(1010, 842, 1043, 842), f4wall(1100, 842, 1490, 842), f4wall(1010, 842, 1010, 912),
  f4wall(1010, 912, 1030, 927), f4wall(1030, 927, 1490, 927),
  // Entrance opening at the south edge.
  f4wall(263, 911, 646, 911), f4wall(773, 911, 934, 911), f4wall(934, 911, 980, 927),
];
const floor4Doors = [
  { id: "floor4-main-entry", x: f4x(710), z: f4z(338), width: 1.15, rotation: 0 },
  { id: "floor4-bag", x: f4x(264), z: f4z(478), width: 0.9, rotation: Math.PI / 2 },
  { id: "floor4-office-1", x: f4x(328), z: f4z(451), width: 0.9, rotation: Math.PI },
  { id: "floor4-office-2", x: f4x(502), z: f4z(451), width: 0.9, rotation: Math.PI },
  { id: "floor4-hod", x: f4x(1242), z: f4z(640), width: 0.95, rotation: Math.PI / 2 },
  { id: "floor4-washroom", x: f4x(1070), z: f4z(842), width: 0.9, rotation: 0 },
];
const floor4Plants = [[526,36],[1126,36],[520,286],[1124,286],[623,356],[801,356],[313,551],[318,645],[319,727],[622,587],[798,587],[622,868],[800,868],[1275,543],[1448,543],[1446,710]].map(([x,y]) => ({ x:f4x(x), z:f4z(y), scale:0.8 }));
const floor4Shelves = [
  { x:f4x(543), z:f4z(644), w:1.42, d:4.25 }, // freestanding central shelving
  { x:f4x(157), z:f4z(478), w:0.34, d:2.7 }, // bag-area storage
  { x:f4x(843), z:f4z(18), w:12.8, d:0.3 }, // upper room perimeter ledge, inside the north wall
];
const floor4Tables = [
  f4Table("F4-UPPER-1", "", 688, 125, 95, 126, [[642,80,-Math.PI/2],[642,123,-Math.PI/2],[642,166,-Math.PI/2],[734,80,Math.PI/2],[734,123,Math.PI/2],[734,166,Math.PI/2]]),
  f4Table("F4-UPPER-2", "", 688, 242, 95, 91, [[642,210,-Math.PI/2],[642,242,-Math.PI/2],[642,274,-Math.PI/2],[734,210,Math.PI/2],[734,242,Math.PI/2],[734,274,Math.PI/2]]),
  f4Table("F4-UPPER-3", "", 950, 125, 95, 126, [[904,80,-Math.PI/2],[904,123,-Math.PI/2],[904,166,-Math.PI/2],[996,80,Math.PI/2],[996,123,Math.PI/2],[996,166,Math.PI/2]]),
  f4Table("F4-UPPER-4", "", 950, 242, 95, 91, [[904,210,-Math.PI/2],[904,242,-Math.PI/2],[904,274,-Math.PI/2],[996,210,Math.PI/2],[996,242,Math.PI/2],[996,274,Math.PI/2]]),
  f4Table("F4-PERIMETER", "", 800, 170, 0, 0, upperSeats, { displayTable:false }),
  f4Table("F4-OPEN-1", "", 402, 569, 72, 116, sixChairLong(402, 569)),
  f4Table("F4-OPEN-2", "", 402, 692, 72, 116, sixChairLong(402, 692)),
  f4Table("F4-ROUND-1", "", 711, 445, 44, 44, fourChairRound(711, 445), { round:true }),
  f4Table("F4-ROUND-2", "", 711, 569, 44, 44, fourChairRound(711, 569), { round:true }),
  ...[485, 565, 646, 725, 801].map((y, i) => f4Table(`F4-T${i + 1}`, "T", 1122, y, 58, 62, fourChairSide(1122, y), { displayTable:true })),
];
export const floor4 = {
  id:"floor-4", label:"4th Floor", floorZones:floor4Zones, wallSegments:floor4Walls,
  doors:floor4Doors, fences:[], roomLabels:[
    { id:"bag", label:"Bag Area", x:f4x(201), z:f4z(477), color:"#1737b5" },
    { id:"office-1", label:"Office", x:f4x(350), z:f4z(405), color:"#1737b5" },
    { id:"office-2", label:"Office", x:f4x(520), z:f4z(405), color:"#1737b5" },
    { id:"hod", label:"Librarian / Library\nHOD Office", x:f4x(1365), z:f4z(779), color:"#1737b5" },
    { id:"washroom", label:"Washroom", x:f4x(1250), z:f4z(886), color:"#1737b5" },
  ], shelves:floor4Shelves, plants:floor4Plants, tables:floor4Tables,
  entrance:{ pos:[f4x(710), f4z(925)], label:"Entrance" },
  furniture:{
    reception:{ pos:[f4x(925),f4z(478)], size:[4.7,1.1] }, sofa:null,
    screen:{ pos:[f4x(1155),f4z(160)], size:[1.25,3.2] },
  },
  cameraDefault:{ position:[0,22,28], target:[0,0,0] }, fitBounds:[30,21],
  designNotes:"Reference-derived proportions. Physical table labels and measured dimensions are not supplied in the image; F4 codes are stable internal IDs, and table counts are inferred from visible furniture silhouettes.",
};
