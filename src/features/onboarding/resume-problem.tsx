"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/ui/primitives";

/** Session storage key carrying why a resume chosen while creating a profile wasn't read, from onboarding to Jobs. */
export const RESUME_PROBLEM_KEY = "shortlist.v1.resumeProblem";

/** Shown on Jobs until dismissed or the tab closes, so a resume that failed to upload is never mistaken for a saved one. */
export function ResumeProblem() {
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => { try { setProblem(sessionStorage.getItem(RESUME_PROBLEM_KEY)); } catch { /* Storage is blocked; nothing to show. */ } }, []);
  if (!problem) return null;
  const dismiss = () => { try { sessionStorage.removeItem(RESUME_PROBLEM_KEY); } catch { /* Nothing stored. */ } setProblem(null); };
  return <div className="pl-notice jb-notice" role="alert"><span>Your profile was saved, but your resume wasn’t. {problem} <Link href="/profile" onClick={dismiss}>Upload it again</Link></span>
    <Button size="sm" variant="quiet" onClick={dismiss}>Dismiss</Button></div>;
}
