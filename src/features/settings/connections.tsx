"use client";
import { ContactsPanel } from "./contacts";
import { TemplatesPanel } from "./templates";
import "./settings.module.css";

/** People you know and the messages you send them: LinkedIn connections, your contacts and message templates. */
export function Connections() {
  return <div className="settings-page">
    <header className="settings-heading"><div><p>Your LinkedIn connections and other contacts, so Jobs can show who you know at each company, and the message templates you use to reach them.</p></div></header>
    <ContactsPanel />
    <TemplatesPanel />
  </div>;
}
