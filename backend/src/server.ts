import Fastify from "fastify";
import cors from "@fastify/cors";
import jwt from "@fastify/jwt";
import websocket from "@fastify/websocket";
import { registerRoutes } from "./routes/api.js";
import { registerSignaling } from "./signaling/signaling.js";

const PORT = Number(process.env.PORT ?? 8787);
const HOST = process.env.HOST ?? "127.0.0.1";
const JWT_SECRET = process.env.JWT_SECRET ?? "dev-only-change-me";
if (!process.env.DATABASE_URL) console.warn("[droidlink] DATABASE_URL not set — using in-memory store (development only)");
if (JWT_SECRET === "dev-only-change-me") console.warn("[droidlink] JWT_SECRET is the dev default — set a real secret in production");

const app = Fastify({ logger: true });

// Minimal in-memory rate limit: 100 req/min per IP on auth routes.
const hits = new Map<string, number[]>();
app.addHook("preHandler", (req, reply, done) => {
  if (!req.url.startsWith("/api/auth/") && !req.url.startsWith("/api/relay/")) return done();
  const now = Date.now();
  const key = req.ip;
  const list = (hits.get(key) ?? []).filter((t) => now - t < 60_000);
  list.push(now);
  hits.set(key, list);
  if (list.length > 100) return reply.code(429).send({ error: "too many requests" });
  done();
});

declare module "fastify" {
  interface FastifyInstance {
    authenticate: (req: any, reply: any) => Promise<void>;
  }
}

await app.register(cors, { origin: process.env.CORS_ORIGIN ?? "http://localhost:5173" });
await app.register(jwt, { secret: JWT_SECRET });
await app.register(websocket);
app.decorate("authenticate", async (req: any, reply: any) => {
  try { await req.jwtVerify(); }
  catch { reply.code(401).send({ error: "unauthorized" }); }
});

app.get("/health", async () => ({
  status: "ok", service: "droidlink-backend",
  database: process.env.DATABASE_URL ? "postgres-configured" : "in-memory(dev)",
  turn: { urls: (process.env.TURN_URLS ?? "stun:stun.l.google.com:19302").split(",") },
}));

await registerRoutes(app as any);
await registerSignaling(app);
await app.listen({ port: PORT, host: HOST });
console.log(`[droidlink] backend listening on http://${HOST}:${PORT}`);
