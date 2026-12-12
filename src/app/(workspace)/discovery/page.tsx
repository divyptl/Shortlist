import { SearchShortcuts } from "@/features/pipeline/shortcuts";
import { Pipeline } from "@/features/pipeline";
import { activeProfile } from "../../access";
export default async function Page({searchParams}:{searchParams:Promise<{setup?:string}>}) {
 const profile=await activeProfile();
 const adzunaConfigured=Boolean(process.env.ADZUNA_APP_ID?.trim() && process.env.ADZUNA_APP_KEY?.trim());
 const setup=(await searchParams).setup==="1";
 return <><SearchShortcuts role={profile.roles[0] ?? profile.keywords[0]} country={profile.countries[0]}/><Pipeline key={profile.id} profileId={profile.id} view="discovery" add={false} discovery={{setup,adzunaConfigured}}/></>;
}
