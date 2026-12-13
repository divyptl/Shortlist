"use client";

import Link from "next/link";
import { useMemo } from "react";
import { planResumeCheck } from "../../shared/resume-tips";
import styles from "./detail.module.css";

type Props = { title: string; requirements: string[]; fit: { met: string[]; missing: string[]; total: number }; profileSkills: string[]; compact?: boolean };

const chips = (skills: string[], label: string) => <ul className={styles.chips} aria-label={label}>{skills.map(skill => <li key={skill}>{skill}</li>)}</ul>;
const addSkills = <>Add skills or upload a resume in <Link href="/profile">your profile</Link> to compare.</>;
const honesty = "Only add skills you can talk about in an interview.";

/** Compares the posting's recognized skills with the profile. Deterministic: tips come from fixed skill families and templates. */
export function ResumeCheck({ title, requirements, fit, profileSkills, compact = false }: Props) {
  const plan = useMemo(() => planResumeCheck({ title, requirements, fit, profileSkills }), [title, requirements, fit, profileSkills]);
  const { comparable, total, matched, missing, tips, keywords } = plan;

  if (compact) {
    if (!total) return null;
    if (!comparable) return <p className={styles.resumeCompact}>{addSkills} {total} listed: {plan.requirements.slice(0, 3).join(", ")}{total > 3 ? "…" : ""}</p>;
    const top = tips.slice(0, 3);
    const counts = `Resume check · ${matched.length} of ${total} matched${missing.length ? ` · ${missing.length} to close` : ""}`;
    if (!top.length) return <p className={styles.resumeCompact}>{counts}</p>;
    return <details className={styles.resumeCompact}>
      <summary>{counts} · Top gaps: {top.map(tip => tip.kind === "related" ? `${tip.skill} (close to your ${tip.related})` : tip.skill).join(", ")}</summary>
      <ul className={styles.tips}>{top.map(tip => <Tip key={tip.skill} tip={tip} />)}</ul>
      <p className={styles.honesty}>{honesty}</p>
    </details>;
  }

  return <div className={styles.resumeCheck}>
    <p className={styles.summary}><strong>{!total ? "No recognized requirements" : !comparable ? `Add skills to compare (${total} listed)` : `You meet ${matched.length} of ${total} requirements`}</strong></p>
    {!total ? <p>We did not detect skills from this listing. Check the listing description for full details.</p>
      : !comparable ? <><p>{addSkills}</p>
        <div className={`${styles.skillFit} ${styles.skillFitSingle}`}><div><h3>Requirements this listing names</h3>{chips(plan.requirements, "Requirements this listing names")}</div></div></>
      : <>
        <div className={styles.skillFit}>
          <div><h3>Requirements met by your profile</h3>{matched.length ? chips(matched, "Requirements met by your profile") : <p>No listed requirements matched your skills yet.</p>}</div>
          <div><h3>Requirements missing from your profile</h3>{missing.length ? chips(missing, "Requirements missing from your profile") : <p>You meet all recognized listing requirements.</p>}</div>
        </div>
        {keywords.length > 0 && <p className={styles.keywords}><span>Keywords to mirror</span>{keywords.join(", ")}</p>}
        {tips.length > 0 && <div className={styles.block}><h3>How to close the gap</h3>
          <ul className={styles.tips}>{tips.map(tip => <Tip key={tip.skill} tip={tip} />)}</ul>
          <p className={styles.honesty}>{honesty}</p></div>}
      </>}
  </div>;
}

function Tip({ tip }: { tip: ReturnType<typeof planResumeCheck>["tips"][number] }) {
  return <li><strong>{`${tip.skill}:`}</strong> {tip.kind === "related" ? tip.text
    : <><span className={styles.templateLabel}>Template to fill in</span> <span className={styles.template}>{tip.text}</span></>}</li>;
}
