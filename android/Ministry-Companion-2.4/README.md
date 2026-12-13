# Ministry Companion 2.4 offline-reminder test

This side-by-side Android build uses the bundled app assets from version 2.3. It does not replace or automatically read records from the original app. Export a JSON backup in the original app and import it into this app if you want to test with your records. A backup file may contain private contact information; keep it on your device.

In the test app, open **Visit and study reminders**, allow Android notifications, and enable exact reminders if Android offers that setting. To test, switch on airplane mode (and check Wi-Fi is off), tap **Test offline reminder**, then lock the phone. With exact alarms available the test is scheduled for 15 seconds later. For a real appointment, fill in its date and time. The normal alert is scheduled for one hour before the appointment. If you add it less than one hour beforehand, a reminder is scheduled as soon as possible. Android may delay an alert if you leave exact alarms disabled. Android force-stop can suppress alarms until the app is reopened.

The tracker, included research index, and local reminders work independently of an account or ChatGPT. Live publication search still requires internet, and reading full publications offline still relies on JW Library and its downloaded content.

## Build

Use Android SDK 35 and Build Tools 35, a Java 8-compatible compiler (set ECJ_JAR to an Eclipse compiler JAR), Python 3, and a dedicated Android APK signing key. Do not use this test package for in-place upgrades of 2.3. Keep your signing credentials outside the repository.

Set ANDROID_JAR, ANDROID_BUILD_TOOLS, ECJ_JAR, APK_KEYSTORE, APK_KEY_ALIAS, and APK_KEY_PASS_FILE (a password file outside the source directory), then run `bash build.sh`. The resulting APK is in `out/`. Run `TZ=UTC node tests/reminders.test.cjs` for the JavaScript scheduling bridge test. Verify notification delivery on a physical Android device before distributing outside a test group.
