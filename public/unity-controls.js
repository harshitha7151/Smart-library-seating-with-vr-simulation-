// Adapt the bundled WebGL player's existing WASD and right-drag inputs.
function enableLibraryControls(canvas, instance) {
  const panel = document.getElementById("walk-controls");
  panel.hidden = false;
  if (window.matchMedia?.("(pointer: coarse)")?.matches || window.innerWidth <= 700) panel.open = false;
  const shortcuts = document.getElementById("walk-keys");
  shortcuts.addEventListener("change", () => {
    for (const id of [...held.keys()]) if (typeof id === "string") release(id);
    canvas.focus();
  });
  const bindings = {ArrowUp:"W", ArrowDown:"S", ArrowLeft:"A", ArrowRight:"D", KeyQ:"Q", KeyE:"E"};
  const held = new Map();
  const send = (method, value) => instance.SendMessage("SeatSpace Virtual Library", method, value);
  function updateTouchMovement() {
    const keys = [...held.entries()].filter(([id]) => typeof id === "number").map(([, key]) => key);
    const axis = (positive, negative) => Number(keys.includes(positive)) - Number(keys.includes(negative));
    send("SetVirtualWalkInput", [axis("D", "A"), axis("W", "S"), axis("E", "Q")].join(","));
  }
  const turning = key => key === "Q" || key === "E" || key === "look";
  let x = 0, y = 0, drag, frame, last;
  function mouse(type, dx=0, dy=0) {
    if (type === "mousedown") {
      const rect = canvas.getBoundingClientRect();
      x = rect.left + rect.width * 0.34;
      y = rect.top + rect.height / 2;
    }
    x += dx;
    y += dy;
    canvas.dispatchEvent(new MouseEvent(type, { bubbles:true, cancelable:true, view:window,
      button:type === "mousemove" ? 0 : 2, buttons:type === "mouseup" ? 0 : 2,
      clientX:x, clientY:y, screenX:x, screenY:y, movementX:dx, movementY:dy }));
  }
  function rotate(now) {
    const keys = [...held.values()];
    const sign = Number(keys.includes("E")) - Number(keys.includes("Q"));
    if (sign) mouse("mousemove", sign * Math.round(Math.min(40, now-last)*0.42));
    last = now;
    frame = requestAnimationFrame(rotate);
  }
  function change(source, key) {
    const previous = held.get(source);
    if (previous === key) return;
    if (typeof source === "number") {
      if (key) held.set(source, key);
      else held.delete(source);
      updateTouchMovement();
      return;
    }
    const before = new Set(held.values());
    if (key) held.set(source,key);
    else held.delete(source);
    const after = new Set(held.values());
    for (const letter of "WASD") {
      if (before.has(letter) === after.has(letter)) continue;
      const code = letter.charCodeAt(0);
      canvas.dispatchEvent(new KeyboardEvent(after.has(letter) ? "keydown" : "keyup", {
        bubbles:true, cancelable:true, key:letter.toLowerCase(),code:"Key"+letter,keyCode:code,which:code
      }));
    }
    if (![...before].some(turning) && [...after].some(turning)) {
      mouse("mousedown");
      last = performance.now();
      frame = requestAnimationFrame(rotate);
    } else if ([...before].some(turning) && ![...after].some(turning)) {
      cancelAnimationFrame(frame);
      mouse("mouseup");
    }
  }
  for (const type of ["keydown","keyup"]) window.addEventListener(type, e => {
    if (!shortcuts.checked || !bindings[e.code] || e.ctrlKey || e.metaKey || e.altKey ||
        (e.target !== canvas && e.target !== document.body && !held.has(e.code))) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    change(e.code,type === "keydown" ? bindings[e.code] : undefined);
  }, true);
  panel.addEventListener("pointerdown", e => {
    const el = e.target.closest("[data-key], [data-look]");
    if (!el) return;
    e.preventDefault();
    canvas.focus();
    el.setPointerCapture(e.pointerId);
    if (el.dataset.key) change(e.pointerId,el.dataset.key);
    else {
      drag = e;
      change(e.pointerId,"look");
    }
  });
  panel.addEventListener("pointermove", e => {
    if (drag?.pointerId !== e.pointerId) return;
    send("AddVirtualLookInput", `${e.clientX-drag.clientX},${e.clientY-drag.clientY}`);
    drag = e;
  });
  function release(id) {
    if (drag?.pointerId === id) drag = null;
    change(id);
  }
  panel.addEventListener("lostpointercapture", e => release(e.pointerId));
  window.addEventListener("blur", () => [...held.keys()].forEach(release));
  canvas.addEventListener("contextmenu", e => e.preventDefault());
}
