import { PaneFrame } from "@samebase/sidebars/PaneFrame";
import { useSidebarActions, useSidebarLayoutPresentation } from "@samebase/sidebars/SidebarRuntime";
import { ChevronDown, ChevronRight, PanelLeftClose, Search } from "lucide-react";
import { useState } from "react";
import type { Selection } from "./App.tsx";
import { useFoldedGroups } from "./paneState.ts";
import { groupStacks } from "./stackGroups.ts";

export type StagesOf =
  | { state: "loading" }
  | { state: "ready"; stages: readonly string[] }
  | { state: "failed"; error: string };

/** The stacks of the store, filtered by name, each with its stages under it when it is open. */
export function Sidebar({
  stacks,
  error,
  stages,
  expanded,
  selection,
  onToggle,
  onSelect,
}: {
  stacks: readonly string[] | null;
  error: string | null;
  stages: ReadonlyMap<string, StagesOf>;
  expanded: ReadonlySet<string>;
  selection: Selection | null;
  onToggle: (stack: string) => void;
  onSelect: (selection: Selection) => void;
}) {
  const [filter, setFilter] = useState("");
  const { folded, toggle: toggleGroup } = useFoldedGroups();
  const needle = filter.trim().toLowerCase();
  const matches = (stack: string) => stack.toLowerCase().includes(needle);
  const shown = (stacks ?? []).filter(matches);
  const item = { stages, expanded, selection, onToggle, onSelect };
  return (
    <PaneFrame
      content={
        <nav aria-label="Stacks" className="pb-1">
          {/* The filter stays at the top while the list scrolls. */}
          <div className="sticky top-0 z-10 mb-1 flex items-center border-b bg-background">
            <label className="flex min-w-0 flex-1 items-center gap-2 px-3">
              <Search aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
              <span className="sr-only">Filter stacks</span>
              <input
                type="search"
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
                placeholder="Filter stacks"
                className="min-w-0 flex-1 bg-transparent py-2 text-base outline-none placeholder:text-muted-foreground"
              />
            </label>
            <ShowDiagram />
          </div>
          {error ? (
            <p role="alert" className="px-3 py-2 text-sm text-destructive">
              {error}
            </p>
          ) : null}
          {stacks !== null && shown.length === 0 ? (
            <p className="px-3 py-2 text-sm text-muted-foreground">
              {stacks.length === 0 ? "No stacks" : "No stack matches"}
            </p>
          ) : null}
          <ul>
            {groupStacks(stacks ?? []).map((entry) => {
              if (entry.kind === "stack") {
                return matches(entry.stack) ? (
                  <StackItem
                    key={`stack:${entry.stack}`}
                    stack={entry.stack}
                    name={entry.stack}
                    nested={false}
                    {...item}
                  />
                ) : null;
              }
              const members = entry.stacks.filter(matches);
              if (members.length === 0) {
                return null;
              }
              const open = needle !== "" || !folded.has(entry.group);
              return (
                <li key={`group:${entry.group}`}>
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => toggleGroup(entry.group)}
                    className="flex w-full items-start gap-1 px-2 py-1.5 text-left text-sm text-muted-foreground hover:bg-muted"
                  >
                    <Chevron open={open} />
                    <span className="max-lines-2">{entry.group}</span>
                  </button>
                  {open ? (
                    <ul>
                      {members.map((stack) => (
                        <StackItem
                          key={stack}
                          stack={stack}
                          name={stack.slice(entry.group.length + 1)}
                          nested
                          {...item}
                        />
                      ))}
                    </ul>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </nav>
      }
    />
  );
}

function Chevron({ open }: { open: boolean }) {
  return open ? (
    <ChevronDown aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
  ) : (
    <ChevronRight aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
  );
}

/** A stack with its stages under it when it is open. In a group, `name` is the name without the group. */
function StackItem({
  stack,
  name,
  nested,
  stages,
  expanded,
  selection,
  onToggle,
  onSelect,
}: {
  stack: string;
  name: string;
  nested: boolean;
  stages: ReadonlyMap<string, StagesOf>;
  expanded: ReadonlySet<string>;
  selection: Selection | null;
  onToggle: (stack: string) => void;
  onSelect: (selection: Selection) => void;
}) {
  const open = expanded.has(stack);
  const of = stages.get(stack);
  const inset = nested ? "pl-13" : "pl-8";
  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => onToggle(stack)}
        className={`flex w-full items-start gap-1 py-1.5 pr-2 text-left font-mono text-sm hover:bg-muted ${nested ? "pl-7" : "pl-2"}`}
      >
        <Chevron open={open} />
        <span className="max-lines-2">{name}</span>
      </button>
      {open && of?.state === "failed" ? (
        <p className={`py-1 pr-8 text-xs text-destructive ${inset}`}>{of.error}</p>
      ) : null}
      {open && of?.state === "ready" ? (
        <ul className="pb-1">
          {of.stages.length === 0 ? (
            <li className={`py-1 pr-8 text-xs text-muted-foreground ${inset}`}>No stages</li>
          ) : null}
          {of.stages.map((stage) => {
            const current = selection?.stack === stack && selection.stage === stage;
            return (
              <li key={stage}>
                <button
                  type="button"
                  aria-current={current ? "page" : undefined}
                  onClick={() => onSelect({ stack, stage })}
                  className={`w-full py-1 pr-2 text-left font-mono text-sm hover:bg-muted ${inset} ${current ? "bg-muted font-medium" : "text-muted-foreground"}`}
                >
                  <span className="max-lines-2">{stage}</span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </li>
  );
}

/** On a phone, the way from the stack list back to the diagram. */
function ShowDiagram() {
  const { isMobile, mobilePane } = useSidebarLayoutPresentation();
  const { setMobilePane } = useSidebarActions();
  if (!isMobile || mobilePane === "main") {
    return null;
  }
  return (
    <button
      type="button"
      onClick={() => setMobilePane("main")}
      aria-label="Diagram"
      title="Diagram"
      className="p-1.5 hover:bg-muted"
    >
      <PanelLeftClose className="size-4" />
    </button>
  );
}
