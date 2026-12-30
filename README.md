# SeatSpace

SeatSpace is the existing React and Vite app for RVCE library seating. It keeps the approved 3rd-floor library and adds a separate, reference-derived 4th-floor prototype. The map is built from real Three.js geometry and offers a directly overhead orthographic view plus an angled 3D view.

## Project structure

- src/scene3DData.js — separate 3rd- and 4th-floor coordinates and data for areas, walls, doors, tables, seats, shelves, plants and furniture.
- src/FloorScene3D.jsx — builds Three.js geometry and materials from the floor data.
- src/MapLabel3D.jsx — renders readable labels in the scene.
- src/LibraryMap3D.jsx — camera controls, chair selection and API-backed availability.
- src/AccountPages.jsx — student sign-in, registration, profile, bookings and check-in lifecycle.
- src/App.jsx — landing page and navigation.
- server/app.js — Express authentication, layout, availability and booking APIs.
- server/migrations/ — versioned PostgreSQL schema changes.
- server/seed.js — adds layout records only when the floor, table and seat tables are empty; optionally inserts a fictional demo student.

## Architecture

PostgreSQL is the source of truth for accounts, floor metadata, tables, seats, bookings and maintenance blocks. Booking creation uses a transaction, a per-student advisory lock, and database exclusion constraints to prevent both same-seat and same-student overlaps. Confirmed bookings use half-open time ranges, so a booking may begin exactly when another ends. Cancelled, completed and no-show bookings do not block a student. MongoDB stores optional append-only activity/audit events; it does not duplicate bookings. MongoDB failure should not prevent student booking operations.

Student registration asks for a USN and an RVCE email. USNs are format-checked and unique, but neither a USN format nor an email domain verifies current enrollment. Students can sign in using either their USN or email plus password. The existing Unity client can continue sending its original email-based login request. Administrator access is controlled by the server-side `ADMIN_EMAILS` allowlist.

## Private Wi-Fi access

Run `start_seatspace.bat` on Windows and keep the laptop and phone on the same private Wi-Fi. Open `http://<laptop-wifi-ip>:5181/` on the phone. Find the address using `ipconfig` under Wi-Fi. The frontend proxies `/api` to the backend on port 4000; Unity uses the page origin too. No router port forwarding is needed.

The development servers accept requests from loopback and the detected private physical network subnets. If Windows Firewall prompts for Node.js, allow **Private networks** only. Keep public networks unchecked. The HTTP connection is suitable only for a trusted local network; credentials are not encrypted in transit. Google sign-in may be unavailable on a plain LAN IP because Google requires a secure authorized origin. Use the existing password sign-in where available. Unity WebGL on mobile depends on browser graphics and memory; the 2D map and route preview remain available.

In the Unity player, expand **Walk & turn** for touch arrows and the swipe-to-look pad, tap a chair to select it, and use **Fullscreen** for more room.

## Administrator and Google sign-in

Run `npm run admin:setup -- librarian@rvce.edu.in` in an interactive terminal after adding that email to `ADMIN_EMAILS` in the private `.env` file. Enter and confirm a password of at least 12 characters when prompted. The command refuses to overwrite an existing account. Use **Administrator sign in** on the website. Administrators use email and password, and students cannot self-register the allowlisted address.

To enable student Google sign-in, create an OAuth 2.0 Web application client in Google Cloud with the site's authorized JavaScript origins, such as `http://127.0.0.1:5181` and `http://localhost:5181` for local use. Set `GOOGLE_CLIENT_ID` in `.env` to its client ID and restart the backend. Configure the consent screen and any Workspace restrictions with the institution's authorization. The server verifies the Google ID token and requires a verified `rvce.edu.in` Workspace identity. This does not prove current enrollment. Existing password users can link the matching Google account from Profile. The Unity in-player password form remains available; Google-only students can sign in on the website.

Administrators can open **Manage layout** to add and move tables and seats within or between floors and deactivate them. Current or upcoming confirmed bookings block moves and deactivation. Updates preserve IDs, use layout versions and record audit events. The React map polls for layout changes. The website reloads the Unity player when a layout version changes; Unity also retrieves layouts from the API. Reloading resets the virtual player's position. An existing WebGL build may differ from the current C# source, so verify edits in the player after deployment.

