import { useState } from "react";
import { countryOptions } from "@/shared/countries";
import { Button, Field } from "@/ui/primitives";
import styles from "./editor.module.css";

export function CountryPicker({ values, onChange }: { values: string[]; onChange: (values: string[]) => void }) {
  const [query, setQuery] = useState("");
  const search = query.trim().toLocaleLowerCase();
  const options = countryOptions.filter(({ name, code }) => name.toLocaleLowerCase().includes(search) || code.toLowerCase().includes(search));
  const selected = countryOptions.filter(({ code }) => values.includes(code));
  return <fieldset><legend>Countries</legend>
    <p>{selected.length ? selected.map(({ name }) => name).join(", ") : "Any country"}</p>
    <Field label="Search countries"><input type="search" value={query} onChange={event => setQuery(event.target.value)} /></Field>
    <div className={styles.countryList}>
      {options.map(({ code, name }) => <label key={code}><input type="checkbox" checked={values.includes(code)}
        onChange={event => onChange(event.target.checked ? [...values, code] : values.filter(value => value !== code))}/>{name}</label>)}
      {!options.length && <p>No matching countries.</p>}
    </div>
    {values.length > 0 && <Button size="sm" variant="quiet" onClick={() => onChange([])}>Clear countries</Button>}
  </fieldset>;
}
