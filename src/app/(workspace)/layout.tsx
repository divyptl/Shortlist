import {activeProfile} from "../access";
import {listProfiles} from "@/server/data/profiles";
import {Navigation} from "./navigation";
export default async function Layout({children}:{children:React.ReactNode}) {
 const profile=await activeProfile();
 return <Navigation profiles={listProfiles().map(({id,name})=>({id,name}))} active={profile.id}>{children}</Navigation>;
}
