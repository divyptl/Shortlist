import {redirect} from "next/navigation";
import {activeProfile} from "./access";
export default async function Home(){ await activeProfile(); redirect("/discovery"); }
