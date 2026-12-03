// The dashboard API as queries. None goes stale by age: like the store, the page changes only when
// someone asks, by opening a stage, with Refresh, or while the stage is live.
import { Query } from "@effect/ui";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { Health, Session, StagePayload, Stacks, Stages } from "../src/schema.ts";
import { ApiError, DashboardApi } from "./DashboardApi.ts";

export class GetHealth extends Query.Service<GetHealth>()("dashboard/GetHealth", {
  success: Health,
  error: ApiError,
  staleTime: "Infinity",
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* DashboardApi;
      return () => api.health;
    }),
  );
}

export class GetSession extends Query.Service<GetSession>()("dashboard/GetSession", {
  success: Session,
  error: ApiError,
  staleTime: "Infinity",
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* DashboardApi;
      return () => api.session;
    }),
  );
}

export class GetStacks extends Query.Service<GetStacks>()("dashboard/GetStacks", {
  success: Stacks,
  error: ApiError,
  staleTime: "Infinity",
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* DashboardApi;
      return () => api.stacks;
    }),
  );
}

export class GetStages extends Query.Service<GetStages>()("dashboard/GetStages", {
  args: { stack: Schema.String },
  success: Stages,
  error: ApiError,
  staleTime: "Infinity",
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* DashboardApi;
      return ({ stack }) => api.stages(stack);
    }),
  );
}

export class GetStage extends Query.Service<GetStage>()("dashboard/GetStage", {
  args: { stack: Schema.String, stage: Schema.String },
  success: StagePayload,
  error: ApiError,
  staleTime: "Infinity",
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* DashboardApi;
      return ({ stack, stage }) => Effect.map(api.stage(stack, stage), ({ payload }) => payload);
    }),
  );
}
