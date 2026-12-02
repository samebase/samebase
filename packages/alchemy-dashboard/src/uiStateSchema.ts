// The UI state that the dashboard keeps on the server (`UiState` in src/services.ts) and in the
// browser (ui/settings.ts). It imports only Schema, so the Worker and the UI each take it without the other.
import * as Schema from "effect/Schema";

/**
A change of a diagram box: an offset from its place in the layout, and a size, in diagram pixels,
that replaces the one its texts give. `null` keeps that one.
*/
export const BoxChange = Schema.Struct({
  dx: Schema.Finite,
  dy: Schema.Finite,
  width: Schema.NullOr(Schema.Finite),
  height: Schema.NullOr(Schema.Finite),
});
export type BoxChange = typeof BoxChange.Type;

/** The changes of the boxes of one stack, by box id: every stage of a stack has the same boxes. */
export const StackBoxChanges = Schema.Record(Schema.String, BoxChange);
export type StackBoxChanges = typeof StackBoxChanges.Type;

/** The changes of the boxes by stack. */
export const BoxChanges = Schema.Record(Schema.String, StackBoxChanges);
export type BoxChanges = typeof BoxChanges.Type;

/** The keys of the folded groups of the stack list. */
export const FoldedGroups = Schema.Array(Schema.String);
export type FoldedGroups = typeof FoldedGroups.Type;

/**
`GET /api/ui-state`: the box changes of every stack, which all callers share, and the folded groups
of the caller, or null when the gate named no person or the person saved none. `personal` is true
when the gate named a person.
*/
export const UiStateAnswer = Schema.Struct({
  boxes: BoxChanges,
  foldedGroups: Schema.NullOr(FoldedGroups),
  personal: Schema.Boolean,
});
export type UiStateAnswer = typeof UiStateAnswer.Type;
