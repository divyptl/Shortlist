"use client";

import { useEffect, useState } from "react";
import type { z } from "zod";
import { api } from "@/client/api";
import { Dashboard, MonthlyReport } from "@/contracts/types";
import { Button, EmptyState, ErrorState, Field, LoadingState } from "@/ui/primitives";
import styles from "./dashboard.module.css";

type Metrics = z.infer<typeof Dashboard>;
type Report = z.infer<typeof MonthlyReport>;
type LoadState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; data: Metrics };

const percent = new Intl.NumberFormat("en", {
  style: "percent",
  maximumFractionDigits: 1,
});
const shortDate = new Intl.DateTimeFormat("en", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

const monthName = new Intl.DateTimeFormat("en", { month: "long", year: "numeric", timeZone: "UTC" });
const formatMonth = (month: string) => monthName.format(new Date(`${month}-01T00:00:00Z`));
const days = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });
type ReportState = { status: "loading" } | { status: "error" } | { status: "ready"; report: Report };

/** One month of activity. months is newest first: the current month to date, then full months. */
function MonthlyReportPanel({ profileId, months }: { profileId: string; months: string[] }) {
  const [month, setMonth] = useState(months[1] ?? months[0]!);
  const [state, setState] = useState<ReportState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    api<unknown>(`/api/reports/monthly?${new URLSearchParams({ profileId, month })}`, { signal: controller.signal })
      .then(payload => { if (!controller.signal.aborted) setState({ status: "ready", report: MonthlyReport.parse(payload) }); },
        () => { if (!controller.signal.aborted) setState({ status: "error" }); });
    return () => controller.abort();
  }, [profileId, month, attempt]);
  const toDate = month === months[0];
  const title = `${formatMonth(month)}${toDate ? " so far" : ""}`;
  return <section className={`${styles.panel} ${styles.report}`} aria-labelledby="report-title">
    <div className={styles.reportHead}>
      <div><h2 id="report-title">Monthly report</h2><p>Your job search in {title}: applications sent, the replies, interviews and offers that came in, and where those applications are now.</p></div>
      <Field label="Month"><select value={month} onChange={event => { setState({ status: "loading" }); setMonth(event.target.value); }}>
        {months.map((value, index) => <option key={value} value={value}>{formatMonth(value)}{index === 0 ? " (to date)" : ""}</option>)}
      </select></Field>
    </div>
    {state.status === "loading" ? <LoadingState label="Loading monthly report" rows={4} />
      : state.status === "error" ? <ErrorState title="Report unavailable" description="Try loading this month’s report again." onRetry={() => { setState({ status: "loading" }); setAttempt(value => value + 1); }} />
      : <ReportBody report={state.report} title={title} />}
  </section>;
}

function reportIsEmpty(report: Report) {
  return report.applications === 0 && report.responses === 0 && report.interviews === 0 && report.offers === 0
    && report.byStage.every(row => row.count === 0) && report.bySource.every(row => row.applications === 0 && row.strongMatches === 0)
    && report.topCompanies.length === 0;
}

