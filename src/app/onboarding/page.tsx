import { ProfileEditor } from "@/features/onboarding";
import { requireSession } from "../access";
export default async function Onboarding(){ await requireSession(); return <main className="workspace-form"><ProfileEditor /></main>; }
