// The stage: its name, the last run, each row that is not finished, output URLs, and Refresh, which
// shows how long ago the stage was read.
import { Component, Subscription, UiSchema } from "@effect/ui";
import { Html } from "@effect/ui/html";
import * as Clock from "effect/Clock";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { ExternalLink, PanelLeftOpen, RefreshCw } from "lucide";
import { isSettled } from "../../src/stack/StackDiagram.ts";
import type { RunMeta } from "../src/schema.ts";
import { DashboardApi } from "./DashboardApi.ts";
import { Icon } from "./Icon.ts";
import { GetStage } from "./queries.ts";

export const SummaryBarMessage = UiSchema.TaggedEnum({
  ClickedRefresh: {},
  ClickedStacks: {},
  Ticked: { now: Schema.Number },
});

export const SummaryBarEvents = UiSchema.TaggedEnum({
  RequestedRefresh: {},
  RequestedStacks: {},
});

const SummaryBarDef = Html.component({
  name: "SummaryBar",
  props: Schema.Struct({
    stack: Schema.String,
    stage: Schema.String,
    /** The time of the last answer for the stage. */
    readAt: Schema.NullOr(Schema.Number),
    /** The stage is being read because it was opened or refreshed. */
    reading: Schema.Boolean,
    /** The way to the stack list while it is closed on a desktop. A phone swipes to it. */
    stacksButton: Schema.Boolean,
  }),
  /** The time now, which a clock gives each second. */
  model: Schema.Struct({ now: Schema.NullOr(Schema.Number) }),
  message: SummaryBarMessage,
  events: SummaryBarEvents,
  queries: {
    stage: { query: GetStage, args: ({ props }) => ({ stack: props.stack, stage: props.stage }) },
  },
});

const ControlButton = <M>(h: Html.H<M>, label: string, message: M) =>
  h.button
    .attrs({ type: "button", "aria-label": label, title: label })
    .class("p-1.5 hover:bg-muted")
    .on("click", message);

const AGO = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

/** `ms` as "now", "3 seconds ago", "2 minutes ago" or "1 hour ago". */
const ago = (ms: number) => {
  const seconds = Math.max(0, Math.round(ms / 1000));
  return seconds < 60
    ? AGO.format(-seconds, "second")
    : seconds < 3600
      ? AGO.format(-Math.floor(seconds / 60), "minute")
      : AGO.format(-Math.floor(seconds / 3600), "hour");
};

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
  init: () => ({ now: null }),
  update: {
    Ticked: ($, { now }) => $.evolve({ now }),
    ClickedRefresh: ($) => $.emit(SummaryBarEvents.RequestedRefresh()),
    ClickedStacks: ($) => $.emit(SummaryBarEvents.RequestedStacks()),
  },
  subscriptions: () => [
    Subscription.make(
      "clock",
      Stream.tick("1 second").pipe(
        Stream.mapEffect(() => Clock.currentTimeMillis),
        Stream.map((now) => SummaryBarMessage.Ticked({ now })),
      ),
    ),
  ],
  view: (h, model) => {
    const { stack, stage, readAt, reading } = h.props;
    const result = h.queries.stage;
    const payload = AsyncResult.isSuccess(result) ? result.value : null;
    const run = payload?.run ?? null;
    const unfinished = (payload?.resources ?? []).filter(({ status }) => !isSettled(status));
    return h.header.class("flex items-start gap-4 border-b px-4 py-3 text-sm").children(
      // Refresh stays in the top right corner; the rest wraps beside it.
      h.div.class("flex min-w-0 flex-1 flex-wrap items-start gap-x-6 gap-y-2").children(
        // At least 16rem wide, so on a phone the output URLs wrap below it.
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
          run !== null && RunLine(h, run),
          unfinished.length > 0 &&
            h.ul
              .attr("aria-label", "Not finished")
              .class(
                "mt-1 flex flex-wrap gap-x-3 text-xs text-amber-700 [overflow-wrap:anywhere] dark:text-amber-300",
              )
              .children(
                unfinished.map(({ fqn, logicalId, status }) =>
                  h.li
                    .key(fqn)
                    .children(h.span.class("font-mono").children(logicalId), ` ${status}`),
                ),
              ),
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
      ),
      h.div.class("flex shrink-0 items-center gap-1").children(
        // As wide as its longest usual text, so the header does not move each second.
        h.button
          .attrs({ type: "button", title: "Refresh" })
          .class(
            "flex min-w-34 items-center gap-1.5 px-2 py-1 text-xs whitespace-nowrap text-muted-foreground tabular-nums hover:bg-muted disabled:opacity-50",
          )
          .disabled(reading)
          .on("click", SummaryBarMessage.ClickedRefresh())
          .children(
            Icon(h, RefreshCw, reading ? "size-3.5 animate-spin" : "size-3.5"),
            h.span.class("sr-only").children("Refresh, read "),
            readAt !== null &&
              h.time
                .attr("datetime", new Date(readAt).toISOString())
                .children(ago((model.now ?? readAt) - readAt)),
          ),
        h.props.stacksButton &&
          ControlButton(h, "Stacks", SummaryBarMessage.ClickedStacks()).children(
            Icon(h, PanelLeftOpen, "size-4"),
          ),
      ),
    );
  },
});

export const SummaryBar = SummaryBarNoDeps.pipe(
  Component.provide(GetStage.layer.pipe(Layer.provide(DashboardApi.layerHttp))),
);
