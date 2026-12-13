"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { z } from "zod";
import { ExternalLink, Users } from "lucide-react";
import { api } from "../../client/api";
import type { Contact, ContactMatch } from "../../contracts/types";
import { Button } from "../../ui/primitives";
import styles from "./detail.module.css";
import outreach from "./outreach.module.css";

type Known = z.infer<typeof ContactMatch>;
type State = { company: string; people: Known[] | null; error: string };

/**
 * People you know at the job's company, from your LinkedIn connections and contacts you added. Exact company matches
 * come first; a company that only shares the first words ("Google" and "Google Cloud") is listed as a possibility.
 */
export function People({ company, title, onAsk }: {
  company: string; title: string; jobUrl: string | null; onAsk?: (contact: z.infer<typeof Contact>) => void;
}) {
  const [state, setState] = useState<State>({ company, people: null, error: "" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    api<Known[]>("/api/contacts?" + new URLSearchParams({ company }), { signal: controller.signal })
      .then(people => { if (!controller.signal.aborted) setState({ company, people, error: "" }); },
        error => { if (!controller.signal.aborted) setState({ company, people: [], error: error instanceof Error ? error.message : "People could not be loaded." }); });
    return () => controller.abort();
  }, [company, attempt]);
  const current = state.company === company ? state : { company, people: null, error: "" };
  const exact = current.people?.filter(p => p.match === "exact") ?? [];
  const possible = current.people?.filter(p => p.match === "prefix") ?? [];
  const row = ({ match: _match, ...person }: Known) => { void _match; return <li key={person.id} className={outreach.person}>
    <div className={outreach.personCopy}><strong>{person.name}</strong>
      <span>{[person.position, person.company].filter(Boolean).join(" · ")}</span>
      <span className={outreach.personLinks}>
        {person.url && <a href={person.url} target="_blank" rel="noopener noreferrer"><ExternalLink aria-hidden="true"/>LinkedIn profile</a>}
        {person.email && <a href={"mailto:" + person.email}>{person.email}</a>}
      </span></div>
    {onAsk && <Button size="sm" onClick={() => onAsk(person)} aria-label={`Ask ${person.name} for a referral for ${title}`}>Ask for a referral</Button>}
  </li>; };

  return <section className={styles.card} aria-labelledby="people-title" aria-busy={current.people === null}>
    <header><h2 id="people-title"><Users aria-hidden="true"/>People you know</h2></header>
    <div className={outreach.people}>
      {current.people === null ? <p className={outreach.hint}>Looking for people at {company}…</p>
        : current.error ? <p className={outreach.hint} role="alert">{current.error} <Button size="sm" variant="quiet" onClick={() => { setState({ company, people: null, error: "" }); setAttempt(n => n + 1); }}>Try again</Button></p>
        : !exact.length && !possible.length ? <p className={outreach.hint}>No one you know at {company} yet. <Link href="/settings#contacts">Import your LinkedIn connections in Settings.</Link>{" "}
          <a href={"https://www.linkedin.com/search/results/people/?" + new URLSearchParams({ keywords: company })} target="_blank" rel="noopener noreferrer">Search LinkedIn for people at {company}</a></p>
        : <>
          {exact.length > 0 && <ul aria-label={`People at ${company}`}>{exact.map(row)}</ul>}
          {possible.length > 0 && <><p className={outreach.possibly}>Possibly at {company}</p>
            <ul aria-label={`Possibly at ${company}`}>{possible.map(row)}</ul></>}
        </>}
    </div>
  </section>;
}
