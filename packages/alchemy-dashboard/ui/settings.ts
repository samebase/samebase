// What this device keeps in local storage: the theme, the panes and the folded groups of the stack
// list. The page reads them once, before it mounts; the components save them with Commands.
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as KeyValueStore from "effect/persistence/KeyValueStore";

/** The key of index.html's script, which sets the theme before the first paint. */
export const THEME_KEY = "alchemy-dashboard-theme";
export const PANES_KEY = "alchemy-dashboard-panes";
export const FOLDED_GROUPS_KEY = "alchemy-dashboard-folded-groups";

/** The saved theme, a bare `dark` or `light` as the script of index.html reads it. */
export const Theme = Schema.Literals(["dark", "light"]);
export type Theme = typeof Theme.Type;

/** The desktop panes. The names are those of `@samebase/sidebars`, which kept them before. */
export const Panes = Schema.Struct({
  leftDesktopOpen: Schema.Boolean,
  leftDesktopWidthPx: Schema.Number,
  rightDesktopWidthPx: Schema.Number,
});
export type Panes = typeof Panes.Type;

export const FoldedGroups = Schema.Array(Schema.String);

export const DEFAULT_PANES: Panes = {
  leftDesktopOpen: true,
  leftDesktopWidthPx: 288,
  rightDesktopWidthPx: 384,
};

export const Settings = Schema.Struct({
  initialTheme: Schema.NullOr(Theme),
  initialPanes: Panes,
  initialFoldedGroups: FoldedGroups,
});

/**
The settings stored on this device. A missing or unreadable value, or storage that is off as in a
private window, gives the default.
*/
export const readSettings = Effect.gen(function* () {
  const store = yield* KeyValueStore.KeyValueStore;
  const theme = yield* store.get(THEME_KEY).pipe(Effect.orElseSucceed(() => undefined));
  const stored = <S extends Schema.Constraint>(key: string, schema: S) =>
    KeyValueStore.toSchemaStore(store, schema)
      .get(key)
      .pipe(Effect.orElseSucceed(() => Option.none()));
  return {
    initialTheme: Option.getOrNull(Schema.decodeUnknownOption(Theme)(theme)),
    initialPanes: Option.getOrElse(yield* stored(PANES_KEY, Panes), () => DEFAULT_PANES),
    initialFoldedGroups: Option.getOrElse(yield* stored(FOLDED_GROUPS_KEY, FoldedGroups), () => []),
  };
});
