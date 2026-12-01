import { PaneFrame } from "@samebase/sidebars/PaneFrame";
import { SidebarLayout } from "@samebase/sidebars/SidebarLayout";
import { SidebarRuntimeProvider, useSidebarActions } from "@samebase/sidebars/SidebarRuntime";
import { useCallback, useEffect, useState } from "react";
import type { StagePayload } from "../src/schema.ts";
import { getSession, getStacks, getStage, getStages } from "./api.ts";
import { DiagramCanvas } from "./DiagramCanvas.tsx";
import { Inspector } from "./Inspector.tsx";
import { usePaneState } from "./paneState.ts";
import { Sidebar, type StagesOf } from "./Sidebar.tsx";
import { SummaryBar } from "./SummaryBar.tsx";

export type Selection = { stack: string; stage: string };

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** The stage in the address, `?stack=...&stage=...`, so a reload or a shared link opens it. */
function readSelection(): Selection | null {
  const params = new URL(window.location.href).searchParams;
  const stack = params.get("stack");
  const stage = params.get("stage");
  return stack && stage ? { stack, stage } : null;
}

/** Writes the stage into the address and keeps every other query parameter. */
function writeSelection({ stack, stage }: Selection) {
  const url = new URL(window.location.href);
  url.searchParams.set("stack", stack);
  url.searchParams.set("stage", stage);
  window.history.replaceState(window.history.state, "", url);
}

/** The answer for one fetch of a stage: `key` names the stage, `request` the stage and refresh. */
type StageResult = {
  key: string;
  request: string;
  payload: StagePayload | null;
  error: string | null;
};

/** The stack list on the left, the stage in the middle, and the selected box's details on the right. */
export function App() {
  return (
    <SidebarRuntimeProvider controller={usePaneState()}>
      <Dashboard />
    </SidebarRuntimeProvider>
  );
}

function Dashboard() {
  const { setMobilePane } = useSidebarActions();
  const [stacks, setStacks] = useState<readonly string[] | null>(null);
  const [stacksError, setStacksError] = useState<string | null>(null);
  const [stages, setStages] = useState<ReadonlyMap<string, StagesOf>>(new Map());
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [selection, setSelection] = useState<Selection | null>(readSelection);
  const [result, setResult] = useState<StageResult | null>(null);
  const [refreshes, setRefreshes] = useState(0);
  const [selectedBox, setSelectedBox] = useState<string | null>(null);
  const [signOut, setSignOut] = useState<string | null>(null);

  const select = useCallback(
    (next: Selection) => {
      writeSelection(next);
      setSelection(next);
      setSelectedBox(null);
      setMobilePane("main");
    },
    [setMobilePane],
  );

  /** On a phone the selected box's details take the screen, and closing them shows the diagram. */
  const selectBox = (box: string | null) => {
    setSelectedBox(box);
    setMobilePane(box === null ? "main" : "right");
  };

  /** The stages of `stack`, fetched once; a failed fetch is tried again on the next call. */
  const loadStages = useCallback(async (stack: string) => {
    setStages((current) => new Map(current).set(stack, { state: "loading" }));
    try {
      const { stages: names } = await getStages(stack);
      setStages((current) => new Map(current).set(stack, { state: "ready", stages: names }));
      return names;
    } catch (error) {
      setStages((current) =>
        new Map(current).set(stack, { state: "failed", error: message(error) }),
      );
      return null;
    }
  }, []);

  // The stacks once, on start. Without a stage in the address, the first stage of the first stack
  // opens.
  useEffect(() => {
    const abort = new AbortController();
    void (async () => {
      try {
        const { stacks: names } = await getStacks(abort.signal);
        setStacks(names);
        const initial = readSelection();
        const stack = initial && names.includes(initial.stack) ? initial.stack : names[0];
        if (stack === undefined) {
          return;
        }
        setExpanded(new Set([stack]));
        const stackStages = await loadStages(stack);
        const first = stackStages?.[0];
        if (!abort.signal.aborted && initial?.stack !== stack && first !== undefined) {
          select({ stack, stage: first });
        }
      } catch (error) {
        if (!abort.signal.aborted) {
          setStacksError(message(error));
        }
      }
    })();
    return () => abort.abort();
  }, [loadStages, select]);

  // The gate's sign-out address. Without an answer the page has no sign-out.
  useEffect(() => {
    const abort = new AbortController();
    getSession(abort.signal).then(
      (session) => setSignOut(session.signOut),
      () => undefined,
    );
    return () => abort.abort();
  }, []);

  const key = selection === null ? null : JSON.stringify([selection.stack, selection.stage]);
  const request = `${key ?? ""} ${refreshes}`;

  // The selected stage, again on each refresh.
  useEffect(() => {
    if (selection === null || key === null) {
      return;
    }
    const abort = new AbortController();
    getStage(selection.stack, selection.stage, abort.signal).then(
      (payload) => setResult({ key, request, payload, error: null }),
      (error: unknown) => {
        if (!abort.signal.aborted) {
          setResult({ key, request, payload: null, error: message(error) });
        }
      },
    );
    return () => abort.abort();
  }, [selection, key, request]);

  // A refresh keeps the diagram of the stage until the new answer arrives.
  const view = result?.key === key ? result : null;
  const loading = result?.request !== request;

  const toggleStack = (stack: string) => {
    const open = !expanded.has(stack);
    setExpanded((current) => {
      const next = new Set(current);
      if (open) {
        next.add(stack);
      } else {
        next.delete(stack);
      }
      return next;
    });
    const known = stages.get(stack);
    if (open && (known === undefined || known.state === "failed")) {
      void loadStages(stack);
    }
  };

  const payload = view?.payload ?? null;
  const left = (
    <Sidebar
      stacks={stacks}
      error={stacksError}
      stages={stages}
      expanded={expanded}
      selection={selection}
      onToggle={toggleStack}
      onSelect={select}
    />
  );
  const right =
    payload === null || selectedBox === null ? undefined : (
      <PaneFrame
        content={
          <Inspector
            payload={payload}
            boxId={selectedBox}
            onSelect={selectBox}
            onClose={() => selectBox(null)}
          />
        }
      />
    );
  const main = (
    <main className="flex h-full min-h-0 min-w-0 flex-col">
      {selection === null ? (
        <p className="p-4 text-sm text-muted-foreground">
          {stacks?.length === 0 ? "The state store holds no stacks yet." : null}
        </p>
      ) : (
        <>
          <SummaryBar
            selection={selection}
            payload={payload}
            loading={loading}
            signOut={signOut}
            onRefresh={() => setRefreshes((count) => count + 1)}
          />
          {view?.error ? (
            <p role="alert" className="p-4 text-sm text-destructive">
              {view.error}
            </p>
          ) : null}
          {payload ? (
            <div className="relative flex min-h-0 flex-1">
              <DiagramCanvas payload={payload} selected={selectedBox} onSelect={selectBox} />
            </div>
          ) : null}
        </>
      )}
    </main>
  );
  return (
    <SidebarLayout
      addressChrome={null}
      left={left}
      main={main}
      right={right}
      resizeHandleLabels={{ left: "Resize the stack list", right: "Resize the details" }}
    />
  );
}
