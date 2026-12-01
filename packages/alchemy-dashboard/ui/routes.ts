import { Route } from "@effect/ui";
import * as Schema from "effect/Schema";

/**
The page has one route: the Worker serves the UI on every path that is not `/api/*`. The selected
stage is in the search, `?stack=...&stage=...`, so a reload or a shared link opens it.
*/
export const DashboardRoute = Route.union({
  Dashboard: Route.make("/*", {
    params: { "*": Schema.String },
    search: { stack: Schema.optional(Schema.String), stage: Schema.optional(Schema.String) },
  }),
});
export type DashboardRoute = typeof DashboardRoute.Type;
