// Send movement directly to Unity so the controls work with touch and mouse.
function enableLibraryControls(canvas, instance) {
  const panel = document.getElementById("walk-controls");
  const toggle = document.getElementById("simulation-toggle");
  const status = document.getElementById("simulation-status");
  const held = new Map();
  let drag = null;
  let active = false;
  let pending = false;
  let timeout;
  const send = (method, value) => instance.SendMessage("SeatSpace Virtual Library", method, value);

  function movement() {
    const keys = [...held.values()];
    const axis = (positive, negative) => Number(keys.includes(positive)) - Number(keys.includes(negative));
    send("SetVirtualWalkInput", [axis("D", "A"), axis("W", "S"), axis("E", "Q")].join(","));
  }
  function release(id) {
    if (drag?.id === id) drag = null;
    if (held.delete(id)) movement();
  }
  function releaseAll() {
    drag = null;
    if (held.size) { held.clear(); movement(); }
  }
  function notice(message) {
    status.textContent = message;
    status.hidden = !message;
  }
  function setMode(enabled) {
    clearTimeout(timeout);
    pending = false;
    active = enabled;
    releaseAll();
    panel.hidden = !enabled;
    panel.open = true;
    toggle.disabled = false;
    toggle.textContent = enabled ? "Exit VR simulation" : "Enter VR simulation";
    toggle.setAttribute("aria-pressed", String(enabled));
    if (enabled) canvas.focus();
  }
  toggle.hidden = false;
  toggle.addEventListener("click", () => {
    if (pending) return;
    pending = true;
    toggle.disabled = true;
    notice(active ? "Exiting simulation…" : "Starting simulation…");
    timeout = setTimeout(() => {
      pending = false;
      toggle.disabled = false;
      notice("Simulation did not respond. Please try again.");
    }, 12000);
    try { send("SetBrowserSimulation", active ? "0" : "1"); }
    catch {
      clearTimeout(timeout);
      pending = false;
      toggle.disabled = false;
      notice("Simulation could not start. Please reload the player.");
    }
  });
  window.addEventListener("seatspace-simulation-mode", event => {
    const enabled = event.detail?.enabled === true;
    const failedToStart = pending && !active && !enabled;
    setMode(enabled);
    notice(failedToStart ? "VR simulation could not start. Try reloading the player." : "");
  });
  panel.addEventListener("pointerdown", event => {
    if (!active) return;
    const control = event.target.closest("[data-key], [data-look]");
    if (!control) return;
    event.preventDefault();
    canvas.focus();
    control.setPointerCapture(event.pointerId);
    if (control.dataset.key) {
      held.set(event.pointerId, control.dataset.key);
      movement();
    } else {
      drag = { id:event.pointerId, x:event.clientX, y:event.clientY };
    }
  });
  panel.addEventListener("pointermove", event => {
    if (drag?.id !== event.pointerId) return;
    send("AddVirtualLookInput", `${event.clientX - drag.x},${event.clientY - drag.y}`);
    drag = { id:event.pointerId, x:event.clientX, y:event.clientY };
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"])
    panel.addEventListener(type, event => release(event.pointerId));
  panel.addEventListener("keydown", event => {
    const key = event.target.closest("[data-key]")?.dataset.key;
    if (!active || !key || ![" ", "Enter"].includes(event.key)) return;
    event.preventDefault();
    if (!held.has("keyboard-" + key)) { held.set("keyboard-" + key, key); movement(); }
  });
  panel.addEventListener("keyup", event => {
    const key = event.target.closest("[data-key]")?.dataset.key;
    if (key && [" ", "Enter"].includes(event.key)) release("keyboard-" + key);
  });
  window.addEventListener("blur", releaseAll);
  document.addEventListener("visibilitychange", () => { if (document.hidden) releaseAll(); });
  canvas.addEventListener("contextmenu", event => event.preventDefault());
}
