"use client";

import * as React from "react";
import {
  ArrowDown,
  ArrowUp,
  BriefcaseBusiness,
  Check,
  Command,
  Menu as MenuIcon,
  Plus,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { Dialog as RadixDialog, DropdownMenu } from "radix-ui";
import { Button } from "./primitives";

type NavItem = { id: string; label: string; icon: React.ReactNode };
type Profile = { id: string; name: string; detail?: string; initials?: string };
type CommandAction = {
  id: string;
  label: string;
  hint?: string;
  icon?: React.ReactNode;
  run: () => void;
};

export type AppShellProps = {
  children: React.ReactNode;
  navItems: NavItem[];
  activeNavId: string;
  onNavigate: (id: string) => void;
  profiles: Profile[];
  selectedProfileId: string;
  onProfileChange: (id: string) => void;
  onAddApplication: () => void;
  onFocusFilters: () => void;
  commandActions?: CommandAction[];
  title?: string;
  /** Shows the Add application button in the top bar. */
  showAdd?: boolean;
};

function ProfilePicker({
  profiles,
  selectedId,
  onChange,
}: {
  profiles: Profile[];
  selectedId: string;
  onChange: (id: string) => void;
}) {
  const selected = profiles.find((profile) => profile.id === selectedId) ?? profiles[0];
  if (!selected) return null;

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          className="ui-profile-trigger"
          aria-label={`Switch profile, current profile ${selected.name}`}
        >
          <span className="ui-avatar" aria-hidden="true">
            {selected.initials ?? selected.name.slice(0, 2).toUpperCase()}
          </span>
          <span className="ui-profile-copy">
            <strong>{selected.name}</strong>
            <small>{selected.detail ?? "Profile"}</small>
          </span>
          <span className="ui-chevron" aria-hidden="true">⌄</span>
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className="ui-menu-content" align="start" sideOffset={8}>
          <DropdownMenu.Label className="ui-menu-label">Profiles</DropdownMenu.Label>
          {profiles.map((profile) => (
            <DropdownMenu.Item
              key={profile.id}
              className="ui-menu-item"
              onSelect={() => onChange(profile.id)}
            >
              <span className="ui-avatar ui-avatar-small" aria-hidden="true">
                {profile.initials ?? profile.name.slice(0, 2).toUpperCase()}
              </span>
              <span>{profile.name}</span>
              {profile.id === selectedId && <Check className="ui-check" aria-label="Selected" />}
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

function NavLinks({
  items,
  activeId,
  onNavigate,
  close,
}: {
  items: NavItem[];
  activeId: string;
  onNavigate: (id: string) => void;
  close?: () => void;
}) {
  return (
    <nav className="ui-nav" aria-label="Primary navigation">
      {items.map((item) => (
        <button
          type="button"
          key={item.id}
          className={`ui-nav-link${item.id === activeId ? " is-active" : ""}`}
          aria-current={item.id === activeId ? "page" : undefined}
          onClick={() => {
            onNavigate(item.id);
            close?.();
          }}
        >
          <span className="ui-nav-icon" aria-hidden="true">{item.icon}</span>
          <span>{item.label}</span>
        </button>
      ))}
    </nav>
  );
}

function isEditableTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable
    || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)
    || target.closest("[role='textbox']") !== null;
}

export function AppShell({
  children,
  navItems,
  activeNavId,
  onNavigate,
  profiles,
  selectedProfileId,
  onProfileChange,
  onAddApplication,
  onFocusFilters,
  commandActions = [],
  title = "Applications",
  showAdd = true,
}: AppShellProps) {
  const [paletteOpen, setPaletteOpen] = React.useState(false);
  const [drawerOpen, setDrawerOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [activeIndex, setActiveIndex] = React.useState(0);
  const paletteInput = React.useRef<HTMLInputElement>(null);
  const paletteTrigger = React.useRef<HTMLButtonElement>(null);
  const drawerTrigger = React.useRef<HTMLButtonElement>(null);
  const itemRefs = React.useRef<Array<HTMLButtonElement | null>>([]);
  const drawerTitleId = React.useId();
  const drawerDescriptionId = React.useId();

  const actions = React.useMemo<CommandAction[]>(() => [
    { id: "add", label: "Add application", hint: "N", icon: <Plus />, run: onAddApplication },
    { id: "filters", label: "Focus filters", hint: "/", icon: <SlidersHorizontal />, run: onFocusFilters },
    ...commandActions,
  ], [onAddApplication, onFocusFilters, commandActions]);
  const filtered = React.useMemo(
    () => actions.filter((action) => action.label.toLowerCase().includes(query.toLowerCase())),
    [actions, query],
  );

  const openPalette = React.useCallback((trigger?: HTMLElement | null) => {
    if (trigger) paletteTrigger.current = trigger as HTMLButtonElement;
    setQuery("");
    setActiveIndex(0);
    setPaletteOpen(true);
  }, []);

  const runAction = React.useCallback((action: CommandAction) => {
    setPaletteOpen(false);
    action.run();
  }, []);

  React.useEffect(() => {
    setActiveIndex((current) => Math.min(current, Math.max(filtered.length - 1, 0)));
  }, [filtered.length]);

  React.useEffect(() => {
    if (!paletteOpen) return;
    itemRefs.current[activeIndex]?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, paletteOpen]);

  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      const editable = isEditableTarget(target);
      const hasDialog = document.querySelector("[data-radix-dialog-content]") !== null;

      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (!hasDialog || paletteOpen) openPalette(target instanceof HTMLElement ? target : null);
        return;
      }
      if (paletteOpen) {
        if (event.key === "ArrowDown" && filtered.length) {
          event.preventDefault();
          setActiveIndex((index) => (index + 1) % filtered.length);
        } else if (event.key === "ArrowUp" && filtered.length) {
          event.preventDefault();
          setActiveIndex((index) => (index - 1 + filtered.length) % filtered.length);
        } else if (event.key === "Enter" && filtered[activeIndex]) {
          event.preventDefault();
          runAction(filtered[activeIndex]);
        } else if (event.key === "Tab" && filtered.length) {
          event.preventDefault();
          setActiveIndex((index) => (index + 1) % filtered.length);
        }
        return;
      }
      if (editable || hasDialog || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      if (event.key.toLowerCase() === "n") {
        event.preventDefault();
        onAddApplication();
      } else if (event.key === "/") {
        event.preventDefault();
        onFocusFilters();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeIndex, filtered, onAddApplication, onFocusFilters, openPalette, paletteOpen, runAction]);

  return (
    <div className="ui-shell">
      <aside className="ui-rail" aria-label="Application sidebar">
        <div className="ui-brand">
          <BriefcaseBusiness className="ui-brand-mark" aria-hidden="true" />
          <span>Shortlist</span>
        </div>
        <ProfilePicker profiles={profiles} selectedId={selectedProfileId} onChange={onProfileChange} />
        <NavLinks items={navItems} activeId={activeNavId} onNavigate={onNavigate} />
      </aside>

      <div className="ui-main-column">
        <header className="ui-topbar">
          <Button
            ref={drawerTrigger}
            className="ui-mobile-menu"
            variant="quiet"
            aria-label="Open navigation"
            onClick={() => setDrawerOpen(true)}
          >
            <MenuIcon aria-hidden="true" />
          </Button>
          <div className="ui-page-heading">
            <BriefcaseBusiness className="ui-mobile-brand" aria-hidden="true" />
            <h1>{title}</h1>
          </div>
          <div className="ui-toolbar">
            <Button
              ref={paletteTrigger}
              variant="quiet"
              className="ui-command-trigger"
              onClick={(event) => openPalette(event.currentTarget)}
              aria-label="Open command palette"
              aria-haspopup="dialog"
              aria-expanded={paletteOpen}
            >
              <Search aria-hidden="true" /><span>Search</span><kbd>Ctrl K</kbd>
            </Button>
            {showAdd && <Button onClick={onAddApplication}><Plus aria-hidden="true" /><span>Add application</span></Button>}
          </div>
        </header>
        <main className="ui-main">{children}</main>
      </div>

      <RadixDialog.Root open={drawerOpen} onOpenChange={setDrawerOpen}>
        <RadixDialog.Portal>
          <RadixDialog.Overlay className="ui-overlay ui-drawer-overlay" />
          <RadixDialog.Content
            className="ui-mobile-drawer"
            aria-describedby={drawerDescriptionId}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              drawerTrigger.current?.focus();
            }}
          >
            <div className="ui-drawer-head">
              <RadixDialog.Title id={drawerTitleId} className="ui-brand">
                <BriefcaseBusiness className="ui-brand-mark" aria-hidden="true" />
                <span>Shortlist navigation</span>
              </RadixDialog.Title>
              <RadixDialog.Close asChild>
                <button type="button" className="ui-icon-button" aria-label="Close navigation">
                  <X aria-hidden="true" />
                </button>
              </RadixDialog.Close>
            </div>
            <RadixDialog.Description id={drawerDescriptionId} className="ui-sr-only">
              Choose a workspace profile or navigate to a section.
            </RadixDialog.Description>
            <ProfilePicker profiles={profiles} selectedId={selectedProfileId} onChange={onProfileChange} />
            <NavLinks items={navItems} activeId={activeNavId} onNavigate={onNavigate} close={() => setDrawerOpen(false)} />
          </RadixDialog.Content>
        </RadixDialog.Portal>
      </RadixDialog.Root>

      <RadixDialog.Root open={paletteOpen} onOpenChange={setPaletteOpen}>
        <RadixDialog.Portal>
          <RadixDialog.Overlay className="ui-overlay" />
          <RadixDialog.Content
            className="ui-palette"
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              requestAnimationFrame(() => paletteInput.current?.focus());
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              paletteTrigger.current?.focus();
            }}
          >
            <RadixDialog.Title className="ui-sr-only">Command palette</RadixDialog.Title>
            <RadixDialog.Description className="ui-sr-only">
              Search actions, then use the arrow keys, Tab, or Enter to choose one.
            </RadixDialog.Description>
            <div className="ui-palette-search">
              <Search aria-hidden="true" />
              <input
                ref={paletteInput}
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setActiveIndex(0);
                }}
                placeholder="Search actions"
                aria-label="Search actions"
                aria-controls="ui-palette-list"
              />
              <kbd>Esc</kbd>
            </div>
            <div className="ui-palette-list" id="ui-palette-list" role="listbox" aria-label="Actions">
              {filtered.length ? filtered.map((action, index) => (
                <button
                  ref={(node) => { itemRefs.current[index] = node; }}
                  key={action.id}
                  type="button"
                  className="ui-palette-item"
                  role="option"
                  aria-selected={index === activeIndex}
                  onMouseMove={() => setActiveIndex(index)}
                  onClick={() => runAction(action)}
                >
                  <span className="ui-palette-icon" aria-hidden="true">
                    {action.icon ?? <Command />}
                  </span>
                  <span>{action.label}</span>
                  {action.hint && <kbd>{action.hint}</kbd>}
                </button>
              )) : <p className="ui-palette-empty">No matching actions</p>}
            </div>
            <div className="ui-palette-foot" aria-hidden="true">
              <span><ArrowUp /><ArrowDown /> Navigate</span>
              <span><kbd>Tab</kbd> Navigate</span>
              <span><kbd>Enter</kbd> Select</span>
            </div>
          </RadixDialog.Content>
        </RadixDialog.Portal>
      </RadixDialog.Root>
    </div>
  );
}
