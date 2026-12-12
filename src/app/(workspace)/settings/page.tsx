import { Settings } from "@/features/settings";
import { activeProfile } from "../../access";
export default async function Page() {
 const profile=await activeProfile();
 const {MAIL_FROM, MAIL_TRANSPORT = "smtp", RESEND_API_KEY, SMTP_HOST, SMTP_USER, SMTP_PASS} = process.env;
 const mailConfigured = Boolean(MAIL_FROM && (
   MAIL_TRANSPORT === "resend" && RESEND_API_KEY ||
   MAIL_TRANSPORT === "smtp" && SMTP_HOST && (!SMTP_USER || SMTP_PASS)
 ));
 return <Settings key={profile.id} profile={profile} mailConfigured={mailConfigured}/>;
}