## Layout assistance and seat navigation

The student **Library assistant** maps supported requests to validated backend searches and booking or cancellation confirmations. The admin assistant proposes changes for review through the same protected layout endpoints. Window and charging-point proximity is not available unless recorded in the layout. A screen is not proof of a personal monitor.

The navigation API calculates a conservative route from the destination floor's mapped entrance or a selectable
aisle point near an existing table, using the current layout, walls, furniture and seat positions. It returns an error when no clear route can be found. Cross-floor routes are unavailable until a physical connection is verified and recorded. Some existing layouts contain narrow or disconnected passages, so a route is not guaranteed for every seat. The Unity source provides route markers and user-triggered turns. The embedded WebGL bundle must be rebuilt and verified before those source changes are available in the browser.

Migration `011_table_rotation.sql` adds table rotation. For an existing database, back it up first and use `npm run db:migrate:table-rotation` to run only that reviewed migration. Layout updates use version checks and audit records. React keeps a last-known layout for offline display and does not use it to authorize bookings.

The layout and admin authentication integration checks run with `npm run test:layout-db` and `npm run test:admin-auth-db`. They use PostgreSQL transactions that roll back test records. Run them against an appropriate test database. `npm test`, `npm run lint`, and `npm run build` check the application source.

Fresh schemas contain no role or approval fields. Migration 003 archives old values in the inert legacy_user_access_archive table, then removes those columns from users without deleting account or booking records.

## Requirements and Windows setup

- Node.js 20.19+ or 22.12+.
- PostgreSQL 15+ with btree_gist available.
- MongoDB Community Server 7+ for optional activity events.

1. Install PostgreSQL and MongoDB Community Server and start their Windows services.
2. Create a SeatSpace database and dedicated login only if they do not already exist. Inspect an existing database and preserve its records; never drop or reset it.
3. Copy .env.example to .env. Set DATABASE_URL, a random JWT_SECRET of at least 32 characters, and optional fictional demo student credentials. Keep .env private; it is ignored by Git.
4. From the project folder, run npm install once. For the USN schema addition on an existing database, use `npm run db:migrate:usn`; it runs only migration 006. To enable the same-student overlap constraint on an existing database, use `npm run db:migrate:booking-overlap`; it runs only migration 007 and aborts without changing rows if it finds existing overlapping confirmed bookings by one student. The general `npm run db:migrate` command reruns all migration files and must be reviewed before use on an existing database. `npm run db:seed` preserves existing floor records and adds the 4th-floor rows only when that floor is absent; it stops if it finds a partial 4th-floor dataset.
5. In separate project terminals, run npm run server and npm run dev. Vite forwards /api requests to the backend on port 4000. Or use the Windows scripts below.
6. Open the local Vite URL printed in the terminal. The map opens from overhead; use the view controls for perspective and reset.

### Windows startup shortcuts

- Double-click `start_seatspace.bat` to check Node.js, the local project configuration and the existing PostgreSQL service, then start Express on port 4000 and Vite on port 5181.
- Open `http://127.0.0.1:5181/`; API health is at `http://127.0.0.1:4000/api/health`.
- Double-click `stop_seatspace.bat` to stop only the exact Node processes recorded as started by that script. It leaves services that were already running untouched. It never stops PostgreSQL or MongoDB and does not modify database records.
- For manual startup, use two project-folder terminals and run `npm run server` and `npm run dev -- --host 127.0.0.1 --port 5181`.

MongoDB uses MONGODB_URI and MONGODB_DATABASE from .env. Check /api/health for the API and database states. Existing activity documents are preserved; startup does not replace validators on an existing collection.

## API routes

- POST /api/auth/register, POST /api/auth/login, POST /api/auth/logout, GET /api/auth/me
- PATCH /api/profile
- GET /api/floors/:floorNumber/layout (enabled floors: 3 and 4)
- GET /api/floors/:floorNumber/availability?startAt=...&endAt=... (enabled floors: 3 and 4)
- POST /api/bookings, GET /api/bookings/mine
- PATCH /api/bookings/:id/cancel
- POST /api/bookings/:id/check-in
- POST /api/bookings/:id/check-out
- GET /api/health

