import { HtmlLocator, HtmlScene } from "@effect/ui/html/testing";
import { Locator, Story } from "@effect/ui/testing";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { ApiError } from "./DashboardApi.ts";
import { StackList, StackListEvents, StackListMessage } from "./StackList.ts";

const stacks = ["acme/fleet", "acme/web", "empty", "tools/nightly"];
const props = { selection: null, folded: [], diagramButton: false };

describe("StackList", () => {
  it.effect("opens the first stack on start and picks its first stage", () =>
    Effect.gen(function* () {
      const s = yield* Story.make(StackList, props);
      s.loaded("stacks", { stacks });
      assert.deepStrictEqual(s.model.expanded, ["acme/fleet"]);
      s.loaded(
        "stages",
        { stack: "acme/fleet" },
        { stack: "acme/fleet", stages: ["prod", "dev"] },
      ).emitted(StackListEvents.Picked({ stack: "acme/fleet", stage: "prod" }));
    }),
  );

  it.effect("opens the stack of the address and keeps its stage", () =>
    Effect.gen(function* () {
      const s = yield* Story.make(StackList, {
        ...props,
        selection: { stack: "acme/web", stage: "dev" },
      });
      s.loaded("stacks", { stacks }).loaded(
        "stages",
        { stack: "acme/web" },
        { stack: "acme/web", stages: ["prod", "dev"] },
      );
      assert.deepStrictEqual(s.model.expanded, ["acme/web"]);
      assert.deepStrictEqual(s.current.emitted, []);
    }),
  );

  it.effect("asks to fold a group, and a failed stack picks nothing", () =>
    Effect.gen(function* () {
      const s = yield* Story.make(StackList, { ...props, folded: ["tools"] });
      s.loaded("stacks", { stacks })
        .loadFailed(
          "stages",
          { stack: "acme/fleet" },
          new ApiError({ message: "The state store request failed" }),
        )
        .send(StackListMessage.ClickedGroup({ group: "acme" }))
        .emitted(StackListEvents.RequestedFolds({ groups: ["tools", "acme"] }));
      assert.deepStrictEqual(s.current.emitted, []);
    }),
  );

  it.effect(
    "groups by the text before the first slash, folds a group, and filters by full name",
    () =>
      Effect.gen(function* () {
        const filter = HtmlLocator.role("searchbox", { name: "Filter stacks" });
        const s = yield* HtmlScene.make(StackList, {
          ...props,
          selection: { stack: "empty", stage: "x" },
          folded: ["acme"],
        });
        s.loaded("stacks", { stacks })
          .loaded("stages", { stack: "empty" }, { stack: "empty", stages: ["x"] })
          .expect(HtmlLocator.role("button", { name: "acme" }))
          .toExist()
          .expect(Locator.text("web"))
          .toBeAbsent()
          .expect(HtmlLocator.role("button", { name: "tools/nightly" }))
          .toExist()
          // A filter opens the folded groups that it matches.
          .type(filter, "acme/w")
          .expect(Locator.text("web"))
          .toExist()
          .expect(Locator.text("empty"))
          .toBeAbsent()
          .type(filter, "nothing")
          .expect(Locator.text("No stack matches"))
          .toExist();
      }),
  );

  it.effect("shows a group of the second level with the rest of each name, and folds it", () =>
    Effect.gen(function* () {
      const tree = { stacks: ["acme/platform/api", "acme/platform/apps/docs", "acme/web"] };
      const s = yield* HtmlScene.make(StackList, {
        ...props,
        selection: { stack: "acme/web", stage: "x" },
      });
      s.loaded("stacks", tree)
        .loaded("stages", { stack: "acme/web" }, { stack: "acme/web", stages: ["x"] })
        .expect(HtmlLocator.role("button", { name: "apps/docs" }))
        .toExist()
        .click(HtmlLocator.role("button", { name: "platform" }))
        .emitted(StackListEvents.RequestedFolds({ groups: ["acme/platform"] }));

      const folded = yield* HtmlScene.make(StackList, {
        ...props,
        selection: { stack: "acme/web", stage: "x" },
        folded: ["acme/platform"],
      });
      folded
        .loaded("stacks", tree)
        .loaded("stages", { stack: "acme/web" }, { stack: "acme/web", stages: ["x"] })
        .expect(Locator.text("apps/docs"))
        .toBeAbsent()
        .expect(HtmlLocator.role("button", { name: "web" }))
        .toExist();
    }),
  );
});
