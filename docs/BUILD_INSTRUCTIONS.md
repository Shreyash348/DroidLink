# Build instructions

```powershell
cd DroidLink
npm install
npm run build            # shared -> backend -> desktop (main+preload via tsc, renderer via vite)
npm run test:adb         # ADB parser unit tests (no phone needed)
npm run smoke:backend    # boots backend, runs auth/pair/session checks over HTTP
cd android; .\gradlew.bat assembleDebug
```

Environment variables: `DROIDLINK_ADB_PATH` (desktop), `DROIDLINK_DEV_URL`
(desktop dev only, set by scripts/dev.mjs), backend vars in `backend/.env.example`
(PORT, HOST, JWT_SECRET, DATABASE_URL, REDIS_URL, CORS_ORIGIN, TURN_*).
See `.env.example` files — no real credentials are committed.
