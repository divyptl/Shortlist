import { Pipeline } from "@/features/pipeline";
import { activeProfile } from "../../access";
export default async function Page({searchParams}:{searchParams:Promise<{add?:string}>}) {
 const profile=await activeProfile();
 return <Pipeline key={profile.id} profileId={profile.id} view="pipeline" add={(await searchParams).add==="1"}/>;
}
