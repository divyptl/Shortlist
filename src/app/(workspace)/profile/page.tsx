import { ProfilePage } from "@/features/profile";
import { activeProfile } from "../../access";
export default async function Page() {
 const profile=await activeProfile();
 return <ProfilePage key={profile.id} profile={profile}/>;
}
