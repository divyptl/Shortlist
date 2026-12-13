import { DashboardView } from "@/features/dashboard";
import { activeProfile } from "../../access";
import { getDb } from "@/db/client";
import { reportMonths } from "@/server/data/metrics";
export default async function Page() {
 const profile=await activeProfile();
 const { total } = getDb().prepare<[string], {total:number}>("SELECT count(*) AS total FROM applications WHERE profile_id=?").get(profile.id)!;
 return <DashboardView key={profile.id} profileId={profile.id} total={total} months={reportMonths(profile.preferences.timezone)}/>;
}
