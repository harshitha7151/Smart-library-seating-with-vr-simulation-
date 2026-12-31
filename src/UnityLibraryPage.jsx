import { useEffect, useRef, useState } from "react";
import { apiRequest } from "./api";
import { tableDisplayLabel } from "./layoutLabels";
import BookedRoutePreview from "./BookedRoutePreview";
import { destinationKey, routeMatchesDestination } from "./booked-route";
import { watchBookingChanges } from "./booking-events";
import "./UnityLibraryPage.css";

const PLAYER_URL = "/unity-player.html";
const LOADER_URL = "/unity/Build/unity.loader.js";
const PLAYER_TIMEOUT_MS = 180_000;

export default function UnityLibraryPage({ user, bookingId, navigationStart = "entrance", onChooseStart, onHome, onOpenMap, onOpenBookings, onProfile, onLogout, onSignIn }) {
  const [playerState, setPlayerState] = useState("checking");
  const [playerMessage, setPlayerMessage] = useState("Checking the Unity WebGL build…");
  const [frameKey, setFrameKey] = useState(0);
  const timeoutRef = useRef(null);
  const frameRef = useRef(null);
  const bridgeReady = useRef(false);
  const [layoutNotice, setLayoutNotice] = useState("");
  const [destination, setDestination] = useState(null);
  const [navigationStatus, setNavigationStatus] = useState(null);
  const [navigationAcknowledged, setNavigationAcknowledged] = useState(false);
  const [navigationBridgeAvailable, setNavigationBridgeAvailable] = useState(false);
  const [destinationError, setDestinationError] = useState("");
  const [view, setView] = useState(bookingId ? "route" : "unity");
  const [preview, setPreview] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [routeError, setRouteError] = useState("");
  const [routeRevision, setRouteRevision] = useState(0);
  const destinationIdentity = destinationKey(destination);
  const destinationVerified = !bookingId || destination?.bookingId === bookingId;

  useEffect(() => {
    let active = true;
    bridgeReady.current = false;
    setDestination(null);
    setNavigationStatus(null);
    setNavigationAcknowledged(false);
    setNavigationBridgeAvailable(false);
    setDestinationError("");
    setPreview(null);
    setRouteError("");
    setView(bookingId ? "route" : "unity");
    if (!bookingId) return () => { active = false; };
    let sequence = 0;
    async function verify(clear = false) {
      const request = ++sequence;
      if (clear === true) { setDestination(null); setPreview(null); }
      try {
        const result = await apiRequest(`/api/navigation/bookings/${encodeURIComponent(bookingId)}?destinationOnly=1`);
        if (active && request === sequence) { setDestination(result); setDestinationError(""); }
      } catch (error) {
        if (active && request === sequence) {
          bridgeReady.current = false;
          setDestination(null); setPreview(null);
          setNavigationStatus(null); setNavigationAcknowledged(false); setNavigationBridgeAvailable(false);
          setDestinationError(error.status === 404 ? "This booking is no longer active. Navigation has been cleared." : error.message);
        }
      }
    }
    verify();
    const refresh = () => verify();
    const changed = () => verify(true);
    const timer = window.setInterval(refresh, 20_000);
    window.addEventListener("focus", refresh);
    const unwatch = watchBookingChanges(changed);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener("focus", refresh); unwatch(); };
  }, [bookingId]);

  useEffect(() => {
    let active = true;
    setPreview(null);
    setRouteError("");
    if (!bookingId || !destinationIdentity || !destinationVerified) { setPreviewLoading(false); return () => { active = false; }; }
    setPreviewLoading(true);
    async function load() {
      try {
        const route = await apiRequest(`/api/navigation/bookings/${encodeURIComponent(bookingId)}?start=${encodeURIComponent(navigationStart)}`);
        if (!routeMatchesDestination(route, destination)) throw new Error("The booking destination changed. Refresh the route.");
        const document = await apiRequest(`/api/floors/${route.floorNumber}/layout`);
        if (document.floorNumber !== route.floorNumber || String(document.layoutVersion) !== String(route.layoutVersion))
          throw new Error("The floor layout changed while calculating this route. Retry to use the latest layout.");
        if (active) setPreview({ route, layout: document.layout, tables: document.tables });
      } catch (error) {
        if (!active) return;
        if (error.status === 404 || error.status === 401) {
          setDestination(null); setPreview(null);
          setDestinationError(error.status === 404 ? "This booking is no longer active. Navigation has been cleared." : "Sign in again to verify your booking.");
        } else setRouteError(error.message);
      }
      finally { if (active) setPreviewLoading(false); }
    }
    load();
    return () => { active = false; };
    // The identity includes the seat, floor and coordinates. Status-only refreshes need no new route.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookingId, navigationStart, destinationIdentity, destinationVerified, routeRevision]);

  useEffect(() => {
    let active = true;
    let checking = false;
    let versions = null;
    async function checkLayouts() {
      if (checking || document.visibilityState !== "visible") return;
      checking = true;
      try {
        const results = await Promise.all([3, 4].map((floor) => apiRequest(`/api/floors/${floor}/layout/version`)));
        if (!active) return;
        const next = results.map((result) => String(result.layoutVersion)).join(",");
        if (versions !== null && next !== versions) {
          setRouteRevision((value) => value + 1);
          if (bridgeReady.current && frameRef.current?.contentWindow) {
            const previous = versions.split(",");
            results.forEach((result, index) => {
              if (String(result.layoutVersion) !== previous[index]) {
                frameRef.current.contentWindow.postMessage({ source: "seatspace-react", type: "layout-changed", floorNumber: result.floorNumber }, window.location.origin);
              }
            });
            setLayoutNotice("The library layout changed. The virtual library is refreshing.");
          } else if (frameRef.current) {
            bridgeReady.current = false;
            setLayoutNotice("The library layout changed. The virtual library is reloading.");
            setPlayerState("checking");
            setPlayerMessage("Refreshing the virtual library layout…");
            setFrameKey((value) => value + 1);
          }
        }
        versions = next;
      } catch { /* Retry when the connection returns. */ }
      finally { checking = false; }
    }
    checkLayouts();
    const timer = window.setInterval(checkLayouts, 20_000);
    window.addEventListener("focus", checkLayouts);
    window.addEventListener("online", checkLayouts);
    document.addEventListener("visibilitychange", checkLayouts);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener("focus", checkLayouts); window.removeEventListener("online", checkLayouts); document.removeEventListener("visibilitychange", checkLayouts); };
  }, []);

  useEffect(() => {
    if (view !== "unity" || !destinationVerified) return undefined;
    let active = true;
    const fail = (message) => {
      if (!active) return;
      clearTimeout(timeoutRef.current);
      setPlayerState("failed");
      setPlayerMessage(message);
    };
    const onMessage = (event) => {
      if (event.origin !== window.location.origin || event.source !== frameRef.current?.contentWindow || event.data?.source !== "seatspace-unity") return;
      if (event.data.type === "layout-bridge-ready") bridgeReady.current = true;
      if (event.data.type === "navigation-bridge-ready" && bookingId) {
        setNavigationBridgeAvailable(true);
        frameRef.current?.contentWindow?.postMessage({ source: "seatspace-react", type: "navigate-booking", bookingId, start: navigationStart }, window.location.origin);
      }
      if (event.data.type === "navigation-status" && event.data.bookingId === bookingId) {
        if (event.data.status === "received") setNavigationAcknowledged(true);
        else setNavigationStatus({ status: event.data.status, message: event.data.message });
      }
      if (event.data.type === "ready") {
        clearTimeout(timeoutRef.current);
        setPlayerState("ready");
        setPlayerMessage("Unity player ready.");
      } else if (event.data.type === "error") {
        fail(event.data.message || "The Unity player could not start.");
      } else if (event.data.type === "progress") {
        setPlayerState("loading");
        setPlayerMessage(`Loading the virtual library… ${Math.round((event.data.value || 0) * 100)}%`);
      }
    };

    window.addEventListener("message", onMessage);
    fetch(LOADER_URL, { method: "HEAD", credentials: "same-origin", cache: "no-store" })
      .then((response) => {
        if (!response.ok) throw new Error(`Unity loader returned HTTP ${response.status}.`);
        if (!active) return;
        setPlayerState("loading");
        setPlayerMessage("Loading the virtual library…");
        timeoutRef.current = window.setTimeout(() => {
          fail("The Unity player did not finish loading. Check WebGL support and the server's Brotli/MIME configuration, then retry.");
        }, PLAYER_TIMEOUT_MS);
      })
      .catch((error) => fail(error.message || "The Unity WebGL build is unavailable."));

    return () => {
      active = false;
      clearTimeout(timeoutRef.current);
      window.removeEventListener("message", onMessage);
    };
  }, [frameKey, bookingId, navigationStart, view, destinationVerified]);

  const retryPlayer = () => {
    bridgeReady.current = false;
    clearTimeout(timeoutRef.current);
    setPlayerState("checking");
    setPlayerMessage("Checking the Unity WebGL build…");
    setFrameKey((value) => value + 1);
  };
  const showFrame = view === "unity" && playerState !== "failed" && destinationVerified;
  function changeView(next) {
    if (next === view) return;
    bridgeReady.current = false;
    setNavigationAcknowledged(false);
    setNavigationBridgeAvailable(false);
    setNavigationStatus(null);
    setPlayerState("checking");
    setPlayerMessage("Checking the Unity WebGL build…");
    setView(next);
  }

  return (
    <main className="unity-page">
      <header className="unity-page-header">
        <button className="unity-brand" onClick={onHome}>SeatSpace</button>
        <div className="unity-page-actions">
          <button onClick={onOpenMap}>Seating plan</button>
          {user ? <>
            <button onClick={onOpenBookings}>My Bookings</button>
            <button onClick={onProfile}>Profile</button>
            <button onClick={onLogout}>Sign out</button>
          </> : <button onClick={onSignIn}>Student sign in</button>}
        </div>
      </header>

      <section className="unity-page-intro">
        <p className="tagline">RVCE LIBRARY · THIRD & FOURTH FLOORS</p>
        <h1>{bookingId ? "Navigate to your booked seat" : "Virtual Library"}</h1>
        <p>{bookingId ? "Use the floor route preview for directions, or open the Unity player." : "Walk through the generated floor, click a chair, check its live status and reserve it through SeatSpace."}</p>
        <p className="unity-desktop-help">Select Enter VR simulation in the player for on-screen arrows and the look pad. You can also use WASD, Q/E and right-drag to look. Click a chair to select it.</p>
        <p className="unity-mobile-help">Tap Enter VR simulation in the player for touch arrows and the look pad. Tap a chair to select it. Use Fullscreen and rotate your phone for a larger view.</p>
      </section>
      {layoutNotice && <p role="status">{layoutNotice}</p>}
      {bookingId && destinationVerified && <nav className="unity-view-switch" aria-label="Navigation view">
        <button type="button" aria-pressed={view === "route"} onClick={() => changeView("route")}>Route preview</button>
        <button type="button" aria-pressed={view === "unity"} onClick={() => changeView("unity")}>Unity player</button>
        <button type="button" onClick={onOpenBookings}>Manage booking</button>
      </nav>}
      {bookingId && destinationVerified && view === "route" && <BookedRoutePreview destination={destination}
        preview={preview} error={routeError} loading={previewLoading}
        onRetry={() => setRouteRevision((value) => value + 1)} onChooseStart={onChooseStart} />}
      {bookingId && destinationVerified && view === "unity" && <section className="unity-build-message" aria-live="polite">
        <strong>Booking confirmed · Floor {destination.floorNumber} · {tableDisplayLabel({ id: destination.tableId, label: destination.tableLabel })} · Seat {destination.seatNumber}</strong>
        {navigationStatus?.message && <p>{navigationStatus.message}</p>}
        {playerState === "ready" && !navigationBridgeAvailable && <p role="status">This Unity build does not announce booked-seat navigation support. Use Route preview for the verified directions.</p>}
        {navigationBridgeAvailable && !navigationAcknowledged && <p role="status">Waiting for Unity to acknowledge the booking destination…</p>}
        <button className="unity-primary" onClick={() => changeView("route")}>Open route preview</button>
      </section>}
      {bookingId && !destinationVerified && <section className="unity-build-message" role={destinationError ? "alert" : "status"}>
        <p>{destinationError || "Verifying your booked destination…"}</p>
        {destinationError && <button onClick={onOpenBookings}>Open My Bookings</button>}
      </section>}

      {showFrame ? <section className="unity-player-shell" aria-busy={playerState !== "ready"}>
        <iframe
          ref={frameRef}
          key={frameKey}
          className="unity-player-frame"
          title="SeatSpace virtual library"
          src={bookingId ? `${PLAYER_URL}?bookingId=${encodeURIComponent(bookingId)}&start=${encodeURIComponent(navigationStart)}` : PLAYER_URL}
          allow="fullscreen; gamepad"
          onError={() => {
            setPlayerState("failed");
            setPlayerMessage("The Unity player frame could not be loaded.");
          }}
        />
        {playerState !== "ready" && <div className="unity-player-status" role="status">
          <div className="unity-spinner" aria-hidden="true" />
          <p>{playerMessage}</p>
        </div>}
      </section> : view !== "unity" || !destinationVerified ? null : <section className="unity-build-message" role="alert">
        <h2>The Unity player could not load</h2>
        <p>{playerMessage}</p>
        <div className="unity-fallback-actions">
          <button className="unity-primary" onClick={retryPlayer}>Retry Unity</button>
          {bookingId && <button onClick={() => changeView("route")}>Open route preview</button>}
          <button onClick={onOpenMap}>Open the existing 3D map</button>
        </div>
      </section>}
    </main>
  );
}
