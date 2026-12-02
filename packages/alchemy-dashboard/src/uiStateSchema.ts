// The UI state that the dashboard keeps on the server (`UiState` in src/services.ts) and in the
// browser (ui/settings.ts). It imports only Schema, so the Worker and the UI each take it without the other.
import * as Schema from "effect/Schema";

/** The sizes a box can take, in diagram pixels. */
export const BOX_WIDTHS = { minimum: 160, maximum: 640 };
export const BOX_HEIGHTS = { minimum: 72, maximum: 800 };
/** How far a box can move from its place in the layout, in diagram pixels. */
const BOX_OFFSETS = { minimum: -100_000, maximum: 100_000 };

const within = (range: { minimum: number; maximum: number }) =>
  Schema.Finite.check(Schema.isBetween(range));

/**
A change of a diagram box: an offset from its place in the layout, and a size, in diagram pixels,
that replaces the one its texts give. `null` keeps that one.
*/
export const BoxChange = Schema.Struct({
  dx: within(BOX_OFFSETS),
  dy: within(BOX_OFFSETS),
  width: Schema.NullOr(within(BOX_WIDTHS)),
  height: Schema.NullOr(within(BOX_HEIGHTS)),
});
export type BoxChange = typeof BoxChange.Type;

/** The changes of the boxes of one stack, by box id: every stage of a stack has the same boxes. */
export const StackBoxChanges = Schema.Record(Schema.String, BoxChange);
export type StackBoxChanges = typeof StackBoxChanges.Type;

/** The changes of the boxes by stack. */
export const BoxChanges = Schema.Record(Schema.String, StackBoxChanges);
export type BoxChanges = typeof BoxChanges.Type;

/** The stack list of a person: the keys of its folded groups and the names of its open stacks. */
export const StackListState = Schema.Struct({
  foldedGroups: Schema.Array(Schema.String),
  openStacks: Schema.Array(Schema.String),
});
export type StackListState = typeof StackListState.Type;

/**
`GET /api/ui-state`: the box changes of every stack, which all callers share, and the stack list of
the caller, or null when the gate named no person or the person saved none. `personal` is true when
the gate named a person.
*/
export const UiStateAnswer = Schema.Struct({
  boxes: BoxChanges,
  stackList: Schema.NullOr(StackListState),
  personal: Schema.Boolean,
});
export type UiStateAnswer = typeof UiStateAnswer.Type;
