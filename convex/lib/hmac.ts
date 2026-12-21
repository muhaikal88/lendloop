// HMAC-SHA256 signing shared by both directions of the n8n integration.
// Signature input: `${timestamp}.${rawBody}`; header value: `sha256=<hex>`.

export const SIGNATURE_HEADER = "x-lendloop-signature";
export const TIMESTAMP_HEADER = "x-lendloop-timestamp";
export const MAX_SKEW_SECONDS = 300;

const encoder = new TextEncoder();

export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return Array.from(new Uint8Array(signature), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function signPayload(secret: string, body: string, nowMs = Date.now()) {
  const timestamp = Math.floor(nowMs / 1000).toString();
  const signature = `sha256=${await hmacSha256Hex(secret, `${timestamp}.${body}`)}`;
  return { timestamp, signature };
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export type VerifyResult = { ok: true } | { ok: false; reason: string };

export async function verifySignature(opts: {
  secret: string | undefined;
  body: string;
  timestamp: string | null;
  signature: string | null;
  nowMs?: number;
}): Promise<VerifyResult> {
  const { secret, body, timestamp, signature, nowMs = Date.now() } = opts;
  if (!secret) return { ok: false, reason: "server secret not configured" };
  if (!timestamp || !signature) return { ok: false, reason: "missing signature headers" };
  if (!/^\d{9,11}$/.test(timestamp)) return { ok: false, reason: "bad timestamp" };
  const skew = Math.abs(nowMs / 1000 - Number(timestamp));
  if (skew > MAX_SKEW_SECONDS) return { ok: false, reason: "timestamp outside allowed window" };
  const expected = `sha256=${await hmacSha256Hex(secret, `${timestamp}.${body}`)}`;
  return constantTimeEqual(expected, signature)
    ? { ok: true }
    : { ok: false, reason: "signature mismatch" };
}
