import { Pipeline } from "@/features/pipeline";
import { activeProfile } from "../../access";
export default async function Page() {
 const profile=await activeProfile();
 return <Pipeline key={profile.id} profileId={profile.id} view="discovery" add={false}/>;
}
