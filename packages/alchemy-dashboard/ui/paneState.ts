import type {
  SidebarLayoutState,
  SidebarLayoutStateController,
} from "@samebase/sidebars/SidebarLayoutState";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { useCallback, useMemo, useState } from "react";

const PANES_KEY = "alchemy-dashboard-panes";

const DEFAULT_PANES: SidebarLayoutState = {
  leftDesktopOpen: true,
  leftDesktopWidthPx: 288,
  leftMobileWidthPx: 320,
  mobilePane: "main",
  mobileSurface: { kind: "unmerged" },
  rightDesktopOpen: true,
  rightDesktopWidthPx: 384,
  rightMobileWidthPx: 320,
};

const Side = Schema.Literals(["left", "right"]);
const StoredPanes = Schema.Struct({
  leftDesktopOpen: Schema.Boolean,
  leftDesktopWidthPx: Schema.Number,
  leftMobileWidthPx: Schema.Number,
  mobilePane: Schema.Literals(["left", "main", "right"]),
  mobileSurface: Schema.Union([
    Schema.Struct({ kind: Schema.Literal("unmerged") }),
    Schema.Struct({ kind: Schema.Literal("merged"), mainWidthPx: Schema.Number, side: Side }),
  ]),
  rightDesktopOpen: Schema.Boolean,
  rightDesktopWidthPx: Schema.Number,
  rightMobileWidthPx: Schema.Number,
});
const readStoredPanes = Schema.decodeUnknownOption(Schema.fromJsonString(StoredPanes));

/** The panes stored on this device, or the defaults. */
function storedPanes(): SidebarLayoutState {
  try {
    const stored = readStoredPanes(localStorage.getItem(PANES_KEY));
    return Option.isSome(stored) ? { ...stored.value, mobilePane: "main" } : DEFAULT_PANES;
  } catch {
    return DEFAULT_PANES;
  }
}

/**
The pane state of the layout, kept in local storage on this device, as the theme is. A page opens
on the main pane: a stored phone pane would hide the diagram.
*/
export function usePaneState(): SidebarLayoutStateController {
  const [state, setState] = useState(storedPanes);
  const update = useCallback<SidebarLayoutStateController["setState"]>((change) => {
    setState((current) => {
      const next = change(current);
      try {
        localStorage.setItem(PANES_KEY, JSON.stringify(next));
      } catch {
        // Storage can be off, as in a private window: the panes then last for this page only.
      }
      return next;
    });
  }, []);
  return useMemo(() => ({ state, setState: update }), [state, update]);
}
