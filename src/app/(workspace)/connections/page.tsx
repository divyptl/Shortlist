import { Connections } from "@/features/settings/connections";
import { activeProfile } from "../../access";
export default async function Page() {
 await activeProfile();
 return <Connections/>;
}
