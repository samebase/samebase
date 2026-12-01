// What the dashboard API gives of a stage. Alchemy state holds secrets in clear text, such as the
// value of an `Alchemy.Random` or a plain text binding, so the API never gives a whole `attr`,
// `props` or output: each field of a row is read on its own, from an allowlist, into a `RowRecord`.
// The Worker and the browser both build the stage payload from these records.
import {
  boxSubtitle,
  namespaceOf,
  readStateRow,
  stageDiagramFromRows,
  type DiagramBox,
  type DiagramRow,
  type StateRow,
} from "@samebase/alchemy-kit/stack";
import { resourceTypeUI } from "@samebase/alchemy-kit/ui";
import * as Schema from "effect/Schema";
import type { RowRecord, RunMeta, StagePayload } from "./schema.ts";

/** The text that each secret value of the state becomes. */
export const REDACTED = "__redacted__";

/**
The keys of an object that holds a secret value. Alchemy's `encodeState` writes a `Redacted` value as
`{ "__redacted__": <value> }`; `@alchemy/Secret` marks a secret in the same way.

@see https://github.com/alchemy-run/alchemy/blob/v2.0.0-beta.87/packages/alchemy/src/State/StateEncoding.ts
*/
const SECRET_MARKERS = [REDACTED, "@alchemy/Secret"];

/** A JSON text of the state, with each secret value replaced by `REDACTED` while it parses. */
export function parseWithoutSecretValues(text: string): unknown {
  return JSON.parse(text, (_key, value: unknown) =>
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    SECRET_MARKERS.some((marker) => marker in value)
      ? REDACTED
      : value,
  );
}

const isRecord = Schema.is(Schema.Record(Schema.String, Schema.Unknown));

const readString = (record: Readonly<Record<string, unknown>>, key: string) => {
  const value = record[key];
  return typeof value === "string" ? value : null;
};

/**
`value` as an http or https URL; null for any other value, and for a URL with a user name,
password, query or fragment, which can carry a token.
*/
export function safeUrl(value: unknown): string | null {
  if (
    typeof value !== "string" ||
    value.includes("?") ||
    value.includes("#") ||
    !URL.canParse(value)
  ) {
    return null;
  }
  const url = new URL(value);
  if (
    (url.protocol !== "https:" && url.protocol !== "http:") ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    return null;
  }
  return `${url.origin}${url.pathname === "/" && !value.endsWith("/") ? "" : url.pathname}`;
}

const safeUrls = (values: readonly unknown[]) => [
  ...new Set(values.map(safeUrl).filter((url) => url !== null)),
];

/** The key of the run record of `@samebase/alchemy-kit/run-record` in a stage output. */
const RUN_RECORD_KEY = "samebase.run";

const isRunRecord = Schema.is(
  Schema.Struct({
    version: Schema.Literals([1, 2]),
    source: Schema.Literals(["github-actions", "checkout"]),
    stackFile: Schema.String,
    branch: Schema.String,
    pullRequest: Schema.NullOr(Schema.Number),
    headCommit: Schema.String,
    runUrl: Schema.NullOr(Schema.String),
    recordedAt: Schema.String,
  }),
);

/**
What the dashboard shows of a run record: the repository (`repositoryName` of version 2, or
`repository` of version 1), the stack file, branch, pull request, commit, run and time.
*/
function runMeta(value: unknown): RunMeta | null {
  if (!isRunRecord(value) || !isRecord(value)) {
    return null;
  }
  return {
    repository: readString(value, "repositoryName") ?? readString(value, "repository"),
    stackFile: value.stackFile,
    branch: value.branch,
    pullRequest: value.pullRequest,
    headCommit: value.headCommit,
    runUrl: safeUrl(value.runUrl),
    recordedAt: value.recordedAt,
    source: value.source,
  };
}

/** Bounds of the walk through a stage output, which a stack writes freely. */
const OUTPUT_DEPTH = 6;
const OUTPUT_URLS = 50;

/**
What the dashboard shows of a stage output. `outputUrls` are the origins of its URLs, in order: a
key or a path of the output can name a secret, such as the path of a webhook URL.
*/
export function stageOutput(output: unknown) {
  const origins = new Set<string>();
  const walk = (value: unknown, depth: number) => {
    if (origins.size >= OUTPUT_URLS || depth > OUTPUT_DEPTH) {
      return;
    }
    const url = safeUrl(value);
    if (url !== null) {
      origins.add(new URL(url).origin);
    } else if (Array.isArray(value)) {
      value.forEach((item) => walk(item, depth + 1));
    } else if (isRecord(value)) {
      for (const [key, item] of Object.entries(value)) {
        if (!(depth === 0 && key === RUN_RECORD_KEY)) {
          walk(item, depth + 1);
        }
      }
    }
  };
  walk(output, 0);
  return {
    outputUrls: [...origins].sort((a, b) => a.localeCompare(b)),
    samebaseMeta: isRecord(output) ? runMeta(output[RUN_RECORD_KEY]) : null,
  };
}

/** The fields that every summary reads from a state row itself. */
const isRowHead = Schema.is(
  Schema.Struct({
    logicalId: Schema.String,
    resourceType: Schema.String,
    status: Schema.String,
  }),
);

const strings = (value: unknown) =>
  Array.isArray(value) ? value.filter((item) => typeof item === "string") : [];

