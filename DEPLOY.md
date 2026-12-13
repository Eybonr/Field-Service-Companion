# Ministry Companion hosting

Deploy the hosting/railway branch as one always-on Railway web service with Node 24. Attach a persistent volume at /data before the first production launch. The app uses RAILWAY_VOLUME_MOUNT_PATH for SQLite, which keeps the push signing keys and reminder schedules across deployments. Generate a public HTTPS domain and redeploy so RAILWAY_PUBLIC_DOMAIN is available. For a custom domain, set PUBLIC_ORIGIN to its exact HTTPS origin. Keep one replica and turn off serverless sleeping so the reminder scheduler continues running.

For local use, set DATA_DIR to a writable directory and run npm ci and npm start. PORT defaults to 3000. Verify /health, /api/reminders, and /api/research?q=resurrection. Test a reminder with the app closed on a subscribed device.

## Move an existing device

Open the old app in the same browser or Home Screen installation containing the records. Export a JSON backup in Local Phone Data & Backup. Open the new address and import that backup using the same menu. On iPhone, import inside the Home Screen app you intend to use. Verify your students, return visits and reminder times, then enable notifications on the new address. After confirming delivery on the new host, turn off notifications on the old app to avoid duplicate alerts.

## Private usage counts (optional)

Disabled unless `USAGE_ENABLED=true`. Set distinct, random 64-hex values for `USAGE_ADMIN_TOKEN` and `USAGE_ID_KEY` via server environment variables, not in source or the browser. Generate each with `openssl rand -hex 32`. Keep the existing persistent volume. The usage database is a separate `usage.sqlite` file; nothing is read from or written to the reminder database. Rotating the admin token does not affect counts. Rotating the ID key changes the derived IDs and can cause temporary double-counting, so keep it stable.

Open `/owner/usage` on the app domain and enter the owner token. Counts are unavailable without the token, which the page does not store. The dashboard shows approximate 7- and 30-UTC-calendar-day counts of opted-in online web/PWA installations. The app sends only a random app-specific code and whether to count or forget it. The server persists a keyed digest and latest UTC day, with inactive rows expiring from the count after 30 calendar days, and a periodic physical cleanup. Opting out requests deletion on the next online app open and records no further activity. App telemetry does not store names, emails, IP addresses, location, visits, studies or notes. Standard hosting request logs may still exist; do not treat them as app analytics or turn on request-body logging. One person with multiple browsers/devices can count more than once. Older clients and wholly offline activity are not counted; the existing 2.4 APK does not send usage pings.

Use `/download/android` as the official share link. It redirects to the exact published APK and counts ordinary GET requests as starts, not completion, installs, or people. HEAD and requests declaring prefetch/prerender do not count. No visitor identifiers are used for this counter. Direct GitHub downloads bypass the count. Disabling usage collection keeps the redirect available but stops this counter and hides the dashboard.

## Android 2.5 active counts

The optional APK heartbeat is `POST /api/usage/android` on the application HTTPS origin. Its inputs are the same strict random code and active/forget action as the web feature. It never controls Android's local reminders. The server labels source by the endpoint, not by input fields, and separates key derivation to avoid combining web and Android records. Existing rows retain their usage dates and count as web. Treat reported installations as an estimate, not proof of app identity or human identity; existing Android APKs before 2.5 do not send usage data. Do not reuse the new build URL until the signed APK is published and verified.
