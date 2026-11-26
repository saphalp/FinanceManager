const SESSION_COOKIE_NAME = "fm_session";

async function hmacSha256(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function isPasscodeLockEnabled(): boolean {
  return Boolean(process.env.APP_PASSCODE?.trim());
}

export function getSessionCookieName(): string {
  return SESSION_COOKIE_NAME;
}

export async function createSessionToken(passcode: string): Promise<string> {
  const payload = `unlocked:${Math.floor(Date.now() / 1000)}`;
  const sig = await hmacSha256(passcode, payload);
  return `${payload}.${sig}`;
}

export async function verifySessionToken(
  token: string | undefined,
  passcode: string
): Promise<boolean> {
  if (!token) return false;
  const idx = token.lastIndexOf(".");
  if (idx <= 0) return false;
  const payload = token.slice(0, idx);
  const sig = token.slice(idx + 1);
  const expected = await hmacSha256(passcode, payload);
  return timingSafeEqualStr(sig, expected);
}
