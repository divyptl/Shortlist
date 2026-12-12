"use client";

import { useEffect, useState } from "react";
import type { z } from "zod";
import { api } from "@/client/api";
import { Dashboard } from "@/contracts/types";
import { EmptyState, ErrorState, LoadingState } from "@/ui/primitives";
import styles from "./dashboard.module.css";

type Metrics = z.infer<typeof Dashboard>;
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

function DashboardMetrics({ data, total }: { data: Metrics; total: number }) {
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
      </div>
    </>
  );
}

function ProfileDashboard({ profileId, total }: { profileId: string; total: number }) {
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
  return <DashboardMetrics data={state.data} total={total} />;
}

export function DashboardView({ profileId, total }: { profileId: string; total:number }) {
  return (
    <section className={styles.dashboard} aria-label="Application dashboard">
      <ProfileDashboard key={profileId} profileId={profileId} total={total} />
    </section>
  );
}
