import { Reminder } from "./BookingInfo";
import { lazy, Suspense, useEffect, useState } from "react";
import "./App.css";
import { apiRequest } from "./api";

const LibraryMap3D = lazy(() => import("./LibraryMap3D"));
const UnityLibraryPage = lazy(() => import("./UnityLibraryPage"));
const AdminLayoutPage = lazy(() => import("./AdminLayoutPage"));
const AssistantPage = lazy(() => import("./AssistantPage"));
const NavigationStartPage = lazy(() => import("./NavigationStartPage"));
const loadAccountPages = () => import("./AccountPages");
const AuthPage = lazy(() => loadAccountPages().then((module) => ({ default: module.AuthPage })));
const AdminAuthPage = lazy(() => loadAccountPages().then((module) => ({ default: module.AdminAuthPage })));
const BookingPage = lazy(() => loadAccountPages().then((module) => ({ default: module.BookingPage })));
const ProfilePage = lazy(() => loadAccountPages().then((module) => ({ default: module.ProfilePage })));

function PageLoading({ children }) {
  return <div className="page-loading" role="status" aria-live="polite">{children}</div>;
}

function App() {
  const [page, setPage] = useState("home");
  const [user, setUser] = useState(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [returnTo, setReturnTo] = useState("home");
  const [pendingSeat, setPendingSeat] = useState(null);
  const [navigationBooking, setNavigationBooking] = useState(null);
  const [navigationStart, setNavigationStart] = useState("entrance");
  const [dashboard, setDashboard] = useState(null);

  useEffect(() => {
    let active = true;
    apiRequest("/api/auth/me")
      .then(({ user: currentUser }) => { if (active) setUser(currentUser); })
      .catch(() => {})
      .finally(() => { if (active) setAuthChecked(true); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!user || page !== "home") return undefined;
    let active = true;
    apiRequest("/api/bookings/mine")
      .then(({ bookings }) => {
        if (!active) return;
        const next = bookings
          .filter((booking) => booking.status === "confirmed" && new Date(booking.endAt) > new Date())
          .sort((a, b) => new Date(a.startAt) - new Date(b.startAt))[0] ?? null;
        setDashboard({ userId: user.id, booking: next, error: "" });
      })
      .catch((error) => { if (active) setDashboard({ userId: user.id, booking: null, error: error.message }); });
    return () => { active = false; };
  }, [user, page]);

  async function logout() {
    try { await apiRequest("/api/auth/logout", { method: "POST" }); }
    finally { setUser(null); setNavigationBooking(null); setPage("home"); }
  }

  function requireLogin(seatId = null, floorNumber = 3) {
    setPendingSeat(seatId ? { seatId, floorNumber } : null);
    setReturnTo("map");
    setPage("auth");
  }

  async function navigateToBooking(id) {
    setNavigationBooking(id);
    setNavigationStart("entrance");
    setPage("navigation-start");
  }

  function openBookedNavigation(booking) {
    if (!booking?.id) return;
    setNavigationBooking(booking.id);
    setNavigationStart("entrance");
    setPage("unity");
  }

  async function startNavigation(start) {
    await apiRequest(`/api/navigation/bookings/${encodeURIComponent(navigationBooking)}?start=${encodeURIComponent(start)}`);
    setNavigationStart(start);
    setPage("unity");
  }

  function renderPage() {
  if (page === "navigation-start") return <Suspense fallback={<PageLoading>Loading starting points…</PageLoading>}>
    <NavigationStartPage bookingId={navigationBooking} onUnity={(start) => { setNavigationStart(start); setPage("unity"); }} onBack={() => setPage("bookings")} />
  </Suspense>;

  if (page === "map") {
    return (
      <div className="map-page-shell">
        <div className="map-page-actions">
          <button className="start-button" onClick={() => setPage("home")}>← Back to Home</button>
          {user && <div className="map-account-actions"><span>{user.displayName}</span><button onClick={() => setPage("bookings")}>My Bookings</button><button onClick={() => setPage("profile")}>Profile</button><button onClick={logout}>Sign out</button></div>}
        </div>
        <Suspense fallback={<PageLoading>Loading the library map…</PageLoading>}>
          <LibraryMap3D
            isAuthenticated={Boolean(user)}
            initialSelectedSeat={pendingSeat}
            onRequireLogin={requireLogin}
            onClearPendingSeat={() => setPendingSeat(null)}
            onOpenBookings={() => setPage("bookings")}
            onBooked={openBookedNavigation}
          />
        </Suspense>
      </div>
    );
  }

  if (page === "unity") return <Suspense fallback={<PageLoading>Loading the virtual library…</PageLoading>}><UnityLibraryPage
    user={user}
    bookingId={navigationBooking}
    navigationStart={navigationStart}
    onChooseStart={() => setPage("navigation-start")}
    onHome={() => setPage("home")}
    onOpenMap={() => setPage("map")}
    onOpenBookings={() => { if (user) setPage("bookings"); else { setReturnTo("bookings"); setPage("auth"); } }}
    onProfile={() => { if (user) setPage("profile"); else { setReturnTo("profile"); setPage("auth"); } }}
    onLogout={logout}
    onSignIn={() => { setReturnTo("unity"); setPage("auth"); }}
  /></Suspense>;

  if (page === "assistant") return <Suspense fallback={<PageLoading>Loading the assistant…</PageLoading>}><AssistantPage
    user={user} onHome={() => setPage("home")} onNavigate={navigateToBooking} onBooked={openBookedNavigation} onBookings={() => setPage("bookings")}
    onSelectSeat={(seat) => { setPendingSeat({ seatId: seat.seatId, floorNumber: seat.floorNumber }); setPage("map"); }}
  /></Suspense>;

  if (page === "admin-layout") return user?.isAdmin
    ? <Suspense fallback={<PageLoading>Loading the library layout editor…</PageLoading>}><AdminLayoutPage onHome={() => setPage("home")} /></Suspense>
    : <div className="page-loading" role="alert">Administrator access is required. <button onClick={() => setPage("home")}>Return home</button></div>;

  if (page === "auth") return <Suspense fallback={<PageLoading>Loading sign-in…</PageLoading>}><AuthPage onHome={() => setPage("home")} onSignedIn={(nextUser) => { setUser(nextUser); setPage(returnTo); }} /></Suspense>;
  if (page === "admin-auth") return <Suspense fallback={<PageLoading>Loading administrator sign-in…</PageLoading>}><AdminAuthPage onHome={() => setPage("home")} onSignedIn={(nextUser) => { setUser(nextUser); setPage("admin-layout"); }} /></Suspense>;
  if (page === "bookings") return <Suspense fallback={<PageLoading>Loading your bookings…</PageLoading>}>{user ? <BookingPage onHome={() => setPage("home")} onNavigate={navigateToBooking}
    onBookingCancelled={(id) => setNavigationBooking((current) => current === id ? null : current)} /> : <AuthPage onHome={() => setPage("home")} onSignedIn={(nextUser) => { setUser(nextUser); setPage("bookings"); }} />}</Suspense>;
  if (page === "profile") return <Suspense fallback={<PageLoading>Loading your profile…</PageLoading>}>{user ? <ProfilePage user={user} onHome={() => setPage("home")} onUpdated={setUser} onLogout={logout} /> : <AuthPage onHome={() => setPage("home")} onSignedIn={(nextUser) => { setUser(nextUser); setPage("profile"); }} />}</Suspense>;

  return (
    <div className="app">
      <nav className="navbar">
        <button className="brand-button" onClick={() => setPage("home")} aria-label="SeatSpace home">SeatSpace</button>
        <span>Smart Library Management</span>
        <div className="navbar-actions">
          <button onClick={() => setPage("map")}>Explore library</button>
          <button onClick={() => { setNavigationBooking(null); setPage("unity"); }}>Virtual library</button>
          <button onClick={() => { if (user) setPage("assistant"); else { setReturnTo("assistant"); setPage("auth"); } }}>Library assistant</button>
          {user?.isAdmin && <button onClick={() => setPage("admin-layout")}>Manage layout</button>}
          {!user && <button onClick={() => setPage("admin-auth")}>Administrator sign in</button>}
          {user ? <>
            <button onClick={() => setPage("bookings")}>My Bookings</button>
            <button onClick={() => setPage("profile")}>Profile</button>
            <button onClick={logout}>Sign out</button>
          </> : <button onClick={() => { setReturnTo("home"); setPage("auth"); }}>{authChecked ? "Student sign in" : "Sign in"}</button>}
        </div>
      </nav>

      <main className="hero">
        <div className="hero-copy">
          <p className="tagline">RVCE LIBRARY · THIRD & FOURTH FLOORS</p>
          <h1>{user ? `Welcome back, ${user.displayName}.` : <>Find your place<br />to focus.</>}</h1>
          <p className="description">Explore the 3D library plans for the third and fourth floors, check a chair for your chosen time, and reserve it from SeatSpace.</p>
          <div className="hero-actions">
            <button className="start-button" onClick={() => setPage("map")}>Explore seats</button>
            {!user && <button className="secondary-button" onClick={() => { setReturnTo("home"); setPage("auth"); }}>Create account</button>}
            {user && <button className="secondary-button" onClick={() => setPage("bookings")}>My bookings</button>}
          </div>
        </div>
      </main>

      {user && (() => {
        const summary = dashboard?.userId === user.id ? dashboard : null;
        return <section className="welcome-message" aria-live="polite">
          <div><p className="tagline">YOUR STUDENT HOME</p><h2>Next booking</h2>
            {summary?.error ? <p role="alert">Bookings could not be loaded: {summary.error}</p>
              : !summary ? <p>Loading your bookings…</p>
                : summary.booking ? <p><strong>{summary.booking.tableLabel || summary.booking.tableId} · {summary.booking.seatLabel || summary.booking.seatId}</strong><br />{new Date(summary.booking.startAt).toLocaleString()} – {new Date(summary.booking.endAt).toLocaleTimeString()}</p>
                  : <p>You have no upcoming reservations.</p>}
          </div>
          <button className="secondary-button" onClick={() => setPage("bookings")}>View bookings</button>
        </section>;
      })()}

      <section className="features">
        <div className="feature-card"><span className="feature-index">01</span><h3>Explore in 3D</h3><p>Choose the third or fourth floor, then switch between overhead and angled views.</p></div>
        <div className="feature-card"><span className="feature-index">02</span><h3>Check a seat</h3><p>Seat availability is read from the booking service for the time you choose.</p></div>
        <div className="feature-card"><span className="feature-index">03</span><h3>Reserve and check in</h3><p>Confirm your reservation, then check in during its grace period from My Bookings.</p></div>
      </section>
      <section className="how-it-works">
        <div><p className="tagline">A SIMPLE FLOW</p><h2>From map to seat.</h2><p>Reservations and check-in are confirmed by the server. The map cannot tell whether someone is physically sitting in a chair.</p></div>
        <ol><li><span>1</span>Choose a floor and explore its plan</li><li><span>2</span>Choose an available chair and time</li><li><span>3</span>Confirm your reservation</li><li><span>4</span>Check in before the deadline</li></ol>
      </section>
      <footer><strong>SeatSpace</strong><span>Smart library seating management · RVCE Library, floors 3 and 4</span><a href="/privacy.html">Privacy policy</a></footer>
    </div>
  );
}

  return <>
    {user && page !== "bookings" && <Reminder key={user.id} page={page} onOpen={() => setPage("bookings")} />}
    {renderPage()}
  </>;
}

export default App;
