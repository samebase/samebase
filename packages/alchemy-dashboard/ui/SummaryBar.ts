// The stage: its name, resources by type, output URLs, the last run, and the page controls.
import { Component, UiSchema } from "@effect/ui";
import { Html } from "@effect/ui/html";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { ExternalLink, LogOut, Moon, PanelLeftOpen, RefreshCw, Sun } from "lucide";
import type { RunMeta, StagePayload } from "../src/schema.ts";
import { DashboardApi } from "./DashboardApi.ts";
import { Icon } from "./Icon.ts";
import { GetSession, GetStage } from "./queries.ts";

export const SummaryBarMessage = UiSchema.TaggedEnum({
  ClickedLive: {},
  ClickedRefresh: {},
  ClickedTheme: {},
  ClickedStacks: {},
});

export const SummaryBarEvents = UiSchema.TaggedEnum({
  RequestedLive: { live: Schema.Boolean },
  RequestedRefresh: {},
  RequestedTheme: { dark: Schema.Boolean },
  RequestedStacks: {},
});

const SummaryBarDef = Html.component({
  name: "SummaryBar",
  props: Schema.Struct({
    stack: Schema.String,
    stage: Schema.String,
    dark: Schema.Boolean,
    live: Schema.Boolean,
    /** The way to the stack list: on a phone, or while the list is closed. */
    stacksButton: Schema.Boolean,
  }),
  model: Schema.Struct({}),
  message: SummaryBarMessage,
  events: SummaryBarEvents,
  queries: {
    stage: { query: GetStage, args: ({ props }) => ({ stack: props.stack, stage: props.stage }) },
    // The gate's sign-out address. Without an answer the page has no sign-out.
    session: { query: GetSession, args: () => ({}) },
  },
});

/** Each resource type of the stage with its number of resources, most first. */
const typeCounts = (payload: StagePayload) => {
  const counts = new Map<string, number>();
  for (const resource of payload.resources) {
    counts.set(resource.typeName, (counts.get(resource.typeName) ?? 0) + 1);
  }
  return [...counts].sort(([a, m], [b, n]) => n - m || a.localeCompare(b));
};

const ControlButton = <M>(h: Html.H<M>, label: string, message: M) =>
  h.button
    .attrs({ type: "button", "aria-label": label, title: label })
    .class("p-1.5 hover:bg-muted")
    .on("click", message);

/** Turns the live view on and off. Its dot pulses while it is on. */
const LiveButton = <M>(h: Html.H<M>, live: boolean, message: M) =>
  h.button
    .attrs({ type: "button", "aria-pressed": live ? "true" : "false" })
    .class("flex items-center gap-1.5 px-2 py-1 text-xs hover:bg-muted", live && "bg-muted")
    .on("click", message)
    .children(
      h.span
        .attr("aria-hidden", "true")
        .class(
          live
            ? "size-2 animate-pulse rounded-full bg-red-500 motion-reduce:animate-none"
            : "size-2 rounded-full bg-muted-foreground",
        ),
      "Live",
    );

const ExternalAnchor = <M>(h: Html.H<M>, href: string, text: string) =>
  h.a.attrs({ href, target: "_blank", rel: "noreferrer" }).class("underline").children(text);

