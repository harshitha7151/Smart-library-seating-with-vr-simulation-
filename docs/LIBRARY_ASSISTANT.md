# Library Assistant

## How it works

The chat sends a question, the selected time range, and bounded conversation context to
`POST /api/assistant/interpret`. The existing session is required. The server interprets the
question into a validated intent and entities, resolves references against the previous displayed
results, and calls a fixed, parameterized query. Results are always rechecked against PostgreSQL.
The browser cannot provide SQL or choose the user identity used for private booking queries.

The optional Gemini integration uses Google's `gemini-3.5-flash-lite` through the backend
REST API. Gemini interprets questions into a bounded JSON schema. The server validates the
result, preserves explicit constraints recognized by the local parser, and runs fixed
parameterized PostgreSQL queries. For public search, status and location results, Gemini may
select a verified result to highlight. The server formats the factual explanation from database
values. Gemini cannot supply SQL, modify bookings, or introduce new factual values.

The structured interpreter remains available when no key is configured or a request fails,
times out, is busy, or returns invalid output. General questions outside
SeatSpace receive a scope explanation. No local model installation is required.

## Configure Gemini

1. Create a key privately in [Google AI Studio](https://aistudio.google.com/apikey).
   Review the project's tier and terms before using it.
2. Set `GEMINI_API_KEY` in the backend's local `.env` or as a private environment variable
   in Render's service **Environment** settings. Never put it in a `VITE_` variable, commit
   it, paste it into chat, or add it to frontend code. Restart the backend after setting it.
3. Sign in to SeatSpace and ask “Find 6 seats together on floor 3” followed by
   “Which table has the most?” and “Show the second one.” Check the displayed floor, count,
   and selected time against the map.

Google's free tier has model and quota limits and its data-use terms differ from the paid tier.
If the key belongs to a billed project, usage can incur charges. SeatSpace does not enable
billing. Review [current pricing](https://ai.google.dev/gemini-api/docs/pricing) and
[rate limits](https://ai.google.dev/gemini-api/docs/rate-limits). The app makes up to two
provider calls per question. Each has a twenty-second timeout. SeatSpace imposes no per-user
or daily question quota or credit budget. Four simultaneous upstream calls per server are
allowed; additional requests use the structured fallback while the provider is busy. Google's
own quotas and billing rules still apply.

The question and limited conversation metadata are sent to Google after redaction of common
identifiers. Public result labels and counts may be sent for highlighting. Private booking
results, account IDs, credentials and database connection details are never sent as context.
Avoid entering personal information into chat. Provider behavior was tested with mocked
responses; live access requires your own key.

## Availability and privacy

Search groups by stable database table ID, counts distinct seat rows belonging to that table,
filters inactive objects, and checks overlapping bookings and maintenance for the selected
interval. Distributed seating areas are excluded from physical-table group searches. Consecutive
requests require consecutive seat numbers, which does not independently prove physical adjacency.
The current-status view uses the same effective booking status and interval rules as the map.
Occupied means checked in and currently within the booking interval; booked means a qualifying
reservation overlaps the queried interval. Maintenance is unavailable. Current status is the
default in the chat for searches and status questions, with an explicit checkbox for the selected
interval. Changing the time fields or asking about a time range retains that interval for follow-ups.
Booking proposals always recheck the selected booking interval.

Public seat results omit student and booking identifiers. Personal booking, cancellation, and
navigation requests use the authenticated user ID on the server. Booking and cancellation
buttons call the existing protected APIs, require confirmation, and report success only after
the API succeeds. Availability is checked again when proposing a booking; the booking endpoint
remains responsible for concurrency and conflict enforcement.

The layout does not establish individual window or charging-point locations. The display
preference uses the mapped wall display, not a claim about individual monitors. Entrance
proximity uses mapped coordinates. Routes and navigation continue through the existing
booked-seat navigation flow. Conversation context lives in the page and is cleared by New chat.

## Verification

Run `npm test`, `npm run lint`, and `npm run build` for the project checks. The conversational
test cases use controlled in-memory fixtures. See [test results](ASSISTANT_TEST_RESULTS.md)
for question-by-question results.

Run `npm run test:assistant-db` and `npm run test:assistant-status-db` for read-only checks
against the configured local database. An explicitly selected Neon configuration can be checked
with `node --no-warnings server/assistant-status.integration.js --neon`. The checks use read-only
transactions and roll back. They do not create bookings. The status check also evaluates synthetic
SQL CTEs for occupied, booked, cancelled, expired, maintenance, and inactive cases without
inserting rows.

The source changes require a backend restart and a frontend rebuild/deployment before an
existing deployed website will use them. No deployment or database migration is performed here.
