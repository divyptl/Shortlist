"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import type { z } from 'zod';
import { api } from '@/client/api';
import { Experience, Opportunity, Profile, ProfileInput, type ProfileData } from '@/contracts/types';
import { defaultPreferences } from '@/shared/preferences';
import { Button, Field } from '@/ui/primitives';
import { CountryPicker } from './countries';
import { seasonOptions } from '@/features/profile/options';
import { timezoneCountry } from '@/shared/timezone-country';
import { countryCurrency } from '@/shared/currency';
import { RESUME_PROBLEM_KEY } from './resume-problem';
import styles from './editor.module.css';

export type { ProfileData } from '@/contracts/types';

type Props = { profile?: ProfileData; onSaved?: (profile: ProfileData) => void };
type OpportunityType = z.infer<typeof Opportunity>;

const titles = ['Choose opportunity types', 'Set matching preferences', 'Set notifications and reminders'];
const opportunityLabels: Record<OpportunityType, string> = {
  internship: 'Internship', 'full-time': 'Full-time', 'part-time': 'Part-time',
  'co-op': 'Co-op', research: 'Research', freelance: 'Freelance',
};
const listFields = [
  ['roles', 'Roles'], ['keywords', 'Keywords'], ['locations', 'Locations'], ['companies', 'Companies'],
] as const;


function text(data: FormData, key: string) {
  return String(data.get(key) ?? '').trim();
}

function optionalNumber(value: string) {
  return value === '' ? null : Number(value);
}

export function ProfileEditor(props: Props) {
  return <EditorForm key={props.profile?.id ?? 'new'} {...props} />;
}