Sessions use an HTTP-only cookie. Passwords are hashed with bcrypt. Input is validated, SQL is parameterized, and students may only operate on their own bookings. Admin routes require a backend-only allowlist.

## Booking lifecycle

- A confirmed reservation is yellow for its selected time range.
- Check-in is available from the booking start through the configurable grace deadline (10 minutes by default).
- A checked-in reservation is red while active. This means the student checked in through SeatSpace; there is no occupancy sensor.
- The backend expires unchecked reservations as no-shows after 10 minutes by default, changes their display to auto-cancelled, and releases the seat. Checked-in bookings are completed after their end time. Historical booking rows remain.
- A student can check out early or cancel an eligible future reservation.
- A student cannot hold two confirmed reservations whose time intervals overlap, even on different seats. The backend checks this inside its transaction and PostgreSQL enforces it with the `booking_user_no_overlap` exclusion constraint. The API responds with HTTP 409 and a clear message for a conflict.

## Current validation

- npm run build creates the production frontend.
- npm run lint checks source code.
- npm test checks both floor models, stable IDs/counts, floor-specific booking ID validation, scale conversion, garden chair placement, the washroom wall, booking validation, check-in timing and Unity layout export.
- Latest Vite production build passed and all 20 project tests passed. The build reports the existing large 1.1 MB map chunk warning. Oxlint previously exited successfully with warnings for existing unused parameters, render-purity/effect patterns and camera mutability.

## Current project status

The active 3rd-floor visual model has clickable tables and chairs, corrected T14/T20 labels, the washroom wall extension, top-down and perspective views, and API-backed status colors. Selecting a table lists its seat IDs and live states; selecting a chair keeps backend availability separate from its visual selection highlight. The rendered map has not been compared pixel by pixel against the reference after the latest edits; exact matching is not claimed.

The 4th-floor map uses the attached reference proportions and is selected from the same 3D map header. A read-only database check returned 14 table groups/95 individual seats on floor 4 and 24 tables/154 seats on floor 3. The image has no measurements or unique table labels, so dimensions are image-proportional estimates. The visible chairs were counted from the drawing (including 31 perimeter workstation chairs in the upper study); the small tables marked only “T” keep that display label and use namespaced database IDs such as `F4-T1`. The Glass Room is labeled “Librarian / Library HOD Office” and contains no reservable seat records. Its zone correction was written only to the floor-4 JSONB metadata and verified through the website's API proxy; floor-3 metadata and seating IDs remained unchanged. This is a reference-derived prototype layout, not a surveyed as-built drawing.

An earlier read-only PostgreSQL 18.6 snapshot was taken on 24 November 2026, before the 4th-floor seed was added; its 1-floor/24-table/154-seat count is historical, not the current floor count. After the additive seed, a separate read-only check confirmed floor 3 at 24 tables/154 seats and floor 4 at 14 table groups/95 seats. This continuation could not connect to local PostgreSQL (TCP port 5432 was not accepting connections), so current user and booking totals were not rechecked. No reset or deletion was performed. The earlier snapshot found 4 users, 15 bookings, 0 maintenance records and 4 legacy access archive rows; booking history then contained 7 cancelled, 6 completed and 2 no-show rows, with no confirmed bookings. Migration 002's check-in columns exist; migration 003's archive table exists and the active user table has no role field; migration 004 is part of the checked-in migration set. That snapshot found no views, materialized views, user-defined triggers or user-defined public functions; row-level security was disabled. The configured database role was `postgres` and a superuser in that snapshot, so the backend currently violates least-privilege guidance. Add a separate restricted application login as a reviewed follow-up before deployment.

The live API health endpoint returned `api=ok`, `postgres=ok`, and `mongodb=ok`; `/api/floors/3/layout` returned 24 tables and 154 seats. Unity subsequently refreshed selected seat `T1-S3` to `available` after the backend started. The browser displayed the existing SeatSpace Virtual Library page during this session; its embedded WebGL player and booking interactions were not re-tested. The previous verified browser/API booking and cancellation flow remains recorded in project history; the 15-row database snapshot above includes older history and was not modified here. Concurrent booking tests remain unverified. The server logs safe error types and codes without exposing connection strings.

