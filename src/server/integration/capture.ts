import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { CaptureInput } from "../../contracts/types";
import { getDb } from "../../db/client";
import { foundOn } from "../../features/pipeline/platforms";
import { captureListing } from "../../sources/capture";
import { createApplication } from "../data/applications";
import { DataError } from "../data/errors";
import { lookupListing } from "../data/listings";
import { getWorkspace } from "../data/profiles";
import { findDuplicates } from "../data/today";
import { boundedBody, failure, rateLimited, SizeLimit } from "./http";

const MAX_BODY = 256 * 1024;
const WINDOW = 60_000;
const MAX_SAVES = 30;
const MAX_FAILURES = 10;
const globals = globalThis as typeof globalThis & { shortlistCapture?: { windowEnd: number; saves: number; failures: number } };
const limitWindow = () => globals.shortlistCapture ??= { windowEnd: 0, saves: 0, failures: 0 };
const hashOf = (token: string) => createHash("sha256").update(token).digest();
const noStore = { "Cache-Control": "no-store" };
// Chrome extension IDs are 32 letters a-p. Only these origins get CORS, and only on the capture route.
const EXTENSION_ORIGIN = /^chrome-extension:\/\/[a-p]{32}$/;

function extensionOrigin(request: Request) {
  const origin = request.headers.get("origin") ?? "";
  return EXTENSION_ORIGIN.test(origin) ? origin : null;
}

function withCors(request: Request, response: Response) {
  response.headers.append("Vary", "Origin");
  const origin = extensionOrigin(request);
  if (origin) response.headers.set("Access-Control-Allow-Origin", origin);
  return response;
}

/** Answers the CORS preflight for POST /api/capture. Only browser-extension origins are allowed; credentials are never allowed. */
export function capturePreflight(request: Request) {
  const origin = extensionOrigin(request);
  if (!origin) return withCors(request, failure("forbidden", "Only the Shortlist browser extension can call this address from another origin."));
  return new Response(null, { status: 204, headers: {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Max-Age": "600",
    Vary: "Origin",
  } });
}

/** Creates a new capture token, replacing any previous one. The token is returned once and only its hash is stored. */
export function rotateCaptureToken() {
  const token = randomBytes(32).toString("base64url");
  getDb().prepare("UPDATE workspace SET capture_token_hash = ? WHERE singleton = 1").run(hashOf(token).toString("hex"));
  return Response.json({ data: { token } }, { headers: noStore });
}

export function revokeCaptureToken() {
  getDb().prepare("UPDATE workspace SET capture_token_hash = NULL WHERE singleton = 1").run();
  return new Response(null, { status: 204 });
}

export function captureTokenStatus() {
  return Response.json({ data: { configured: storedHash() !== null } }, { headers: noStore });
}

function storedHash(): Buffer | null {
  const row = getDb().prepare("SELECT capture_token_hash AS hash FROM workspace WHERE singleton = 1").get() as { hash: string | null } | undefined;
  return row?.hash ? Buffer.from(row.hash, "hex") : null;
}

function tokenValid(request: Request) {
  const stored = storedHash();
  const token = /^Bearer\s+([A-Za-z0-9_-]{20,128})$/.exec(request.headers.get("authorization") ?? "")?.[1];
  return !!stored && !!token && timingSafeEqual(stored, hashOf(token));
}

/** Saves the page the browser extension sent to the active profile's pipeline. */
export async function capturePage(request: Request, now = Date.now()) {
  return withCors(request, await saveCapturedPage(request, now));
}

async function saveCapturedPage(request: Request, now: number) {
  const limits = limitWindow();
  if (now >= limits.windowEnd) Object.assign(limits, { windowEnd: now + WINDOW, saves: 0, failures: 0 });
  if (limits.failures >= MAX_FAILURES || limits.saves >= MAX_SAVES) return rateLimited("Too many capture requests. Try again shortly.", limits.windowEnd - now);
  if (!tokenValid(request)) {
    limits.failures++;
    return failure("unauthorized", "Capture token is missing or revoked. Generate a new one in Shortlist Settings and paste it into the extension options.");
  }
  limits.saves++;
  let body: unknown;
  try { body = JSON.parse((await boundedBody(request, MAX_BODY)).toString("utf8")); }
  catch (error) { return error instanceof SizeLimit ? failure("payload_too_large", "This page sent too much data to save.") : failure("invalid_input", "Send the page as JSON."); }
  const parsed = CaptureInput.safeParse(body);
  if (!parsed.success) return failure("invalid_input", "Only http and https pages with a public host name can be saved.");
  const profileId = getWorkspace().activeProfileId;
  if (!profileId) return failure("conflict", "Create a profile in Shortlist before saving pages.");
  const input = captureListing(parsed.data);
  const existing = lookupListing(profileId, parsed.data.url);
  const platform = foundOn(parsed.data.url);
  const title = existing?.title ?? input.title, company = existing?.company ?? input.company;
  try {
    const application = createApplication({ profileId, listing: existing?.id ?? input });
    // Same company and role already tracked under another profile, or under another link in this one.
    const alsoIn = [...new Set(findDuplicates(company, title, application.id, profileId).map(d => d.sameProfile ? "this profile (another link)" : d.profileName))];
    return Response.json({ data: { applicationId: application.id, title, foundOn: platform, alreadySaved: false, alsoIn } }, { status: 201, headers: noStore });
  } catch (error) {
    if (error instanceof DataError && error.code === "conflict") {
      return Response.json({ data: { applicationId: null, title, foundOn: platform, alreadySaved: true, alsoIn: [] } }, { headers: noStore });
    }
    throw error;
  }
}
