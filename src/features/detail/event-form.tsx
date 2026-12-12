"use client";

import { useState, type FormEvent } from "react";
import { EventInput, type ApplicationDetail } from "@/contracts/types";
import type { z } from "zod";
import { Button, Field, LabeledSelect } from "@/ui/primitives";
import { utcInstant, wallTime } from "./dates";
import styles from "./detail.module.css";

type Event = z.infer<typeof ApplicationDetail>["events"][number];
export function EventForm({ event, timeZone, busy, onSave, onCancel }: { event?: Event; timeZone: string;
  busy: boolean; onSave: (value: z.infer<typeof EventInput>) => void; onCancel: () => void }) {
  const start = event && wallTime(event.startsAt, timeZone), end = event?.endsAt && wallTime(event.endsAt, timeZone);
  const [kind, setKind] = useState<Event["kind"]>(event?.kind ?? "deadline");
  const [date, setDate] = useState(start?.slice(0, 10) ?? "");
  const [time, setTime] = useState(start?.slice(11) ?? "");
  const [error, setError] = useState("");
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const finish = String(form.get("end") ?? "");
    try {
      const localStart = date + "T" + (time.length === 5 ? time + ":00" : time);
      const value = EventInput.safeParse({ kind, title: form.get("title"),
        startsAt: start && event && start === localStart ? event.startsAt : utcInstant(date, time || "17:00", timeZone),
        endsAt: finish ? (end && event?.endsAt && (finish === end || finish + ":00" === end) ? event.endsAt : utcInstant(finish.slice(0, 10), finish.slice(11), timeZone)) : null });
      if (!value.success) throw new Error(value.error.issues[0]?.message ?? "Check the event details.");
      setError(""); onSave(value.data);
    } catch (e) { setError(e instanceof Error ? e.message : "Check the event details."); }
  }
  return <form onSubmit={submit} className={styles.form}>
    <LabeledSelect label="Event type" value={kind} onValueChange={v => setKind(v as Event["kind"])} options={["Deadline", "Interview", "Assessment"].map(label => ({ label, value: label.toLowerCase() }))} />
    <Field label="Title"><input name="title" required maxLength={240} defaultValue={event?.title ?? ""} /></Field>
    <div className={styles.inputs}>
      <Field label="Start date"><input type="date" required value={date} onChange={e => setDate(e.target.value)} /></Field>
      <Field label="Start time" hint={kind === "deadline" && !time ? "Defaults to 17:00 in " + timeZone + "." : timeZone}>
        <input type="time" step={1} required={kind !== "deadline"} value={time} onChange={e => setTime(e.target.value)} /></Field>
    </div>
    <Field label="End date and time" hint={"Optional · " + timeZone}><input type="datetime-local" name="end" step={1} defaultValue={end ?? ""} /></Field>
    {error && <p role="alert" className={styles.error}>{error}</p>}
    <div className={styles.footer}><Button disabled={busy} onClick={onCancel}>Cancel</Button><Button type="submit" variant="primary" disabled={busy}>Save event</Button></div>
  </form>;
}
