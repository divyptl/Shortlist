"use client";
import { useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowDownUp, ArrowUp, CalendarDays, CircleSlash, Clock3, MapPin, MoreHorizontal, Plus, Trash2 } from "lucide-react";
import { Stage } from "../../contracts/types";
import { Button, Menu } from "../../ui/primitives";
import { nextEvent, shortDate, sortedRows, stageIcons, type Row, type SortKey, type StageName } from "./model";

const OPEN_STAGES = new Set(["Saved", "Applied", "Online Assessment", "Interviewing", "Offer"]);
/** Shown while you still care about the posting: before a final outcome. */
export function ClosedBadge({ row }: { row: Row }) {
  if (!row.listing.closedAt || !OPEN_STAGES.has(row.application.stage)) return null;
  return <span className="pl-closed" title={"No longer listed since " + shortDate(row.listing.closedAt)}><CircleSlash/>Posting closed</span>;
}

type Props = { rows: Row[]; now: number; move: (row: Row, stage: StageName) => void; remove: (row: Row) => void; busy: Set<string> };
function MoveMenu({ row, move, remove, busy }: Pick<Props, "move" | "remove" | "busy"> & { row: Row }) {
  return <Menu.Root><Menu.Trigger asChild><Button variant="quiet" size="sm" className="pl-icon"
    disabled={busy.has(row.application.id)} aria-label={`Move or remove ${row.listing.title}`}><MoreHorizontal/></Button></Menu.Trigger>
    <Menu.Portal><Menu.Content className="pl-menu" align="end" sideOffset={4}><Menu.Label>Move to stage</Menu.Label>
      {Stage.options.map(stage => { const Icon = stageIcons[stage]; return <Menu.Item key={stage}
        disabled={stage === row.application.stage} onSelect={() => move(row, stage)}><Icon/>{stage}</Menu.Item>; })}
      <Menu.Separator className="pl-menu-separator"/>
      <Menu.Item className="pl-menu-danger" onSelect={() => remove(row)}><Trash2/>Remove</Menu.Item>
    </Menu.Content></Menu.Portal></Menu.Root>;
}

export function Board({ rows, now, move, remove, busy, shown, add }: Props & { shown: StageName[]; add: (stage: StageName) => void }) {
  const [hover, setHover] = useState<StageName | null>(null);
  return <div className="pl-board" role="region" aria-label="Application board" tabIndex={0}>
    {shown.map(stage => {
      const Icon = stageIcons[stage];
      const cards = rows.filter(row => row.application.stage === stage);
      return <section key={stage} className="pl-lane" data-active={hover === stage || undefined}
        onDragOver={event => { if (event.dataTransfer.types.includes("application/x-shortlist")) { event.preventDefault(); setHover(stage); } }}
        onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setHover(null); }}
        onDrop={event => {
          event.preventDefault(); setHover(null);
          const row = rows.find(r => r.application.id === event.dataTransfer.getData("application/x-shortlist"));
          if (row) move(row, stage);
        }}>
        <header className="pl-lane-head"><Icon/><h2>{stage}</h2><span>{cards.length}</span><Button variant="quiet" size="sm" className="pl-icon"
          aria-label={`Add application in ${stage}`} onClick={() => add(stage)}><Plus/></Button></header>
        {cards.map(row => { const event = nextEvent(row, now);
          return <article key={row.application.id} className="pl-card" draggable={!busy.has(row.application.id)}
            onDragStart={e => { e.dataTransfer.setData("application/x-shortlist", row.application.id); e.dataTransfer.effectAllowed = "move"; }}
            onDragEnd={() => setHover(null)}>
            <div className="pl-card-line"><span className="pl-initial" aria-hidden="true">{row.listing.company.trim()[0]}</span>
              <span className="pl-company">{row.listing.company}</span><MoveMenu row={row} move={move} remove={remove} busy={busy}/></div>
            <Link className="pl-title" href={`/applications/${row.application.id}`}>{row.listing.title}</Link>
            {row.listing.location && <span className="pl-meta"><MapPin/>{row.listing.location}</span>}
            <ClosedBadge row={row}/>
            <div className="pl-card-foot">{event ? <span title={event.title}><CalendarDays/>{shortDate(event.startsAt)}</span>
              : <span title="Last stage movement"><Clock3/>{shortDate(row.application.movedAt)}</span>}</div>
          </article>;
        })}
      </section>;
    })}
  </div>;
}

const columns: Array<{ key: SortKey; label: string }> = [{ key: "company", label: "Company" }, { key: "role", label: "Role" },
  { key: "stage", label: "Stage" }, { key: "movement", label: "Last movement" }, { key: "event", label: "Next event" }];

export function PipelineTable({ rows, now, move, remove, busy }: Props) {
  const [sort, setSort] = useState<{ key: SortKey; asc: boolean }>({ key: "movement", asc: false });
  return <div className="pl-table-wrap" role="region" aria-label="Application table" tabIndex={0}><table className="pl-table">
    <thead><tr>{columns.map(({ key, label }) => {
      const Icon = sort.key !== key ? ArrowDownUp : sort.asc ? ArrowUp : ArrowDown;
      return <th key={key} aria-sort={sort.key === key ? sort.asc ? "ascending" : "descending" : undefined}>
        <Button size="sm" variant="quiet" onClick={() => setSort({ key, asc: key === sort.key ? !sort.asc : true })}>{label}<Icon/></Button>
      </th>;
    })}<th><span className="ui-sr-only">Move stage</span></th></tr></thead>
    <tbody>{sortedRows(rows, sort.key, sort.asc, now).map(row => {
      const Icon = stageIcons[row.application.stage], event = nextEvent(row, now);
      return <tr key={row.application.id}><td>{row.listing.company}</td><td><Link href={`/applications/${row.application.id}`}>{row.listing.title}</Link></td>
        <td><span className="pl-meta"><Icon/>{row.application.stage}</span> <ClosedBadge row={row}/></td><td>{shortDate(row.application.movedAt)}</td>
        <td>{event ? `${shortDate(event.startsAt)} · ${event.title}` : "—"}</td><td><MoveMenu row={row} move={move} remove={remove} busy={busy}/></td></tr>;
    })}</tbody></table></div>;
}
