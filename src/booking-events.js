// Same-tab events and a short-lived cross-tab channel carry no booking details.
const eventName = "seatspace-booking-changed";

export function notifyBookingChanged() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(eventName));
  if ("BroadcastChannel" in window) {
    const channel = new BroadcastChannel(eventName);
    channel.postMessage("changed");
    channel.close();
  }
}

export function watchBookingChanges(callback) {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(eventName, callback);
  const channel = "BroadcastChannel" in window ? new BroadcastChannel(eventName) : null;
  if (channel) channel.onmessage = () => callback();
  return () => {
    window.removeEventListener(eventName, callback);
    channel?.close();
  };
}
