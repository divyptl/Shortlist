import { Settings } from "@/features/settings";
import { activeProfile } from "../../access";
export default async function Page() {
 const profile=await activeProfile();
 return <Settings key={profile.id} profile={profile}/>;
}
