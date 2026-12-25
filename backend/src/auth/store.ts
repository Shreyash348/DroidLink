import { randomUUID, scryptSync, timingSafeEqual } from "node:crypto";

/** In-memory development store. When DATABASE_URL is configured the same
 *  shapes map 1:1 onto the Drizzle schema in database/schema.ts; the
 *  in-memory store exists so the API runs/tests pass without Docker. */
export interface User { id: string; email: string; passwordHash: string; createdAt: string }
export interface Device { id: string; userId: string; name: string; model?: string; platform: string; serial?: string; trusted: boolean; createdAt: string }
export interface Session { id: string; userId: string; deviceId: string; state: string; options: unknown; createdAt: string }

export const db = {
  users: new Map<string, User>(),
  devices: new Map<string, Device>(),
  sessions: new Map<string, Session>(),
  /** sha256(pairingToken) -> deviceId, for phone/laptop relay auth. */
  pairingTokens: new Map<string, string>(),
};

export function hashPassword(password: string): string {
  const salt = randomUUID();
  return `${salt}:${scryptSync(password, salt, 64).toString("hex")}`;
}
export function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const candidate = scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, "hex");
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}
export const newId = () => randomUUID();
