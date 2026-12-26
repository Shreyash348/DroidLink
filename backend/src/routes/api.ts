import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { randomBytes, createHash } from "node:crypto";
import { db, hashPassword, verifyPassword, newId } from "../auth/store.js";

const credentials = z.object({
  email: z.string().email().max(320),
  password: z.string().min(8).max(200),
});
const pairBody = z.object({
  name: z.string().min(1).max(120),
  model: z.string().max(200).optional(),
  platform: z.enum(["android", "windows"]),
  serial: z.string().max(256).optional(),
});
const sessionBody = z.object({
  deviceId: z.string().uuid(),
  options: z.object({
    video: z.boolean().default(true),
    audio: z.boolean().default(false),
    control: z.boolean().default(false),
  }).default({ video: true, audio: false, control: false }),
});

const publicDevice = (d: (typeof db.devices extends Map<string, infer V> ? V : never)) => ({
  id: d.id, name: d.name, model: d.model, platform: d.platform, serial: d.serial, trusted: d.trusted, createdAt: d.createdAt,
});

export async function registerRoutes(app: FastifyInstance) {
  // Relay bootstrap: registering a pairing token (min 16 chars) stores only
  // its SHA-256 hash so phone/laptop can authenticate to /ws/signaling over
  // the internet (mobile data / different networks). Rate-limited like auth.
  app.post("/api/relay/register", async (req, reply) => {
    const body = z.object({ token: z.string().min(16).max(256) }).safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "token must be 16-256 chars" });
    const hash = createHash("sha256").update(body.data.token).digest("hex");
    if (!db.pairingTokens.has(hash)) db.pairingTokens.set(hash, "relay-device");
    return { ok: true };
  });

  app.post("/api/auth/register", async (req, reply) => {
    const body = credentials.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "invalid body", issues: body.error.issues });
    if ([...db.users.values()].some((u) => u.email === body.data.email))
      return reply.code(409).send({ error: "email already registered" });
    const user = { id: newId(), email: body.data.email, passwordHash: hashPassword(body.data.password), createdAt: new Date().toISOString() };
    db.users.set(user.id, user);
    const accessToken = await app.jwt.sign({ sub: user.id, email: user.email }, { expiresIn: "15m" });
    reply.code(201);
    return { accessToken, user: { id: user.id, email: user.email } };
  });

  app.post("/api/auth/login", async (req, reply) => {
    const body = credentials.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "invalid body" });
    const user = [...db.users.values()].find((u) => u.email === body.data.email);
    if (!user || !verifyPassword(body.data.password, user.passwordHash))
      return reply.code(401).send({ error: "invalid credentials" });
    const accessToken = await app.jwt.sign({ sub: user.id, email: user.email }, { expiresIn: "15m" });
    return { accessToken, user: { id: user.id, email: user.email } };
  });

  const auth = { preHandler: [app.authenticate] };

  // Pairing: server issues a short-lived token (only its hash is kept in the
  // real DB). The phone/laptop presents it once to complete pairing.
  app.post("/api/devices/pair", { ...auth }, async (req, reply) => {
    const body = pairBody.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "invalid body", issues: body.error.issues });
    const userId = (req.user as { sub: string }).sub;
    const pairingToken = randomBytes(24).toString("hex");
    const tokenHash = createHash("sha256").update(pairingToken).digest("hex");
    const device = {
      id: newId(), userId, name: body.data.name, model: body.data.model,
      platform: body.data.platform, serial: body.data.serial, trusted: false,
      createdAt: new Date().toISOString(),
    };
    db.devices.set(device.id, device);
    db.pairingTokens.set(tokenHash, device.id);
    reply.code(201);
    return { device: publicDevice(device), pairingToken, expiresInSeconds: 600 };
  });

  app.get("/api/devices", { ...auth }, async (req) => {
    const userId = (req.user as { sub: string }).sub;
    return { devices: [...db.devices.values()].filter((d) => d.userId === userId).map(publicDevice) };
  });

  app.get("/api/devices/:id", { ...auth }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const userId = (req.user as { sub: string }).sub;
    const device = db.devices.get(id);
    if (!device || device.userId !== userId) return reply.code(404).send({ error: "device not found" });
    return { device: publicDevice(device) };
  });

  app.delete("/api/devices/:id", { ...auth }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const userId = (req.user as { sub: string }).sub;
    const device = db.devices.get(id);
    if (!device || device.userId !== userId) return reply.code(404).send({ error: "device not found" });
    db.devices.delete(id);
    return { ok: true };
  });

  app.post("/api/sessions", { ...auth }, async (req, reply) => {
    const body = sessionBody.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "invalid body", issues: body.error.issues });
    const userId = (req.user as { sub: string }).sub;
    const device = db.devices.get(body.data.deviceId);
    if (!device || device.userId !== userId) return reply.code(404).send({ error: "device not found" });
    const session = {
      id: newId(), userId, deviceId: device.id, state: "pending",
      options: body.data.options, createdAt: new Date().toISOString(),
    };
    db.sessions.set(session.id, session);
    reply.code(201);
    return { session };
  });

  app.get("/api/sessions", { ...auth }, async (req) => {
    const userId = (req.user as { sub: string }).sub;
    return { sessions: [...db.sessions.values()].filter((s) => s.userId === userId) };
  });

  for (const action of ["approve", "reject", "terminate"] as const) {
    app.post(`/api/sessions/:id/${action}`, { ...auth }, async (req, reply) => {
      const { id } = req.params as { id: string };
      const userId = (req.user as { sub: string }).sub;
      const session = db.sessions.get(id);
      if (!session || session.userId !== userId) return reply.code(404).send({ error: "session not found" });
      session.state = action === "approve" ? "active" : action === "reject" ? "rejected" : "ended";
      return { session };
    });
  }
}