function EditorForm({ profile, onSaved }: Props) {
  const router = useRouter();
  const titleId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const lastStep = useRef(0);
  const locked = useRef(false);
  // A new profile starts from UTC on both server and browser so the first render matches; the browser's own time zone
  // and country are filled in after hydration. Reading them during render made the server's zone stick in the form.
  const [prefs] = useState(() => profile?.preferences ?? defaultPreferences('UTC'));
  const [timezone, setTimezone] = useState(prefs.timezone);
  const [step, setStep] = useState(0);
  const [selected, setSelected] = useState<OpportunityType[]>(profile?.opportunities ?? []);
  const [countries, setCountries] = useState<string[]>(profile?.countries ?? []);
  const [skillsText, setSkillsText] = useState(profile?.skills.join('\n') ?? '');
  const [season, setSeason] = useState(profile?.season ? `${profile.season.term}-${profile.season.year}` : '');
  const [currency, setCurrency] = useState(profile?.minimumPay?.currency ?? 'USD');
  const [resumeFile, setResumeFile] = useState<File | null>(null);
  useEffect(() => {
    if (!profile) {
      const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (browserZone) setTimezone(browserZone);
      const guess = timezoneCountry(browserZone);
      if (guess) { setCountries([guess]); setCurrency(countryCurrency(guess)); }
    }
  }, [profile]);
  const [customName, setCustomName] = useState<string | undefined>(profile?.name);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const name = customName ?? (selected.length ? `${selected.map(type => opportunityLabels[type]).join(' + ')} search` : '');

  useEffect(() => {
    if (step !== lastStep.current) heading.current?.focus();
    lastStep.current = step;
  }, [step]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked.current) return;
    const data = new FormData(event.currentTarget);
    setError('');
    if (!selected.length || !name.trim() || name.trim().length > 240) {
      setStep(0);
      setError(!selected.length ? 'Select at least one opportunity type.' : 'Enter a profile name between 1 and 240 characters.');
      return;
    }
    if (step === 0) {
      setStep(1);
      return;
    }

    const lists = Object.fromEntries(listFields.map(([key]) => {
      const raw = String(data.get(key) ?? '');
      const original = profile?.[key];
      const values = original && raw === original.join('\n') ? original : raw.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
      return [key, values];
    }));
    const amount = optionalNumber(text(data, 'amount'));
    const graduationYear = optionalNumber(text(data, 'graduationYear'));
    const degree = text(data, 'degree') || null;
    const start = text(data, 'start');
    const end = text(data, 'end');
    const [term, year] = season.split('-');
    const input = ProfileInput.safeParse({
      ...lists, name, season: term && year ? { term, year: Number(year) } : null, countries, opportunities: selected, experience: data.getAll('experience'),
      skills: String(data.get('skills') ?? '').split(/\r?\n/).map(skill => skill.trim()).filter(Boolean), graduationYear, degree,
      remoteOnly: data.has('remoteOnly'),
      minimumPay: amount === null ? null : { amount, currency: text(data, 'currency').toUpperCase(), period: text(data, 'period') },
      // Starts from the saved preferences so fields edited elsewhere, such as the email filters, are kept.
      preferences: step === 1 ? prefs : { ...(profile?.preferences ?? prefs),
        email: text(data, 'email') || null, frequency: text(data, 'frequency'), timezone: text(data, 'timezone'),
        quietHours: start || end ? { start, end } : null,
        followUpDays: optionalNumber(text(data, 'followUpDays')), ghostAfterDays: optionalNumber(text(data, 'ghostAfterDays')),
        weeklyGoal: optionalNumber(text(data, 'weeklyGoal')), notifyClosed: data.has('notifyClosed'),
        dailyTopMatches: data.has('dailyTopMatches'),
      },
    });
    if (!input.success) {
      const issue = input.error.issues[0];
      const field = String(issue?.path[0] ?? '');
      if (field === 'preferences') {
        setStep(2);
        const messages: Record<string, string> = {
          email: 'Enter a valid email address or leave it blank.', timezone: 'Enter a valid time zone, such as Asia/Kolkata.',
          quietHours: 'Choose different start and end times, or clear both times.',
          followUpDays: 'Enter a follow-up interval from 1 to 365 whole days.',
          ghostAfterDays: 'Enter 1 to 365 whole days for inactivity, or leave it blank.',
          weeklyGoal: 'Enter a weekly goal from 1 to 100 applications, or leave it blank.',
        };
        setError(messages[String(issue?.path[1])] ?? 'Review your notification preferences.');
      } else {
        setStep(1);
        const label = listFields.find(([key]) => key === field)?.[1];
        setError(label ? `${label} can contain up to 100 entries of 240 characters each.` : 'Enter a nonnegative minimum pay amount and a three-letter currency code.');
      }
      return;
    }
    if (step === 1) {
      setStep(2);
      return;
    }

    locked.current = true;
    setBusy(true);
    let saved: ProfileData;
    try {
      const response = await api<unknown>(profile ? `/api/profiles/${encodeURIComponent(profile.id)}` : '/api/profiles', {
        method: profile ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input.data),
      });
      saved = Profile.parse(response);
    } catch (cause) {
      setError(cause instanceof Error ? `Could not confirm the save. ${cause.message}` : 'Could not confirm the save. Check your connection and try again.');
      locked.current = false;
      setBusy(false);
      return;
    }
    if (onSaved) {
      locked.current = false;
      setBusy(false);
      onSaved(saved);
    } else {
      // Enable the no-configuration feeds that fit this profile; Discovery then runs and shows the first sync.
      // If this fails, Discovery still shows the empty state with a link to Job sources.
      try {
        await api<unknown>('/api/sources/defaults', { method: 'POST', body: JSON.stringify({ profileId: saved.id }) });
      } catch { /* Discovery explains how to add sources. */ }
      let resumeProblem = '';
      if (resumeFile) {
        const form = new FormData(); form.append('file', resumeFile);
        try { await api<unknown>(`/api/profiles/${encodeURIComponent(saved.id)}/resume`, { method: 'POST', body: form }); }
        // The profile is saved either way, so Jobs says what went wrong and where to try again.
        catch (cause) { resumeProblem = cause instanceof Error ? cause.message : 'Couldn’t read that file.'; }
      }
      if (resumeProblem) sessionStorage.setItem(RESUME_PROBLEM_KEY, resumeProblem);
      router.replace('/discovery?setup=1');
      router.refresh();
    }
  }

  return (
    <form className={styles.editor} aria-labelledby={titleId} aria-busy={busy} noValidate onSubmit={submit}>
      <header>
        <p className={styles.progress}>{profile ? 'Edit profile' : 'Create profile'} · Step {step + 1} of {titles.length}</p>
        <h2 ref={heading} tabIndex={-1} id={titleId}>{titles[step]}</h2>
      </header>
      <fieldset className={styles.panel} hidden={step !== 0} disabled={busy}>
        <legend>Opportunity types</legend>
        <div className={styles.options}>
          {Opportunity.options.map(type => (
            <label key={type}><input type="checkbox" checked={selected.includes(type)} onChange={event => {
              const include = event.currentTarget.checked;
              setSelected(previous => include ? [...previous, type] : previous.filter(value => value !== type));
            }} />{opportunityLabels[type]}</label>
          ))}
        </div>
        <Field label="Which season?" hint="Optional. Postings for other seasons or years rank lower, such as a Summer 2026 role when you want Summer 2027.">
          <select value={season} onChange={event => setSeason(event.target.value)}>
            <option value="">Any season</option>{seasonOptions(new Date(), season).map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select></Field>
        <Field label="Profile name"><input required maxLength={240} value={name} onChange={event => setCustomName(event.target.value)} /></Field>
      </fieldset>
      <fieldset className={styles.panel} hidden={step !== 1} disabled={busy}>
        <legend>Matching preferences</legend>
        <div className={styles.grid}>
          {listFields.map(([key, label]) => (
            <Field key={key} label={label} hint="Enter one per line."><textarea name={key} rows={3} defaultValue={profile?.[key].join('\n') ?? ''} /></Field>
          ))}
          <Field label="Skills" hint="Enter one per line. Use skill names such as Python, React, or SQL."><textarea name="skills" rows={4} value={skillsText} onChange={event => setSkillsText(event.target.value)} /></Field>
          <Field label="Expected graduation year" hint="Optional. Leave blank if this does not apply."><input name="graduationYear" type="number" min="1900" max="2200" step="1" defaultValue={profile?.graduationYear ?? ''} /></Field>
          <Field label="Degree" hint="The degree you're studying for or have. Jobs that ask for another rank lower."><select name="degree" defaultValue={profile?.degree ?? ''}>
            <option value="">Not set</option><option value="bachelor">Bachelor’s</option><option value="master">Master’s</option><option value="phd">PhD</option>
          </select></Field>
        </div>
        {!profile && <Field label="Resume" hint="Optional. PDF, Word (.docx) or text. Shortlist keeps only the skills it finds and discards the file.">
          <input type="file" accept=".pdf,.docx,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
            onChange={event => setResumeFile(event.currentTarget.files?.[0] ?? null)} /></Field>}
        <CountryPicker values={countries} onChange={setCountries}/>
        <label><input name="remoteOnly" type="checkbox" defaultChecked={profile?.remoteOnly} />Remote opportunities only</label>
        <fieldset><legend>Experience levels</legend><div className={styles.options}>
          {Experience.options.map(level => <label key={level}><input type="checkbox" name="experience" value={level} defaultChecked={profile?.experience.includes(level)} />{level[0]?.toUpperCase()}{level.slice(1)}</label>)}
        </div></fieldset>
        <div className={styles.grid}>
          <Field label="Minimum pay" hint="Leave blank for any amount."><input name="amount" type="number" min="0" step="any" defaultValue={profile?.minimumPay?.amount} /></Field>
          <Field label="Currency"><input name="currency" maxLength={3} value={currency} onChange={event => setCurrency(event.target.value)} /></Field>
          <Field label="Pay period"><select name="period" defaultValue={profile?.minimumPay?.period ?? 'year'}>
            <option value="hour">Hourly</option><option value="month">Monthly</option><option value="year">Yearly</option><option value="total">Total</option>
          </select></Field>
        </div>
      </fieldset>
      <fieldset className={styles.panel} hidden={step !== 2} disabled={busy}>
        <legend>Notification preferences</legend>
        <Field label="Notification email" hint="Leave blank to turn off email notifications."><input name="email" type="email" autoComplete="email" defaultValue={prefs.email ?? ''} /></Field>
        <div className={styles.grid}>
          <Field label="Email frequency"><select name="frequency" defaultValue={prefs.frequency}>
            <option value="instant">Instant</option><option value="daily">Daily</option><option value="weekly">Weekly</option>
          </select></Field>
          <Field label="Time zone"><input name="timezone" value={timezone} onChange={event => setTimezone(event.target.value)} placeholder="Asia/Kolkata" /></Field>
          <Field label="Quiet hours start"><input type="time" name="start" defaultValue={prefs.quietHours?.start} /></Field>
          <Field label="Quiet hours end"><input type="time" name="end" defaultValue={prefs.quietHours?.end} /></Field>
          <Field label="Follow up after (days)"><input name="followUpDays" type="number" min="1" max="365" defaultValue={prefs.followUpDays} /></Field>
          <Field label="Mark ghosted after (days)" hint="Leave blank to disable."><input name="ghostAfterDays" type="number" min="1" max="365" defaultValue={prefs.ghostAfterDays ?? ''} /></Field>
          <Field label="Weekly application goal" hint="Shown on Today and the dashboard. Leave blank for none."><input name="weeklyGoal" type="number" min="1" max="100" defaultValue={prefs.weeklyGoal ?? ''} /></Field>
        </div>
        <label><input type="checkbox" name="notifyClosed" defaultChecked={prefs.notifyClosed} /> Email me when a saved posting closes</label>
        <label><input type="checkbox" name="dailyTopMatches" defaultChecked={prefs.dailyTopMatches} aria-describedby="daily-top-help" /> Email my top matches every day</label>
        <span id="daily-top-help" className="ui-field-hint">Up to ten of this week&apos;s best open matches (50% or more) that you are not tracking yet, sent once a day from 9:00 your time, outside quiet hours. Your email filters apply, and a minimum above 70% replaces the 50% floor. This is separate from the Daily frequency email, which only lists new matches at or above your minimum (70% by default).</span>
      </fieldset>
      {error && <p className={styles.error} role="alert">{error}</p>}
      <footer>
        {step > 0 && <Button disabled={busy} onClick={() => { setError(''); setStep(step - 1); }}>Back</Button>}
        <Button type="submit" variant="primary" disabled={busy}>{step < 2 ? 'Continue' : busy ? 'Saving…' : profile ? 'Save changes' : 'Create profile'}</Button>
      </footer>
    </form>
  );
}
