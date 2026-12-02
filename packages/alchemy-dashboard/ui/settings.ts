// What this device keeps in local storage: the theme, the panes, the folded groups of the stack list
// and the boxes moved or resized in the diagram of each stack. The page reads them once, before it
// mounts; the components save them with Commands.
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as KeyValueStore from "effect/persistence/KeyValueStore";

/** The key of index.html's script, which sets the theme before the first paint. */
export const THEME_KEY = "alchemy-dashboard-theme";
export const PANES_KEY = "alchemy-dashboard-panes";
export const FOLDED_GROUPS_KEY = "alchemy-dashboard-folded-groups";
export const BOX_CHANGES_KEY = "alchemy-dashboard-boxes";

/** The saved theme, a bare `dark` or `light` as the script of index.html reads it. */
export const Theme = Schema.Literals(["dark", "light"]);
export type Theme = typeof Theme.Type;

/** The desktop panes. */
export const Panes = Schema.Struct({
  leftDesktopOpen: Schema.Boolean,
  leftDesktopWidthPx: Schema.Number,
  rightDesktopWidthPx: Schema.Number,
});
export type Panes = typeof Panes.Type;

export const FoldedGroups = Schema.Array(Schema.String);

/**
A change of a diagram box: an offset from its place in the layout, and a size, in diagram pixels,
that replaces the one its texts give. `null` keeps that one.
*/
export const BoxChange = Schema.Struct({
  dx: Schema.Number,
  dy: Schema.Number,
  width: Schema.NullOr(Schema.Number),
  height: Schema.NullOr(Schema.Number),
});
export type BoxChange = typeof BoxChange.Type;

/** The changes of the boxes by stack, then by box id: every stage of a stack has the same boxes. */
export const BoxChanges = Schema.Record(Schema.String, Schema.Record(Schema.String, BoxChange));
export type BoxChanges = typeof BoxChanges.Type;

export const DEFAULT_PANES: Panes = {
  leftDesktopOpen: true,
  leftDesktopWidthPx: 288,
  rightDesktopWidthPx: 384,
};

export const Settings = Schema.Struct({
  initialTheme: Schema.NullOr(Theme),
  initialPanes: Panes,
  initialFoldedGroups: FoldedGroups,
  initialBoxChanges: BoxChanges,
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
    initialBoxChanges: Option.getOrElse(yield* stored(BOX_CHANGES_KEY, BoxChanges), () => ({})),
  };
});
