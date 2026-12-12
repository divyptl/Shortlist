import { SearchShortcuts } from "@/features/pipeline/shortcuts";
import { Pipeline } from "@/features/pipeline";
import { seasonLabel } from "@/sources/season";
import { activeProfile } from "../../access";
export default async function Page({searchParams}:{searchParams:Promise<{setup?:string}>}) {
 const profile=await activeProfile();
 const adzunaConfigured=Boolean(process.env.ADZUNA_APP_ID?.trim() && process.env.ADZUNA_APP_KEY?.trim());
 const setup=(await searchParams).setup==="1";
 return <><Pipeline key={profile.id} profileId={profile.id} view="discovery" add={false}
   discovery={{setup,adzunaConfigured,season:profile.season?seasonLabel(profile.season):null}}/>
   <SearchShortcuts role={profile.roles[0] ?? profile.keywords[0]} country={profile.countries[0]}/></>;
}