function ReportBody({ report, title }: { report: Report; title: string }) {
  if (reportIsEmpty(report)) return <p className={styles.reportEmpty}>Nothing recorded in {title}. Applications you send show up here.</p>;
  const stages = report.byStage.filter(row => row.count > 0);
  const peak = Math.max(1, ...stages.map(row => row.count));
  const tiles: [string, string, string?][] = [
    ["Applications", String(report.applications)],
    ["Responses", String(report.responses)],
    ["Response rate", report.responseRate === null ? "—" : percent.format(report.responseRate), report.responseRate === null ? "No applications sent" : undefined],
    ["Interviews", String(report.interviews)],
    ["Offers", String(report.offers)],
    ["Median days to response", report.medianDaysToResponse === null ? "—" : days.format(report.medianDaysToResponse), report.medianDaysToResponse === null ? "No responses yet" : undefined],
  ];
  return <>
    <dl className={styles.tiles}>{tiles.map(([label, value, note]) => <div key={label}><dt>{label}</dt><dd>{value}</dd>{note && <dd className={styles.tileNote}>{note}</dd>}</div>)}</dl>
    <div className={styles.reportGrid}>
      <div>
        <h3>Where this month’s applications are now</h3>
        {stages.length ? <table className={styles.table}>
          <caption className="ui-sr-only">Applications from {title} by current stage</caption>
          <thead><tr><th scope="col">Stage</th><th scope="col">Applications</th></tr></thead>
          <tbody>{stages.map(({ stage, count }) => <tr key={stage}><th scope="row">{stage}</th><td><div className={styles.funnelValue}>
            <span className={styles.track} aria-hidden="true"><span className={styles.fill} style={{ width: `${100 * count / peak}%` }} /></span>{count}</div></td></tr>)}</tbody>
        </table> : <p>No stages recorded.</p>}
      </div>
      <div>
        <h3>Top companies</h3>
        {report.topCompanies.length ? <table className={styles.table}>
          <caption className="ui-sr-only">Companies you applied to most in {title}</caption>
          <thead><tr><th scope="col">Company</th><th scope="col">Applications</th></tr></thead>
          <tbody>{report.topCompanies.map(({ company, applications }) => <tr key={company}><th scope="row">{company}</th><td>{applications}</td></tr>)}</tbody>
        </table> : <p>No applications this month.</p>}
      </div>
    </div>
    {report.bySource.length > 0 && <div className={styles.sources}>
      <h3>By source</h3>
      <p>Strong matches are jobs first found by that source this month that match you 70% or more.</p>
      <div className={styles.scroll}><table className={styles.table}>
        <caption className="ui-sr-only">Applications, responses and strong matches by job source in {title}</caption>
        <thead><tr><th scope="col">Source</th><th scope="col">Applications</th><th scope="col">Responses</th><th scope="col">Response rate</th><th scope="col">Strong matches</th></tr></thead>
        <tbody>{report.bySource.map(row => <tr key={row.provider}><th scope="row">{row.label}</th><td>{row.applications}</td><td>{row.responses}</td>
          <td>{row.applications ? percent.format(row.responses / row.applications) : "—"}</td><td>{row.strongMatches}</td></tr>)}</tbody>
      </table></div>
    </div>}
  </>;
}

