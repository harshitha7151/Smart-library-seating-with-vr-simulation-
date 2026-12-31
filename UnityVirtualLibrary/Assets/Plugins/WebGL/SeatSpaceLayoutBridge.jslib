mergeInto(LibraryManager.library, {
  SeatSpaceSimulationModeChanged: function (enabled) {
    window.dispatchEvent(new CustomEvent('seatspace-simulation-mode', { detail: { enabled: !!enabled } }));
  },
  SeatSpaceAnnounceLayoutBridge: function () {
    window.dispatchEvent(new Event('seatspace-layout-bridge-ready'));
  },
  SeatSpaceAnnounceNavigationBridge: function () {
    window.dispatchEvent(new Event('seatspace-navigation-bridge-ready'));
  },
  SeatSpaceNavigationStatus: function (bookingId, status, message) {
    window.parent.postMessage({ source: 'seatspace-unity', type: 'navigation-status',
      bookingId: UTF8ToString(bookingId), status: UTF8ToString(status), message: UTF8ToString(message) }, window.location.origin);
  }
});
