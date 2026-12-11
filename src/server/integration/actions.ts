import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { getDb } from "../../db/client";
import { renderCalendar, sendTestEmail } from "../../notifications";
import { failure } from "./http";

export { session } from "./auth";
export { syncSource } from "./sync";

export async function rotateCalendar() {
  const token = randomBytes(32).toString("base64url");
  const hash = createHash("sha256").update(token).digest("hex");
  getDb().prepare("UPDATE workspace SET calendar_token_hash = ? WHERE singleton = 1").run(hash);
  return Response.json({ data: { url: "/api/calendar/" + token } }, { headers: { "Cache-Control": "no-store" } });
}

export async function calendarFeed(token: string) {
  const row = getDb().prepare("SELECT calendar_token_hash AS hash FROM workspace WHERE singleton = 1").get() as { hash: string | null };
  if (!row.hash || !timingSafeEqual(Buffer.from(row.hash, "hex"), createHash("sha256").update(token).digest())) {
    return failure("not_found", "Calendar feed unavailable.");
  }
  return new Response(renderCalendar(getDb()), { headers: {
    "Content-Type": "text/calendar; charset=utf-8", "Cache-Control": "private, no-store",
    "Referrer-Policy": "no-referrer", "Content-Disposition": "inline; filename=shortlist.ics",
  } });
}

export async function testEmail(profileId: string) {
  try { return Response.json({ data: await sendTestEmail(getDb(), profileId) }); }
  catch { return failure("unavailable", "Test email could not be sent. Check the profile email and mail transport settings."); }
}
