# Troubleshooting

**Phone not detected (Windows Dashboard empty)**
- Use a USB *data* cable (charge-only cables carry no data).
- Settings → About phone → tap Build number 7× → Developer options → enable USB debugging.
- Unlock the phone and tap **Allow** on the “Allow USB debugging?” prompt.
- Try another USB port/cable; restart ADB from Connection Manager.

**Device shows “unauthorized”** — same Allow prompt above; revoke old RSA keys
on the phone (Developer options → Revoke USB debugging authorizations) and reconnect.

**“adb not found”** — install Android Studio / SDK platform-tools, or set
`DROIDLINK_ADB_PATH` to the full path of `adb.exe`.

**Wireless debugging quirks (Phase 6)** — behaviour differs per OEM/Android version;
DroidLink pairs via the system Wireless debugging QR/code flow rather than assuming
a fixed port. adb over TCP is never exposed beyond your LAN by this app.

**Backend starts but data disappears** — `DATABASE_URL` is unset: you're on the
in-memory dev store (by design, logged at boot). Configure Postgres for persistence.

**Android build fails on JDK** — use JDK 17+; Android Studio's bundled JBR
(`C:\Program Files\Android\Android Studio\jbr`) works. AGP 9.1 + Gradle 9.3
are pinned in `android/gradle/libs.versions.toml` and the wrapper properties.
