// The two services that the dashboard needs: `AlchemyState` reads the stacks, and `Gate` says who
// may read them. `UiState` is optional.
import * as Context from "effect/Context";
import * as Data from "effect/Data";
import type * as Effect from "effect/Effect";
import type * as HttpServerRequest from "effect/http/HttpServerRequest";
import type { BoxChanges, Personal, StackBoxChanges } from "./uiStateSchema.ts";

/**
A failed read of the state. It holds the operation and the HTTP status only: never a token, and
never a body, which can hold state.
*/
export class StateStoreError extends Data.TaggedError("StateStoreError")<{
  readonly operation: string;
  /** The HTTP status of the store's answer, or null when there was no usable answer. */
  readonly status: number | null;
}> {}

/**
Read access to Alchemy state, in the shape of the read half of Alchemy's `State` service. A value of
`get` and `getOutput` holds no secret value, and is `undefined` when the store has none. `getVersion`
fails for a version that the implementation cannot read: the dashboard calls it first in each
request, before any other read.
*/
export class AlchemyState extends Context.Service<
  AlchemyState,
  {
    readonly getVersion: () => Effect.Effect<number, StateStoreError>;
    readonly listStacks: () => Effect.Effect<ReadonlyArray<string>, StateStoreError>;
    readonly listStages: (stack: string) => Effect.Effect<ReadonlyArray<string>, StateStoreError>;
    readonly list: (request: {
      readonly stack: string;
      readonly stage: string;
    }) => Effect.Effect<ReadonlyArray<string>, StateStoreError>;
    readonly get: (request: {
      readonly stack: string;
      readonly stage: string;
      readonly fqn: string;
    }) => Effect.Effect<unknown, StateStoreError>;
    readonly getOutput: (request: {
      readonly stack: string;
      readonly stage: string;
    }) => Effect.Effect<unknown, StateStoreError>;
  }
>()("@samebase/alchemy-kit/dashboard/AlchemyState") {}

/** A caller that the gate admits. `person` is a stable id of the signed-in person, or null. */
export type Caller = { readonly person: string | null };

/**
Who may read: `admits` gives the caller that the gate has identified and admits, and `undefined`
for any other. Every `/api/*` request goes through it first, and a failure or defect of `admits`
refuses the request. `signOut` is the address that ends the caller's session, for a gate that has
one.
*/
export class Gate extends Context.Service<
  Gate,
  {
    readonly admits: (
      request: HttpServerRequest.HttpServerRequest,
    ) => Effect.Effect<Caller | undefined>;
    readonly signOut?: string | undefined;
  }
>()("@samebase/alchemy-kit/dashboard/Gate") {}

/**
The largest body of a write to the UI state, in KiB, and the most stacks with box changes: `read`
gives all of them in one RPC answer, and 200 x 64 KiB stays far below the 32 MiB that Cloudflare
allows one.
*/
export const MAX_WRITE_KIB = 64;
export const MAX_BOX_STACKS = 200;

/** A failed read or write of the UI state. It holds no text of its cause. */
export class UiStateError extends Data.TaggedError("UiStateError") {}

/**
The UI state that the dashboard keeps on the server, an optional service: without it the UI keeps
its state in the browser only. The box changes of the diagrams are one state for every caller, and
the parts of `Personal` (stack list, panes, theme) one state for each person.
*/
export class UiState extends Context.Service<
  UiState,
  {
    /** `personal` is null without a person, and holds the parts that the person saved. */
    readonly read: (person: string | null) => Effect.Effect<
      {
        readonly boxes: BoxChanges;
        readonly personal: Personal | null;
      },
      UiStateError
    >;
    /**
    Replaces the box changes of `stack`; an empty record removes them. It fails when it would add a
    stack past `MAX_BOX_STACKS`.
    */
    readonly setBoxes: (
      stack: string,
      changes: StackBoxChanges,
    ) => Effect.Effect<void, UiStateError>;
    /** Replaces each part that `parts` holds, and leaves the others as they are. */
    readonly setPersonal: (person: string, parts: Personal) => Effect.Effect<void, UiStateError>;
  }
>()("@samebase/alchemy-kit/dashboard/UiState") {}
