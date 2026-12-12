"use client";
import { useState } from "react";
import { Check, Filter, ListFilter, Save, Trash2 } from "lucide-react";
import { Button, Field, LabeledSelect, Popover } from "../../ui/primitives";
import { emptyFilters, stageOptions, type Filters, type Saved } from "./model";

export function FilterControls({ filters, setFilters, saved, store }: {
  filters: Filters; setFilters: (next: Filters) => void; saved: Saved; store: (next: Saved) => void;
}) {
  const [name, setName] = useState("");
  const count = Number(filters.stage !== "all") + Number(!!filters.company) + Number(filters.deadline !== "all");
  return <>
    <Popover.Root><Popover.Trigger asChild><Button size="sm"><Filter/>Filters{count > 0 && <span>{count}</span>}</Button></Popover.Trigger>
      <Popover.Portal><Popover.Content className="pl-pop" align="start" sideOffset={6}>
        <LabeledSelect label="Stage" value={filters.stage} options={[{ value: "all", label: "All stages" }, ...stageOptions]}
          onValueChange={v => setFilters({ ...filters, stage: v as Filters["stage"] })}/>
        <Field label="Company"><input value={filters.company} onChange={e => setFilters({ ...filters, company: e.target.value })}/></Field>
        <LabeledSelect label="Upcoming deadline" value={filters.deadline} options={[{ value: "all", label: "Any time" },
          { value: "7", label: "Next 7 days" }, { value: "30", label: "Next 30 days" }]}
          onValueChange={v => setFilters({ ...filters, deadline: v as Filters["deadline"] })}/>
        <div className="pl-filter-actions"><Button size="sm" variant="quiet" onClick={() => setFilters(emptyFilters)}>Reset</Button>
          <Popover.Close asChild><Button size="sm">Done</Button></Popover.Close></div>
      </Popover.Content></Popover.Portal>
    </Popover.Root>
    <Popover.Root><Popover.Trigger asChild><Button size="sm" variant="quiet"><ListFilter/>Saved filters</Button></Popover.Trigger>
      <Popover.Portal><Popover.Content className="pl-pop" align="start" sideOffset={6}>
        {saved.map(item => <div className="pl-saved" key={item.name}><Popover.Close asChild><Button size="sm" variant="quiet"
          onClick={() => setFilters(item.filters)}>{JSON.stringify(item.filters) === JSON.stringify(filters) && <Check/>}{item.name}</Button></Popover.Close>
          <Button size="sm" variant="quiet" aria-label={`Delete filter ${item.name}`} onClick={() => store(saved.filter(s => s.name !== item.name))}><Trash2/></Button></div>)}
        <form onSubmit={e => {
          e.preventDefault(); const value = name.trim(); if (!value) return;
          store([...saved.filter(s => s.name !== value), { name: value, filters }]); setName("");
        }}>
          <Field label="Filter name"><input value={name} maxLength={80} required onChange={e => setName(e.target.value)}/></Field>
          <Button size="sm" type="submit" disabled={!name.trim()}><Save/>Save current filters</Button>
        </form>
      </Popover.Content></Popover.Portal>
    </Popover.Root>
  </>;
}
