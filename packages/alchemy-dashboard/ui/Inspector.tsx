import { X } from "lucide-react";
import { Fragment, useEffect, type ReactNode } from "react";
import type { ResourceSummary, StagePayload } from "../src/schema.ts";
import { AlchemyIsometricIcon } from "./AlchemyIsometricIcon.tsx";
import { KitIcon } from "./KitIcon.tsx";
import { boxResources } from "./layout.ts";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-t px-4 py-3">
      <h3 className="mb-1.5 text-xs font-medium text-muted-foreground">{title}</h3>
      {children}
    </section>
  );
}

function Fields({ rows }: { rows: [label: string, value: ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-xs">
      {rows.map(([label, value]) => (
        <Fragment key={label}>
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="break-words">{value}</dd>
        </Fragment>
      ))}
    </dl>
  );
}

function UrlList({ urls }: { urls: readonly string[] }) {
  return (
    <ul className="grid gap-0.5 text-xs">
      {urls.map((url) => (
        <li key={url}>
          <a href={url} target="_blank" rel="noreferrer" className="font-mono break-all underline">
            {url}
          </a>
        </li>
      ))}
    </ul>
  );
}

/** One resource of a box: the allowlisted fields of its state row. */
function Resource({ resource }: { resource: ResourceSummary }) {
  const mono = (text: string) => <span className="font-mono break-all">{text}</span>;
  const rows: [string, ReactNode][] = [
    ["Status", resource.status],
    ["Fqn", mono(resource.fqn)],
  ];
  if (resource.id !== null) {
    rows.push(["Id", mono(resource.id)]);
  }
  if (resource.namespace.length > 0) {
    rows.push(["Namespace", resource.namespace.join(" / ")]);
  }
  for (const fact of resource.facts) {
    rows.push([fact.label, fact.value]);
  }
  for (const [field, value] of Object.entries(resource.names)) {
    rows.push([field, mono(value)]);
  }
  if (resource.dashboard !== null) {
    rows.push([
      "Dashboard",
      <a
        key="dashboard"
        href={resource.dashboard.href}
        target="_blank"
        rel="noreferrer"
        className="underline"
      >
        {resource.dashboard.label}
      </a>,
    ]);
  }
  return (
    <li className="grid gap-1">
      <p className="text-xs">
        <span className="font-mono font-medium break-all">{resource.logicalId}</span>{" "}
        <span className="text-muted-foreground">{resource.typeName}</span>
      </p>
      <Fields rows={rows} />
    </li>
  );
}

/**
The details of a box: its resources, bindings, the boxes it uses, that use it and that share a
resource with it, and its URLs. Escape closes it.
*/
export function Inspector({
  payload,
  boxId,
  onSelect,
  onClose,
}: {
  payload: StagePayload;
  boxId: string;
  onSelect: (box: string) => void;
  onClose: () => void;
}) {
  // Escape closes the inspector from anywhere on the page, not only from inside it.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const { boxes, lines } = payload.diagram;
  const box = boxes.find((candidate) => candidate.id === boxId);
  if (box === undefined) {
    return null;
  }
  const nameOf = new Map(boxes.map((other) => [other.id, other.name]));
  const resources = boxResources(payload, box);
  const touching = lines.filter((line) => line.a === box.id || line.b === box.id);
  const otherOf = (line: (typeof lines)[number]) => (line.a === box.id ? line.b : line.a);
  const groups: [title: string, list: typeof lines][] = [
    ["Uses", touching.filter((line) => line.from === box.id)],
    ["Used by", touching.filter((line) => line.from !== null && line.from !== box.id)],
    ["Shares a resource with", touching.filter((line) => line.from === null)],
  ];

  return (
    <aside
      aria-label={`${box.name} details`}
      className="absolute inset-x-0 bottom-0 z-10 max-h-[60%] overflow-y-auto border-t bg-background md:static md:max-h-none md:w-96 md:shrink-0 md:border-t-0 md:border-l"
    >
      <div className="flex items-start gap-3 px-4 py-3">
        <AlchemyIsometricIcon
          resourceType={box.resourceType}
          category={box.category}
          icon={box.icon}
        />
        <div className="min-w-0 flex-1">
          <h2 className="font-mono text-sm font-medium">
            <span className="max-lines-3">{box.name}</span>
          </h2>
          <p className="text-xs text-muted-foreground">{box.subtitle}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          title="Close"
          className="p-1 hover:bg-muted"
        >
          <X className="size-4" />
        </button>
      </div>
      <Section title="Status">
        <p className="text-xs">{box.statuses.join(", ")}</p>
      </Section>
      {box.urls.length === 0 ? null : (
        <Section title="URLs">
          <UrlList urls={box.urls} />
        </Section>
      )}
      {groups.map(([title, list]) =>
        list.length === 0 ? null : (
          <Section key={title} title={title}>
            <ul className="grid gap-0.5 text-xs">
              {list.map((line) => (
                <li key={`${line.a} ${line.b} ${line.from ?? ""}`}>
                  <button
                    type="button"
                    onClick={() => onSelect(otherOf(line))}
                    className="font-mono underline"
                  >
                    {nameOf.get(otherOf(line))}
                  </button>
                  {line.labels.length === 0 ? null : (
                    <span className="text-muted-foreground"> ({line.labels.join(", ")})</span>
                  )}
                </li>
              ))}
            </ul>
          </Section>
        ),
      )}
      {box.bindings.length === 0 ? null : (
        <Section title="Bindings">
          <ul className="grid gap-0.5 text-xs">
            {box.bindings.map((binding) => (
              <li key={binding.name} className="flex min-w-0 items-center gap-2">
                <KitIcon icon={binding.icon} className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="font-mono">{binding.name}</span>
                <span className="min-w-0 truncate text-muted-foreground">
                  {binding.kind}
                  {binding.target ? <span className="font-mono"> {binding.target}</span> : null}
                </span>
                {binding.box === null ? null : (
                  <button
                    type="button"
                    onClick={() => binding.box !== null && onSelect(binding.box)}
                    className="ml-auto shrink-0 font-mono underline"
                  >
                    {nameOf.get(binding.box)}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </Section>
      )}
      <Section title={resources.length === 1 ? "Resource" : `Resources (${resources.length})`}>
        <ul className="grid gap-3">
          {resources.map((resource) => (
            <Resource key={resource.fqn} resource={resource} />
          ))}
        </ul>
      </Section>
    </aside>
  );
}
