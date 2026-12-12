import { TodayView } from "@/features/today";
import { activeProfile } from "../../access";
export default async function Page() {
 const profile=await activeProfile();
 return <TodayView key={profile.id} profileId={profile.id} timeZone={profile.preferences.timezone}/>;
}