function GoalPanel({ profileId, goal, onChange }: { profileId: string; goal: Metrics["goal"]; onChange: (target: number | null) => void }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(String(goal.target ?? 5));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function save(target: number | null) {
    if (target !== null && (!Number.isInteger(target) || target < 1 || target > 100)) { setError("Enter a whole number from 1 to 100."); return; }
    setBusy(true); setError("");
    try {
      await api(`/api/profiles/${profileId}/goal`, { method: "PUT", body: JSON.stringify({ weeklyGoal: target }) });
      onChange(target); setEditing(false);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not save the goal."); }
    finally { setBusy(false); }
  }
  const { target, done, weeksMet } = goal;
  const left = target === null ? 0 : Math.max(0, target - done);
  return <section className={`${styles.panel} ${styles.goal}`} aria-labelledby="goal-title">
    <div className={styles.goalHead}><h2 id="goal-title">Weekly goal</h2>
      {!editing && <Button size="sm" variant="quiet" onClick={() => setEditing(true)}>{target === null ? "Set goal" : "Change"}</Button>}</div>
    {editing ? <form className={styles.goalForm} onSubmit={event => { event.preventDefault(); void save(Number(value)); }}>
      <Field label="Applications per week" error={error || undefined}><input type="number" min={1} max={100} value={value} onChange={e => setValue(e.target.value)} autoFocus /></Field>
      <Button type="submit" variant="primary" size="sm" disabled={busy}>Save</Button>
      <Button size="sm" disabled={busy} onClick={() => { setEditing(false); setError(""); }}>Cancel</Button>
      {target !== null && <Button size="sm" variant="quiet" disabled={busy} onClick={() => void save(null)}>Remove goal</Button>}
    </form> : target === null ? <p>Set a number of applications to send each week and track it here and on Today.</p> : <>
      <strong className={styles.rate}>{done} <span>of {target}</span></strong>
      <div className={styles.goalTrack} role="progressbar" aria-label="Applications this week" aria-valuemin={0} aria-valuemax={target} aria-valuenow={Math.min(done, target)}>
        <span style={{ width: `${Math.min(100, 100 * done / target)}%` }} /></div>
      <p>{left ? `${left} more to reach this week’s goal.` : "Goal reached this week. Nice work."} Met in {weeksMet} of the last 12 weeks.</p>
    </>}
  </section>;
}

function DashboardMetrics({ data, total, profileId, months, onGoal }: { data: Metrics; total: number; profileId: string; months: string[]; onGoal: (target: number | null) => void }) {
  const { funnel, response } = data;
  const weeks = [...data.weeks].sort((a, b) => a.weekStart.localeCompare(b.weekStart));
  const peakWeek = Math.max(1, ...weeks.map(row => row.applications));
  const empty = response.submitted === 0 && funnel.every(row => row.count === 0)
    && weeks.every(row => row.applications === 0);

  return (
    <>
      {empty && <EmptyState title="No application activity yet" description="Add an application in the pipeline to start tracking this profile." />}
      <div className={styles.metrics}>
        <section className={styles.panel}>
          <h2>Conversion funnel</h2>
          <p>Unique applications that reached each recorded stage.</p>
          {funnel.length > 0 ? (
            <table className={styles.table}>
              <caption className="ui-sr-only">Applications reaching each stage</caption>
              <thead><tr><th scope="col">Stage</th><th scope="col">Applications</th><th scope="col">Share of pipeline</th></tr></thead>
              <tbody>
                {funnel.map(({ stage, count }) => (
                  <tr key={stage}>
                    <th scope="row">{stage}</th>
                    <td>
                      <div className={styles.funnelValue}>
                        <span className={styles.track} aria-hidden="true">
                          <span className={styles.fill} style={{ width: `${100 * count / Math.max(total, 1)}%` }} />
                        </span>
                        {count}
                      </div>
                    </td>
                    <td>{total ? percent.format(count / total) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p>No stages recorded.</p>}
        </section>
        <GoalPanel profileId={profileId} goal={data.goal} onChange={onGoal} />
        <section className={styles.panel}>
          <h2>Response rate</h2>
          <strong className={styles.rate}>
            {response.submitted > 0 ? percent.format(response.responded / response.submitted) : "—"}
          </strong>
          <p>{response.responded} of {response.submitted} submitted applications received a response.</p>
        </section>
        <section className={`${styles.panel} ${styles.volume}`}>
          <h2>Weekly submissions</h2>
          <p>First transitions to Applied, by week starting Monday.</p>
          <div className={styles.plot} aria-hidden="true">
            {weeks.map(({ weekStart, applications }) => (
              <div className={styles.column} key={weekStart}>
                <span className={styles.bar} style={{ height: `${100 * applications / peakWeek}%` }} title={`${weekStart} · ${applications}`} />
              </div>
            ))}
          </div>
          <div className={styles.axis} aria-hidden="true">
            {weeks.filter((_, i) => i === 0 || i === weeks.length - 1).map(week => (
              <span key={week.weekStart}>{shortDate.format(new Date(`${week.weekStart}T00:00:00Z`))}</span>
            ))}
          </div>
          <details className={styles.details}>
            <summary>View weekly counts</summary>
            <table className={styles.table}>
              <caption className="ui-sr-only">Submissions over the last 12 weeks</caption>
              <thead><tr><th scope="col">Week starting</th><th scope="col">Applications</th></tr></thead>
              <tbody>
                {weeks.map(({ weekStart, applications }) => (
                  <tr key={weekStart}>
                    <th scope="row"><time dateTime={weekStart}>{weekStart}</time></th>
                    <td>{applications}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </section>
        <MonthlyReportPanel profileId={profileId} months={months} />
      </div>
    </>
  );
}

function ProfileDashboard({ profileId, total, months }: { profileId: string; total: number; months: string[] }) {
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const query = new URLSearchParams({ profileId });
        const payload = await api<unknown>(`/api/dashboard?${query}`, { signal: controller.signal });
        const data = Dashboard.parse(payload);
        if (!controller.signal.aborted) setState({ status: "ready", data });
      } catch {
        if (!controller.signal.aborted) setState({ status: "error" });
      }
    }
    void load();
    return () => controller.abort();
  }, [profileId, attempt]);

  function retry() {
    setState({ status: "loading" });
    setAttempt(previous => previous + 1);
  }

  if (state.status === "error") {
    return <ErrorState title="Dashboard unavailable" description="Try loading this profile’s metrics again." onRetry={retry} />;
  }
  if (state.status === "loading") {
    return (
      <div className={styles.metrics}>
        <div className={styles.panel}><LoadingState label="Loading conversion funnel" rows={5} /></div>
        <div className={styles.panel}><LoadingState label="Loading response rate" rows={2} /></div>
        <div className={`${styles.panel} ${styles.volume}`}><LoadingState label="Loading weekly submissions" rows={4} /></div>
      </div>
    );
  }
  const ready = state.data;
  return <DashboardMetrics data={ready} total={total} profileId={profileId} months={months} onGoal={target => setState({ status: "ready", data: { ...ready,
    goal: { target, done: ready.goal.done, weeksMet: target === null ? 0 : ready.weeks.filter(week => week.applications >= target).length } } })} />;
}

export function DashboardView({ profileId, total, months }: { profileId: string; total: number; months: string[] }) {
  return (
    <section className={styles.dashboard} aria-label="Application dashboard">
      <ProfileDashboard key={profileId} profileId={profileId} total={total} months={months} />
    </section>
  );
}
