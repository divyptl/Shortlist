import { useState } from "react";
import { Button, Field } from "@/ui/primitives";
import { mergeResumeSkills } from "./resume-extract";
import styles from "./editor.module.css";

export function ResumeSkills({ skills, onChange }: { skills: string[]; onChange: (skills: string[]) => void }) {
  const [text, setText] = useState("");
  const [notice, setNotice] = useState("");
  const extract = () => {
    const { skills: next, added } = mergeResumeSkills(skills, text);
    onChange(next);
    setText("");
    setNotice(added.length ? `Added ${added.length} skill${added.length === 1 ? "" : "s"}: ${added.join(", ")}. The pasted text was discarded.`
      : "No new recognized skills found. Add skills by hand in the list above.");
  };
  return <div className={styles.resume}>
    <Field label="Paste resume text" hint="Optional. Skills are found on this device and only the skill list is kept; the text is cleared and never saved.">
      <textarea rows={4} value={text} onChange={event => setText(event.target.value)} autoComplete="off" />
    </Field>
    <div><Button size="sm" variant="quiet" disabled={!text.trim()} onClick={extract}>Extract skills from text</Button></div>
    <p role="status">{notice}</p>
  </div>;
}
