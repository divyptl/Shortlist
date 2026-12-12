import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { boundedBody, failure, rateLimited, SizeLimit } from "./http";

const cookieName = "shortlist_session";
const lifetime = 7 * 86400;
const globals = globalThis as typeof globalThis & {
  shortlistAuth?: { salt: Buffer; failures: number; windowEnd: number; generation: number };
};
const state = globals.shortlistAuth ??= { salt: randomBytes(32), failures: 0, windowEnd: 0, generation: 0 };
const digest = (value: string) => createHash("sha256").update(value).digest();
function signature(expiry: string, password: string) {
  return createHmac("sha256", state.salt).update(JSON.stringify([expiry, password, state.generation])).digest("hex");
}

export function validSession(cookie: string | undefined) {
  const password = process.env.TRACKER_PASSWORD;
  if (!password) return true;
  const parts = /^(\d{10,16})\.([0-9a-f]{64})$/.exec(cookie ?? "");
  if (!parts || Number(parts[1]) <= Date.now()) return false;
  return timingSafeEqual(Buffer.from(parts[2]!, "hex"), Buffer.from(signature(parts[1]!, password), "hex"));
}

function originError(request: Request) {
  if (["GET", "HEAD", "OPTIONS"].includes(request.method)) return null;
  const origin = request.headers.get("origin");
  const url = new URL(request.url);
  // Next can normalize a loopback hostname internally. Host preserves the browser-facing authority.
  const authority = request.headers.get("host") ?? url.host;
  if ((origin && origin !== url.protocol + "//" + authority) || request.headers.get("sec-fetch-site") === "cross-site") {
    return failure("forbidden", "Open Shortlist on its own origin to make changes.");
  }
  return null;
}

export function authorize(request: Request) {
  const denied = originError(request);
  if (denied) return denied;
  const cookie = request.headers.get("cookie")?.split(/;\s*/).find(part => part.startsWith(cookieName + "="));
  return validSession(cookie?.slice(cookieName.length + 1)) ? null : failure("unauthorized", "Sign in to Shortlist.");
}

export async function session(request: Request) {
  const denied = originError(request);
  if (denied) return denied;
  const password = process.env.TRACKER_PASSWORD;
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  const attributes = "; Path=/; HttpOnly; SameSite=Strict" + secure;
  if (request.method === "DELETE") {
    const rejected = authorize(request);
    if (rejected) return rejected;
    state.generation++;
    return new Response(null, { status: 204, headers: { "Set-Cookie": cookieName + "=; Max-Age=0" + attributes } });
  }
  if (!password) return Response.json({ data: { authenticated: true } });
  const now = Date.now();
  if (now >= state.windowEnd) {
    state.windowEnd = now + 60000;
    state.failures = 0;
  }
  if (state.failures >= 10) return rateLimited("Too many attempts. Try again shortly.", state.windowEnd - now);
  let body;
  try { body = JSON.parse((await boundedBody(request, 16384)).toString("utf8")); }
  catch (error) { return error instanceof SizeLimit ? failure("payload_too_large", "Password request is too large.") : failure("invalid_input", "Enter a password."); }
  if (typeof body?.password !== "string" || !timingSafeEqual(digest(body.password), digest(password))) {
    state.failures++;
    return failure("unauthorized", "Incorrect password.");
  }
  state.failures = 0;
  const expiry = String(now + lifetime * 1000);
  return Response.json({ data: { authenticated: true } }, { headers: {
    "Set-Cookie": cookieName + "=" + expiry + "." + signature(expiry, password) + "; Max-Age=" + lifetime + attributes,
    "Cache-Control": "no-store",
  } });
}
