# SeatSpace free hosting guide

## Optional Gemini Library Assistant

Create a Gemini API key in [Google AI Studio](https://aistudio.google.com/apikey).
In the Render service dashboard, open **Environment**, add `GEMINI_API_KEY` with the key
as a private environment variable, save, and restart the service. Do not add it to
GitHub, a `VITE_` variable, or a public build setting. Leave it unset to use the
structured fallback. No database migration is needed.

Review [Gemini pricing](https://ai.google.dev/gemini-api/docs/pricing) and the
project's billing status before enabling the key. Free-tier quotas and data-use
terms differ from paid usage. SeatSpace does not activate billing. See
[Library Assistant](LIBRARY_ASSISTANT.md) for privacy and request limits.

## Recommended setup

Use one Render free web service for Express, the built React app and the existing
Unity WebGL files. Use a Neon Free PostgreSQL project for a demo. Both the iframe
and API stay on the website's HTTPS origin, so the existing cookie and message
bridge work without a separate cross-site login setup. MongoDB Atlas M0 is an
optional free addition for the existing activity-event store. Without it, the
API runs with degraded MongoDB health and activity-event writes are unavailable.

Free hosting is suitable for a student demonstration. Render sleeps after 15
minutes without incoming requests and can take about a minute to wake. Its
Hobby workspace includes 750 free instance hours and 5 GB outbound bandwidth
per month, shared across services. Unity downloads consume bandwidth. Check
the dashboard for limits and avoid adding a payment method if you want to
avoid paid overages. Neon Free includes 1 GB storage, 100 CU-hours and 5 GB
public transfer per project per month. It scales to zero after inactivity;
exhausting compute or transfer limits suspends access until the next period.
Open SeatSpace tabs poll the API, so sustained usage can exhaust free compute.
Atlas M0 has a 512 MB storage limit and limited features. Free tiers do not
provide an uptime guarantee.

Provider details can change. Check [Render free limits](https://render.com/docs/free),
[Render pricing](https://render.com/pricing),
[Neon plans](https://neon.com/docs/introduction/plans) and
[Atlas M0 limits](https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/).
Render's paid alternatives start around $7/month for web compute and $6/month
for PostgreSQL compute plus storage. Do not upgrade without approval.

## Before deployment

1. Create accounts privately at [Render](https://render.com/),
   [Neon](https://console.neon.tech/) and, if activity events are needed,
   [MongoDB Atlas](https://cloud.mongodb.com/). Choose free plans.
2. Create an empty Neon project with a PostgreSQL version compatible with the
   source PostgreSQL 18. Check availability of btree_gist and other extensions
   listed in the archive. Keep the source database unchanged.
3. Review the backup in the ignored local `tmp/SeatSpaceProductionBackup-*`
   directory. It contains private account and booking data. Store it securely
   and never commit or publish it. A successful `pg_restore --list` verifies
   the archive index; a test restore is needed to verify recovery fully.
4. Obtain explicit approval before transferring real student data to the
   hosted database. Restore the custom-format archive into the **empty**
   hosted database using a PostgreSQL 18-compatible pgAdmin Restore or
   pg_restore. Use no-owner, no-privileges and exit-on-error options. Do not
   select clean/drop options. Check provider extension permissions first.
   Never restore over the source database or an already populated target.
5. Compare table counts, IDs, constraints, migration ledger and floor layouts
   between source and target. The application uses exclusion constraints for
   seat and student booking overlaps. Keep migrations 001–011 recorded as
   restored; do not replay or seed them. If the restore fails, stop and review
   the error before any retry. Never reset the source.

## Render setup

The local Neon CLI is linked to project `lucky-frog-50153532` on its
`production` branch. The verified backup has been restored and all nine tables
were compared with the local database. The private connection string is in the Git-ignored
`.env.neon.local` file. The existing local `.env` and local database remain
unchanged. Set Render's DATABASE_URL privately from the Neon dashboard when
deploying; do not commit or paste the value. Do not restore again or run seed
or migration commands against the populated production database.

The project-level Codex Neon MCP configuration is read-only and pinned to this
project. Restart Codex if needed to load it, then complete its OAuth sign-in
when prompted. The Neon CLI's successful connection does not verify MCP OAuth.

1. Connect the existing GitHub repository to Render. The repository contains
   `render.yaml`, a free web-service blueprint. Review it before creating
   resources. Do not activate paid services. The local changes must be reviewed,
   committed and pushed before Render can use them.
2. Build command `npm ci --include=dev && npm run build`. Start command
   `npm run server`. Health path `/api/health`. Render supplies PORT and
   the HTTPS `RENDER_EXTERNAL_URL`. If using a custom domain, set CLIENT_ORIGIN
   to its exact HTTPS origin with no trailing slash.
3. Set DATABASE_URL privately to the hosted connection string. The blueprint sets
   DATABASE_SSL to `true` for the Neon TLS connection. Use the provider's connection
   settings and certificate verification. Set ADMIN_EMAILS to the authorized
   administrator email list. JWT_SECRET is generated by the blueprint; keep it
   private and stable. Set GOOGLE_CLIENT_ID after Google setup. Optionally set
   MONGODB_URI and MONGODB_DATABASE for a private Atlas database. Restrict
   Atlas network access to the service's documented outbound IP ranges where
   possible. Do not put credentials in GitHub or in VITE_ variables.
4. Leave VITE_API_ORIGIN unset for the recommended same-origin deployment.
   Unity's bridge also expects the API on the same origin. The production
   server enables secure HttpOnly cookies and checks the request origin for
   mutations. It never runs migrations on startup. The blueprint disables the
   30-second background expiry timer to allow Neon to sleep; booking, availability,
   history and relevant actions still expire bookings on demand.
5. Configure a Google Cloud **Web application** OAuth client at
   [Google Cloud Console](https://console.cloud.google.com/apis/credentials).
   Add the exact Render HTTPS origin under Authorized JavaScript origins.
   This app uses the Google Identity Services JavaScript callback, so no
   redirect URI is required for this flow. Configure the consent screen and
   authorized test users or the RVCE Workspace policy as appropriate. Set
   GOOGLE_CLIENT_ID to the Web client ID. Google verifies token audience,
   verified email and the rvce.edu.in hosted domain on the backend.
6. Verify the administrator's existing password hash and allowlist after
   restoring the backup. Admins use email/password. The provisioning command
   creates only a new allowlisted account and refuses existing accounts;
   never share passwords in chat or source. An existing account needing a
   password requires a separately reviewed secure password setup procedure.

## Verification

Open the assigned HTTPS URL and its `/api/health` path. Check PostgreSQL
health and optional MongoDB health. Sign in with a permitted RVCE Google
account and the separate admin password. Verify both floor maps, availability,
Library Assistant same-table results, My Bookings, route preview, Unity loading
and floor switching. Test booking/cancellation with an authorized test account
and check admin layout edits only in an approved test environment. Verify
mobile touch controls on the actual phone. Do not infer physical phone
compatibility from a desktop viewport. The existing WebGL bundle is served
with Brotli Content-Encoding and correct MIME types.

## Local verification and limitations

The production frontend and Unity player can be previewed locally with the
production server. Availability, booking history and analytics calculate
effective expiry on reads. Mutations still persist expiry before changing data.
Use an approved isolated writable test database for booking integration tests.
The current database has 25 tables/160 active seats on floor 3 and 14 tables/95
active seats on floor 4. Recheck these counts after restore; admin edits can
change them. The Unity fallback snapshots may differ from live database edits.
Google sign-in requires a configured client ID and authorized HTTPS origin.
Public deployment and real-user authentication require separate verification.
