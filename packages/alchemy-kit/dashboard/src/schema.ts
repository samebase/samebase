// The answers of the dashboard API (src/router.ts). The Worker builds them and the browser decodes
// them with these schemas, so both sides use one shape.
import { resourceCategories } from "../../src/ui/ResourceTypeUI.ts";
import * as Schema from "effect/Schema";

const Strings = Schema.Array(Schema.String);
const Pair = Schema.Tuple([Schema.String, Schema.String]);
const Category = Schema.Literals(resourceCategories);

/** A Lucide icon drawing, as `IconNode` of `@samebase/alchemy-kit/ui`. */
const Icon = Schema.Array(
  Schema.Tuple([Schema.String, Schema.Record(Schema.String, Schema.String)]),
);

const Dashboard = Schema.NullOr(Schema.Struct({ href: Schema.String, label: Schema.String }));

const BindingFields = {
  name: Schema.String,
  kind: Schema.String,
  icon: Icon,
  target: Schema.NullOr(Schema.String),
};

/**
A row of a stage: the allowlisted fields of its state, and `diagram`, what the diagram reads of it,
for a row that the diagram reads. Every URL is one that `safeUrl` keeps.
*/
export const RowRecord = Schema.Struct({
  fqn: Schema.String,
  id: Schema.NullOr(Schema.String),
  logicalId: Schema.String,
  resourceType: Schema.String,
  status: Schema.String,
  namespace: Strings,
  /** In the order of the state, which the diagram reads. */
  downstream: Strings,
  diagram: Schema.NullOr(
    Schema.Struct({
      facts: Schema.Array(
        Schema.Struct({
          label: Schema.String,
          value: Schema.String,
          clock: Schema.optionalKey(Schema.Literal(true)),
        }),
      ),
      dashboard: Dashboard,
      bindings: Schema.Array(
        Schema.Struct({
          ...BindingFields,
          match: Schema.NullOr(Schema.Struct({ types: Strings, values: Schema.Array(Pair) })),
        }),
      ),
      targets: Schema.Array(Pair),
      deploymentUrl: Schema.NullOr(Schema.String),
      urls: Strings,
      link: Schema.NullOr(Schema.String),
    }),
  ),
});
export type RowRecord = typeof RowRecord.Type;

/**
What the dashboard shows of the run record of `@samebase/alchemy-kit/deployment-run`, in its shape,
with null for a field the record leaves out.
*/
const RunMeta = Schema.Struct({
  ref: Schema.NullOr(Schema.String),
  change: Schema.NullOr(Schema.Struct({ id: Schema.String, url: Schema.NullOr(Schema.String) })),
  commit: Schema.NullOr(Schema.String),
  recordedAt: Schema.String,
  ci: Schema.NullOr(Schema.Struct({ url: Schema.NullOr(Schema.String) })),
});
export type RunMeta = typeof RunMeta.Type;

/** What the dashboard shows of a stage output: the origins of its URLs, and its run record. */
const OutputFields = {
  outputUrls: Strings,
  run: Schema.NullOr(RunMeta),
};

const BoxBinding = Schema.Struct({ ...BindingFields, box: Schema.NullOr(Schema.String) });

const DiagramBox = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  typeName: Schema.String,
  subtitle: Schema.String,
  resourceType: Schema.String,
  category: Category,
  icon: Icon,
  link: Schema.NullOr(Schema.String),
  urls: Strings,
  namespace: Strings,
  statuses: Strings,
  schedule: Schema.NullOr(Schema.String),
  rows: Strings,
  folded: Strings,
  bindings: Schema.Array(BoxBinding),
});
export type DiagramBoxPayload = typeof DiagramBox.Type;

const ResourceSummary = Schema.Struct({
  fqn: Schema.String,
  id: Schema.NullOr(Schema.String),
  logicalId: Schema.String,
  type: Schema.String,
  typeName: Schema.String,
  category: Category,
  status: Schema.String,
  namespace: Strings,
  downstream: Strings,
  upstream: Strings,
  box: Schema.NullOr(Schema.String),
  facts: Schema.Array(Schema.Struct({ label: Schema.String, value: Schema.String })),
  urls: Strings,
  link: Schema.NullOr(Schema.String),
  dashboard: Dashboard,
  names: Schema.Record(Schema.String, Schema.String),
  bindings: Schema.Array(BoxBinding),
});
export type ResourceSummary = typeof ResourceSummary.Type;

const StageFields = { stack: Schema.String, stage: Schema.String };

/**
A whole stage. `diagram` is `stageDiagram` of `@samebase/alchemy-kit/stack` as JSON: boxes and lines name
boxes by id and rows by fqn. `resources` has one summary for each row, in fqn order.
*/
export const StagePayload = Schema.Struct({
  ...StageFields,
  resourceCount: Schema.Number,
  diagram: Schema.Struct({
    boxes: Schema.Array(DiagramBox),
    lines: Schema.Array(
      Schema.Struct({
        a: Schema.String,
        b: Schema.String,
        from: Schema.NullOr(Schema.String),
        labels: Strings,
      }),
    ),
  }),
  resources: Schema.Array(ResourceSummary),
  ...OutputFields,
});
export type StagePayload = typeof StagePayload.Type;

/**
`GET /api/stage`: the whole stage when its rows fit in one request, else its first rows, which
`GET /api/stage/rows` continues after `nextAfter`.
*/
export const StageAnswer = Schema.Union([
  Schema.Struct({ complete: Schema.Literal(true), ...StagePayload.fields }),
  Schema.Struct({
    complete: Schema.Literal(false),
    ...StageFields,
    totalResources: Schema.Number,
    nextAfter: Schema.String,
    ...OutputFields,
    rows: Schema.Array(RowRecord),
  }),
]);

/** `GET /api/stage/rows`: the rows strictly after `after`. `nextAfter` is null after the last row. */
export const StageRows = Schema.Struct({
  ...StageFields,
  after: Schema.String,
  totalResources: Schema.Number,
  nextAfter: Schema.NullOr(Schema.String),
  rows: Schema.Array(RowRecord),
});

/** `GET /api/health`: 200 with the store's version, or 503 when the store cannot be read. */
export const Health = Schema.Struct({
  ok: Schema.Boolean,
  stateStoreVersion: Schema.NullOr(Schema.Number),
});

/** `GET /api/session`: the address that ends the session, or null when the gate has none. */
export const Session = Schema.Struct({ signOut: Schema.NullOr(Schema.String) });

export const Stacks = Schema.Struct({ stacks: Strings });

export const Stages = Schema.Struct({ stack: Schema.String, stages: Strings });