In the browser follow-up, the home page loaded, the third-floor map finished rendering from the API, and seat `T14-S4` appeared as `Available`. During a hot reload an older 164-seat React state was briefly visible; `LibraryMap3D` now rebuilds seat status from the API's table list rather than the fallback list. The latest observed page accessibility text reported 154 available / 154 total. No reservation was submitted during my browser check.

The existing Windows startup script was run after confirming PostgreSQL was already running. It started the existing backend and Vite processes and wrote its process-ownership manifest. The stop script was not run; no unrelated process was stopped.

Physical Android/iPhone checks, concurrent booking tests, MongoDB event writes/reads, official RVCE SSO, deployment configuration and a pixel-level reference screenshot comparison remain outstanding. AR and indoor positioning are outside this task's scope. Do not treat the project as ready for actual RVCE-wide use until those remaining checks are complete.

## Unity virtual library (in progress)

The Unity 6.3 project is in `UnityVirtualLibrary/`. It reads the same floor models used by the React map through the layout exports generated by:

```text
npm run unity:export-layout
```

The generated `Assets/StreamingAssets/seatspace-floor3.json` contains the unchanged 24 tables/154 seats, and `seatspace-floor4.json` contains 14 groups/95 reference-derived seats. The Unity panel switches between the two floors; each uses the same API and booking records as React. Unity creates floor zones, walls, doors, shelves, tables, individual chairs, plants, the reception desk, screen and labels at runtime. The starter scene is `Assets/Scenes/SampleScene.unity`; press Play after the Editor imports the project. Controls are WASD to walk, hold the right mouse button to look, and click a chair to select it.

The Unity API client reads the selected floor layout and availability from `/api/floors/{3|4}/...`, refreshes periodically, and submits reservations through the shared `/api/bookings` endpoint. It does not access either database directly. Its in-Editor panel includes SeatSpace sign-in, profile/session loading, My Bookings and eligible future-booking cancellation using the existing cookie-authenticated API. The React `Virtual library` page embeds the existing `public/unity/` WebGL output. Unity uses a reflected world-Z coordinate so its overhead view follows each map's orientation.

Unity 6.3 opened the existing bootstrap scene and Play Mode generated 24 tables, 154 seats, 30 walls, 8 doors and 9 shelf rows. The orthographic top-down view displays the existing floor layout. The observed Console had 0 errors and 0 warnings during Play Mode. F8 entered/exited simulated VR and instantiated the XR Origin and XR Device Simulator. F1 hid/restored the SeatSpace HUD. Keyboard input changed the simulated Main Camera local Z position from 0 to 6.8 during the movement check. A desktop click selected `T1-S3`, displayed its ID, and showed `available` after API startup. The current Editor log did not reproduce the old missing Animator warning. Controller pose movement, mouse-held head rotation, controller ray seat selection/trigger, teleport execution, Unity sign-in and Unity booking/cancellation remain unverified. The simulator's interaction instructions are in `docs/unity-simulator-status.md`. No headset was used. A complete Unity 6.3 WebGL build was staged at `tmp/UnityWebGLStaging`, verified, and integrated into `public/unity` as one matching bundle. Loader, framework, wasm and data compression/hash checks passed, and the staged floor exports match the React source (floor 3: 24 tables/154 seats; floor 4: 14 groups/95 seats). Vite Preview returned HTTP 200 with Brotli and MIME headers for each player file and JSON for both floors. A Vite middleware now sets the required `application/octet-stream` content type for the compressed Unity data payload. The previous embedded bundle remains in an ignored `tmp` rollback folder. The player was not visually loaded in a browser after this replacement; browser console, complete WebGL initialization, Unity seat callbacks and booking interactions still require manual browser verification. The source date-parsing compile fix is included in the staged build, but Play Mode was not re-tested during this integration pass.

### Database analysis (in progress)

Migration `005_database_analysis_views.sql` added `seat_availability_current`, `table_availability_current`, and the `seat_usage_daily` materialized view without changing booking rows. The Database Lab page has been removed from the website navigation; its protected backend analysis endpoints and database objects remain intact. See `docs/database-audit.md` for the database review.
