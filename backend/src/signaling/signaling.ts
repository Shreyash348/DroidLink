import type { FastifyInstance } from "fastify";
import { createHash } from "node:crypto";
import { MessageEnvelope, PROTOCOL_VERSION } from "@droidlink/shared";
import { db } from "../auth/store.js";

/** WebSocket signaling for WebRTC (Phase 8 transport, Phase 1 plumbing):
 *  authenticated clients join with ?token=<jwt>; messages are validated
 *  against the shared protocol and relayed to the peer named by deviceId.
 *  Only signaling is relayed here — media never touches this server except
 *  through TURN when NAT requires it. */
export async function registerSignaling(app: FastifyInstance) {
  const peers = new Map<string, Set<{ id: string; send: (s: string) => void }>>();
  app.get("/ws/signaling", { websocket: true }, async (socket, req) => {
    try {
      const url = new URL(req.url, "http://localhost");
      const rawToken = url.searchParams.get("token") ?? "";
      let payload: { sub: string };
      try {
        payload = app.jwt.verify<{ sub: string }>(rawToken);
      } catch {
        // Pairing-token auth (phone/laptop relay): sha256(token) must match a paired device.
        const deviceId = db.pairingTokens.get(createHash("sha256").update(rawToken).digest("hex"));
        if (!deviceId) throw new Error("unauthorized");
        payload = { sub: deviceId };
      }
      const deviceId = url.searchParams.get("deviceId") ?? payload.sub;
      const peer = { id: deviceId, send: (s: string) => socket.send(s) };
      if (!peers.has(deviceId)) peers.set(deviceId, new Set());
      peers.get(deviceId)!.add(peer);
      socket.send(JSON.stringify({ version: PROTOCOL_VERSION, type: "CONNECTION_STATUS", requestId: "welcome", payload: { status: "connected", deviceId } }));

      socket.on("message", (raw: Buffer) => {
        let parsed: unknown;
        try { parsed = JSON.parse(raw.toString()); } catch {
          socket.send(JSON.stringify({ version: PROTOCOL_VERSION, type: "ERROR", requestId: "bad", payload: { error: "invalid json" } }));
          return;
        }
        const msg = MessageEnvelope.safeParse(parsed);
        if (!msg.success) {
          socket.send(JSON.stringify({ version: PROTOCOL_VERSION, type: "ERROR", requestId: "bad", payload: { error: "protocol validation failed" } }));
          return;
        }
        const target = msg.data.deviceId;
        if (target && peers.has(target)) {
          for (const p of peers.get(target)!) if (p !== peer) p.send(JSON.stringify(msg.data));
        }
      });
      socket.on("close", () => peers.get(deviceId)?.delete(peer));
    } catch {
      socket.send(JSON.stringify({ version: PROTOCOL_VERSION, type: "ERROR", requestId: "auth", payload: { error: "unauthorized" } }));
      socket.close(4401, "unauthorized");
    }
  });
}
