// The two services that the dashboard needs: `AlchemyState` reads the stacks, and `Gate` says who
// may read them.
import * as Context from "effect/Context";
import * as Data from "effect/Data";
import type * as Effect from "effect/Effect";
import type * as HttpServerRequest from "effect/http/HttpServerRequest";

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
>()("@samebase/alchemy-dashboard/AlchemyState") {}

/**
Who may read: `allows` is true only for a caller that the gate has identified and admits. Every
`/api/*` request goes through it first, and a failure or defect of `allows` refuses the request.
`signOut` is the address that ends the caller's session, for a gate that has one.
*/
export class Gate extends Context.Service<
  Gate,
  {
    readonly allows: (request: HttpServerRequest.HttpServerRequest) => Effect.Effect<boolean>;
    readonly signOut?: string | undefined;
  }
>()("@samebase/alchemy-dashboard/Gate") {}
