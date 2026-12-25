# Backend setup

```powershell
Copy-Item backend\.env.example backend\.env   # set JWT_SECRET + DATABASE_URL
npm run build:shared
npm run dev:backend        # or: npm run build:backend && npm start
```

Without `DATABASE_URL` the backend uses an in-memory store and logs a warning
(dev only — data lost on restart). With Docker:
`docker compose up -d postgres redis coturn`, set `DATABASE_URL` accordingly,
and apply the Drizzle schema (`backend/src/database/schema.ts`) with drizzle-kit.

Endpoints (OpenAPI-style reference; swagger UI is a Phase 9 addition):
POST /api/auth/register · POST /api/auth/login ·
POST /api/devices/pair · GET /api/devices · GET /api/devices/:id · DELETE /api/devices/:id ·
POST /api/sessions · GET /api/sessions ·
POST /api/sessions/:id/approve|reject|terminate · WS /ws/signaling?token=&deviceId= ·
GET /health
