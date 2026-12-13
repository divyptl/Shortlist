import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MessageTemplates, type MessageSource } from "./messages";
import { People } from "./people";
import { ContactsPanel } from "../settings/contacts";
import { TemplatesPanel } from "../settings/templates";

const source: MessageSource = {
  title: "Data Analyst Intern", company: "Acme", stage: "Applied", history: [], events: [],
  contacts: [{ name: "Rita Recruiter", email: "rita@acme.example", referral: false }, { name: "Ref Friend", email: null, referral: true }],
};
const decode = (html: string) => html.replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/&quot;/g, '"');

describe("message composer", () => {
  it("offers every built-in, picks the recruiter for a follow-up and opens email", () => {
    const html = decode(renderToStaticMarkup(<MessageTemplates source={source} />));
    for (const label of ["Follow-up", "Referral ask", "Thank-you", "Cold email to recruiter", "LinkedIn connection note", "LinkedIn referral message"])
      expect(html).toContain(`>${label}</option>`);
    expect(html).toContain("Hi Rita,");
    expect(html).toContain("mailto:rita%40acme.example");
    expect(html).toContain(">Copy subject<");
    expect(html).not.toContain("LinkedIn profile");
  });

  it("switches a referral preset for someone without email to the LinkedIn message and opens their profile", () => {
    const preset = { kind: "referral", contact: { name: "Priya Sharma", email: null, url: "https://www.linkedin.com/in/priya" } };
    const html = decode(renderToStaticMarkup(<MessageTemplates source={source} preset={preset} />));
    expect(html).toMatch(/<option value="linkedin-referral" selected="">/);
    expect(html).toContain("Hi Priya,");
    expect(html).toContain('href="https://www.linkedin.com/in/priya"');
    expect(html).toContain("Copy and open LinkedIn profile");
    expect(html).not.toContain(">Subject<");
    expect(html).toMatch(/\d+ \/ 200/);
    expect(html).toContain("Priya Sharma</option>");
  });

  it("keeps an email referral for someone with an email and warns when a connection note is too long", () => {
    const withEmail = decode(renderToStaticMarkup(<MessageTemplates source={source} preset={{ kind: "referral", contact: { name: "Ref Friend", email: "ref@x.example" } }} />));
    expect(withEmail).toMatch(/<option value="referral" selected="">/);
    expect(withEmail).toContain("Hi Ref,");
    expect(withEmail).toContain("mailto:ref%40x.example");
    const long = { ...source, title: "Senior Principal Business Intelligence and Data Visualization Analyst, Global Supply Chain", company: "Consolidated International Logistics Holdings Worldwide" };
    const note = decode(renderToStaticMarkup(<MessageTemplates source={long} preset={{ kind: "linkedin-note" }} />));
    expect(note).toContain("Too long for a connection note");
    // The counter changes on every keystroke, so it is a description, not a live region; only crossing the limit is announced.
    expect(note).not.toContain("aria-live");
    const counter = /<p class="[^"]*" id="([^"]+)"><span[^>]*>\d+ \/ 200/.exec(note);
    expect(counter).not.toBeNull();
    expect(note).toContain(`aria-describedby="${counter![1]}"`);
    expect(note).toContain('<span class="ui-sr-only" role="status">Over the 200-character connection note limit.</span>');
    const short = decode(renderToStaticMarkup(<MessageTemplates source={source} preset={{ kind: "linkedin-note" }} />));
    expect(short).toContain('<span class="ui-sr-only" role="status"></span>');
    expect(note).toContain("No LinkedIn profile saved for Ref Friend");
  });

  it("ignores an unknown preset template", () => {
    const html = decode(renderToStaticMarkup(<MessageTemplates source={source} preset={{ kind: "nonsense" }} />));
    expect(html).toMatch(/<option value="follow-up" selected="">/);
  });
});

describe("people and settings panels", () => {
  it("render their first state", () => {
    expect(decode(renderToStaticMarkup(<People company="Acme" title="Analyst" jobUrl={null} />))).toContain("Looking for people at Acme");
    const contacts = decode(renderToStaticMarkup(<ContactsPanel />));
    expect(contacts).toContain("https://www.linkedin.com/mypreferences/d/download-my-data");
    expect(contacts).toContain("It stays on your server.");
    const templates = decode(renderToStaticMarkup(<TemplatesPanel />));
    expect(templates).toContain("LinkedIn connection note");
    expect(templates).toContain("Duplicate to edit");
  });
});
