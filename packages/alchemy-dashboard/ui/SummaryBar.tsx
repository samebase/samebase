import { useSidebarActions, useSidebarLayoutPresentation } from "@samebase/sidebars/SidebarRuntime";
import { ExternalLink, LogOut, Moon, PanelLeftOpen, RefreshCw, Sun } from "lucide-react";
import { useState } from "react";
import type { StagePayload } from "../src/schema.ts";
import type { Selection } from "./App.tsx";

const THEME_KEY = "alchemy-dashboard-theme";

/** The theme on this device: the class `dark` on the root element, kept in local storage. */
function ThemeToggle() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains("dark"));
  const toggle = () => {
    const next = !dark;
    document.documentElement.classList.toggle("dark", next);
    try {
      localStorage.setItem(THEME_KEY, next ? "dark" : "light");
    } catch {
      // Storage can be off, as in a private window: the theme then lasts for this page only.
    }
    setDark(next);
  };
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={dark ? "Light theme" : "Dark theme"}
      title={dark ? "Light theme" : "Dark theme"}
      className="p-1.5 hover:bg-muted"
    >
      {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
    </button>
  );
}

/** On a phone, the way from the diagram to the stack list. */
function ShowStacks() {
  const { isMobile } = useSidebarLayoutPresentation();
  const { setMobilePane } = useSidebarActions();
  if (!isMobile) {
    return null;
  }
  return (
    <button
      type="button"
      onClick={() => setMobilePane("left")}
      aria-label="Stacks"
      title="Stacks"
      className="p-1.5 hover:bg-muted"
    >
      <PanelLeftOpen className="size-4" />
    </button>
  );
}

/** Each resource type of the stage with its number of resources, most first. */
const typeCounts = (payload: StagePayload) => {
  const counts = new Map<string, number>();
  for (const resource of payload.resources) {
    counts.set(resource.typeName, (counts.get(resource.typeName) ?? 0) + 1);
  }
  return [...counts].sort(([a, m], [b, n]) => n - m || a.localeCompare(b));
};

const host = (url: string) => new URL(url).host;

/** The stage: its name, resources by type, output URLs, the last run, and the page controls. */
export function SummaryBar({
  selection,
  payload,
  loading,
  signOut,
  onRefresh,
}: {
  selection: Selection;
  payload: StagePayload | null;
  loading: boolean;
  signOut: string | null;
  onRefresh: () => void;
}) {
  const run = payload?.samebaseMeta ?? null;
  return (
    <header className="flex flex-wrap items-start gap-x-6 gap-y-2 border-b px-4 py-3 text-sm">
      {/* At least 16rem wide, so on a phone the output URLs and controls wrap below it. */}
      <div className="min-w-[min(100%,16rem)] flex-1">
        <h1 className="font-mono font-medium">
          <span className="max-lines-3">
            {selection.stack} <span className="text-muted-foreground">/</span> {selection.stage}
          </span>
        </h1>
        {payload ? (
          <p className="mt-1 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
            <span>
              {payload.resourceCount} {payload.resourceCount === 1 ? "resource" : "resources"}
            </span>
            {typeCounts(payload).map(([name, count]) => (
              <span key={name} className="whitespace-nowrap">
                {count} {name}
              </span>
            ))}
          </p>
        ) : null}
        {run ? (
          <p className="mt-1 text-xs text-muted-foreground">
            {run.branch}
            {run.pullRequest === null ? null : <> (#{run.pullRequest})</>}{" "}
            <span className="font-mono">{run.headCommit.slice(0, 7)}</span>,{" "}
            <time dateTime={run.recordedAt}>{new Date(run.recordedAt).toLocaleString()}</time>
            {run.runUrl ? (
              <>
                {" "}
                <a href={run.runUrl} target="_blank" rel="noreferrer" className="underline">
                  run
                </a>
              </>
            ) : null}
          </p>
        ) : null}
      </div>
      {payload && payload.outputUrls.length > 0 ? (
        <ul className="grid gap-0.5 text-xs" aria-label="Output URLs">
          {payload.outputUrls.map((url) => (
            <li key={url} className="flex min-w-0 items-center">
              <a
                href={url}
                target="_blank"
                rel="noreferrer"
                title={url}
                className="inline-flex min-w-0 items-center gap-1 font-mono underline"
              >
                <span className="truncate">{host(url)}</span>
                <ExternalLink aria-hidden="true" className="size-3 shrink-0" />
              </a>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          aria-label="Refresh"
          title="Refresh"
          className="p-1.5 hover:bg-muted disabled:opacity-50"
        >
          <RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} />
        </button>
        <ThemeToggle />
        {signOut === null ? null : (
          <a href={signOut} aria-label="Sign out" title="Sign out" className="p-1.5 hover:bg-muted">
            <LogOut className="size-4" />
          </a>
        )}
        <ShowStacks />
      </div>
    </header>
  );
}
