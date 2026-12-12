import { GeistSans } from "geist/font/sans";
import "../ui/ui.css";
import "./workspace.css";
export const metadata = { title: "Shortlist", description: "Your job and internship workspace" };
export default function RootLayout({ children }: { children: React.ReactNode }) {
 return <html lang="en" className={GeistSans.variable}><body>{children}</body></html>;
}
