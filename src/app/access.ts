import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { validSession } from "@/server/integration/auth";
import { getProfile, getWorkspace } from "@/server/data/profiles";
export async function requireSession() {
 if (!validSession((await cookies()).get("shortlist_session")?.value)) redirect("/login");
}
export async function activeProfile() {
 await requireSession();
 const id = getWorkspace().activeProfileId;
 if (!id) redirect("/onboarding");
 return getProfile(id);
}