/** The allowlisted fields of a state row, as parsed by `parseWithoutSecretValues`. */
export function rowRecord(row: StateRow): RowRecord {
  const { fqn, state } = row;
  const record = isRecord(state) ? state : {};
  const head = isRowHead(state) ? state : null;
  const read = readStateRow(row);
  const dashboardHref = safeUrl(read?.dashboard?.href);
  return {
    fqn,
    id: readString(record, "instanceId"),
    logicalId: head?.logicalId ?? fqn,
    resourceType: head?.resourceType ?? "unknown",
    status: head?.status ?? "unknown",
    namespace: namespaceOf(record["namespace"]),
    downstream: strings(record["downstream"]),
    diagram: read && {
      facts: read.facts.map(({ label, value, clock }) =>
        clock ? { label, value, clock } : { label, value },
      ),
      dashboard:
        read.dashboard && dashboardHref
          ? { href: dashboardHref, label: read.dashboard.label }
          : null,
      bindings: read.bindings.map(({ name, kind, icon, target, match }) => ({
        name,
        kind,
        icon,
        target,
        match: match && { types: match.types, values: match.values },
      })),
      targets: [...read.targets].sort(([a], [b]) => a.localeCompare(b)),
      deploymentUrl: safeUrl(read.deploymentUrl),
      urls: safeUrls(read.urls),
      link: safeUrl(read.link),
    },
  };
}

/** The row of the diagram that a record gives, or null for a row that the diagram does not read. */
function diagramRow({ diagram, ...record }: RowRecord): DiagramRow | null {
  return (
    diagram && {
      fqn: record.fqn,
      logicalId: record.logicalId,
      resourceType: record.resourceType,
      status: record.status,
      downstream: record.downstream,
      namespace: [...record.namespace],
      facts: [...diagram.facts],
      dashboard: diagram.dashboard,
      bindings: diagram.bindings.map((binding) => ({
        ...binding,
        match: binding.match && {
          types: binding.match.types,
          values: binding.match.values.map((pair) => [...pair]),
        },
      })),
      targets: new Map(diagram.targets),
      deploymentUrl: diagram.deploymentUrl,
      urls: [...diagram.urls],
      link: diagram.link,
    }
  );
}

/**
What the diagram reads of a row in a box: its facts, URLs, dashboard page, the names that bindings
match it by, and its bindings with the box that each names.
*/
function diagramFields(place: { box: DiagramBox; row: DiagramRow } | undefined) {
  const row = place?.row;
  return {
    box: place?.box.id ?? null,
    facts: row?.facts.map(({ label, value }) => ({ label, value })) ?? [],
    urls: row?.urls ?? [],
    link: row?.link ?? null,
    dashboard: row?.dashboard ?? null,
    // Every row reads as in the jurisdiction `default` unless it names another one.
    names: Object.fromEntries(
      [...(row?.targets ?? new Map<string, string>())]
        .filter(([field, value]) => !(field === "jurisdiction" && value === "default"))
        .sort(([a], [b]) => a.localeCompare(b)),
    ),
    bindings: (row?.bindings ?? []).map((binding) => ({
      name: binding.name,
      kind: binding.kind,
      icon: binding.icon,
      target: binding.target,
      box: place?.box.bindings.find((other) => other.name === binding.name)?.box?.id ?? null,
    })),
  };
}

/**
The payload of a whole stage, from the records of its rows, read at once or in batches, and the
`stageOutput` of its output. A record that repeats an fqn counts once.
*/
export function assembleStagePayload({
  stack,
  stage,
  rows,
  outputUrls,
  samebaseMeta,
}: {
  stack: string;
  stage: string;
  rows: readonly RowRecord[];
  outputUrls: readonly string[];
  samebaseMeta: RunMeta | null;
}): StagePayload {
  const sorted = [...new Map(rows.map((row) => [row.fqn, row])).values()].sort((a, b) =>
    a.fqn.localeCompare(b.fqn),
  );
  const diagram = stageDiagramFromRows(sorted.flatMap((row) => diagramRow(row) ?? []));
  const boxOf = new Map(
    diagram.boxes.flatMap((box) =>
      [...box.rows, ...box.folded].map((row) => [row.fqn, { box, row }] as const),
    ),
  );

  const upstream = new Map<string, string[]>();
  for (const { fqn, downstream } of sorted) {
    for (const target of downstream) {
      upstream.set(target, [...(upstream.get(target) ?? []), fqn]);
    }
  }

  const resources = sorted.map((row) => {
    const ui = resourceTypeUI(row.resourceType);
    return {
      fqn: row.fqn,
      id: row.id,
      logicalId: row.logicalId,
      type: row.resourceType,
      typeName: ui.name,
      category: ui.category,
      status: row.status,
      namespace: row.namespace,
      downstream: [...row.downstream].sort(),
      upstream: (upstream.get(row.fqn) ?? []).sort(),
      ...diagramFields(boxOf.get(row.fqn)),
    };
  });

  return {
    stack,
    stage,
    resourceCount: resources.length,
    diagram: {
      boxes: diagram.boxes.map((box) => ({
        id: box.id,
        name: box.name,
        typeName: box.typeName,
        subtitle: boxSubtitle(box),
        resourceType: box.resourceType,
        category: box.category,
        icon: box.icon,
        link: box.link,
        urls: box.urls,
        namespace: box.namespace,
        statuses: [...new Set(box.rows.map((row) => row.status))].sort(),
        schedule: box.rows.flatMap((row) => row.facts).find((fact) => fact.clock)?.value ?? null,
        rows: box.rows.map((row) => row.fqn),
        folded: box.folded.map((row) => row.fqn),
        bindings: box.bindings.map((binding) => ({
          name: binding.name,
          kind: binding.kind,
          icon: binding.icon,
          target: binding.target,
          box: binding.box?.id ?? null,
        })),
      })),
      lines: diagram.lines.map((line) => ({
        a: line.a.id,
        b: line.b.id,
        from: line.from?.id ?? null,
        labels: line.labels,
      })),
    },
    resources,
    outputUrls,
    samebaseMeta,
  };
}
