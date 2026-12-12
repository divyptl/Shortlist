import { notFound } from "next/navigation";
import {activeProfile} from "../../../access";
import {getDb} from "@/db/client";
import {ApplicationDetailView} from "@/features/detail";
export default async function Page({params}:{params:Promise<{id:string}>}){
 const profile=await activeProfile(), {id}=await params;
 if(!getDb().prepare("SELECT 1 FROM applications WHERE profile_id=? AND id=?").get(profile.id,id)) notFound();
 return <ApplicationDetailView key={id} id={id} timeZone={profile.preferences.timezone}/>;
}