/** The ref, change, commit and time of the last run, with a link to it. */
const RunLine = <M>(h: Html.H<M>, run: RunMeta) => {
  const { ref, change, commit, ci } = run;
  return h.p
    .class("mt-1 text-xs text-muted-foreground")
    .children(
      ref === null ? null : ref.replace(/^refs\/(?:heads|tags)\//, ""),
      change !== null && [
        ref === null ? "(" : " (",
        change.url === null ? `#${change.id}` : ExternalAnchor(h, change.url, `#${change.id}`),
        ")",
      ],
      commit !== null && [
        ref === null && change === null ? "" : " ",
        h.span.class("font-mono").children(commit.slice(0, 7)),
      ],
      ref === null && change === null && commit === null ? "" : ", ",
      h.time.attr("datetime", run.recordedAt).children(new Date(run.recordedAt).toLocaleString()),
      ci !== null && ci.url !== null && [" ", ExternalAnchor(h, ci.url, "run")],
    );
};

export const SummaryBarNoDeps = SummaryBarDef.make({
  init: () => ({}),
  update: {
    ClickedLive: ($) => $.emit(SummaryBarEvents.RequestedLive({ live: !$.props.live })),
    ClickedRefresh: ($) => $.emit(SummaryBarEvents.RequestedRefresh()),
    ClickedTheme: ($) => $.emit(SummaryBarEvents.RequestedTheme({ dark: !$.props.dark })),
    ClickedStacks: ($) => $.emit(SummaryBarEvents.RequestedStacks()),
  },
  view: (h) => {
    const { stack, stage, dark, live } = h.props;
    const result = h.queries.stage;
    const payload = AsyncResult.isSuccess(result) ? result.value : null;
    // A refresh keeps the diagram of the stage until the new answer arrives.
    const loading = AsyncResult.isInitial(result) || result.waiting;
    const run = payload?.run ?? null;
    const session = h.queries.session;
    const signOut = AsyncResult.isSuccess(session) ? session.value.signOut : null;
    const theme = dark ? "Light theme" : "Dark theme";
    return h.header
      .class("flex flex-wrap items-start gap-x-6 gap-y-2 border-b px-4 py-3 text-sm")
      .children(
        // At least 16rem wide, so on a phone the output URLs and controls wrap below it.
        h.div.class("min-w-[min(100%,16rem)] flex-1").children(
          h.h1
            .class("font-mono font-medium")
            .children(
              h.span
                .class("max-lines-3")
                .children(
                  stack,
                  " ",
                  h.span.class("text-muted-foreground").children("/"),
                  " ",
                  stage,
                ),
            ),
          payload !== null &&
            h.p.class("mt-1 flex flex-wrap gap-x-3 text-xs text-muted-foreground").children(
              h.span.children(
                `${payload.resourceCount} ${payload.resourceCount === 1 ? "resource" : "resources"}`,
              ),
              typeCounts(payload).map(([name, count]) =>
                h.span.key(name).class("whitespace-nowrap").children(`${count} ${name}`),
              ),
            ),
          run !== null && RunLine(h, run),
        ),
        payload !== null &&
          payload.outputUrls.length > 0 &&
          h.ul
            .class("grid gap-0.5 text-xs")
            .attr("aria-label", "Output URLs")
            .children(
              payload.outputUrls.map((url) =>
                h.li
                  .key(url)
                  .class("flex min-w-0 items-center")
                  .children(
                    h.a
                      .attrs({ href: url, target: "_blank", rel: "noreferrer", title: url })
                      .class("inline-flex min-w-0 items-center gap-1 font-mono underline")
                      .children(
                        h.span.class("max-lines-3").children(new URL(url).host),
                        Icon(h, ExternalLink, "size-3 shrink-0"),
                      ),
                  ),
              ),
            ),
        h.div.class("flex items-center gap-1").children(
          LiveButton(h, live, SummaryBarMessage.ClickedLive()),
          ControlButton(h, "Refresh", SummaryBarMessage.ClickedRefresh())
            .class("disabled:opacity-50")
            .disabled(loading)
            .children(Icon(h, RefreshCw, loading ? "size-4 animate-spin" : "size-4")),
          ControlButton(h, theme, SummaryBarMessage.ClickedTheme()).children(
            Icon(h, dark ? Sun : Moon, "size-4"),
          ),
          signOut !== null &&
            h.a
              .attrs({ href: signOut, "aria-label": "Sign out", title: "Sign out" })
              .class("p-1.5 hover:bg-muted")
              .children(Icon(h, LogOut, "size-4")),
          h.props.stacksButton &&
            ControlButton(h, "Stacks", SummaryBarMessage.ClickedStacks()).children(
              Icon(h, PanelLeftOpen, "size-4"),
            ),
        ),
      );
  },
});

export const SummaryBar = SummaryBarNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(GetStage.layer, GetSession.layer).pipe(Layer.provide(DashboardApi.layerHttp)),
  ),
);
