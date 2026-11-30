import { describe, expect, it } from "vite-plus/test";
import { groupStacks } from "../ui/stackGroups.ts";

describe("the groups of the stack list", () => {
  it("groups the stacks that share the text before the first slash", () => {
    expect(groupStacks(["samebase/scout", "samebase/samebase/apps/samebase"])).toEqual([
      {
        kind: "group",
        group: "samebase",
        stacks: ["samebase/scout", "samebase/samebase/apps/samebase"],
      },
    ]);
  });

  it("keeps a stack without a slash, or alone with its prefix, at the top level", () => {
    expect(groupStacks(["alchemy-dashboard", "nicu-chiciuc/ski-monster"])).toEqual([
      { kind: "stack", stack: "alchemy-dashboard" },
      { kind: "stack", stack: "nicu-chiciuc/ski-monster" },
    ]);
  });

  it("keeps the order of the store, with a group in the place of its first member", () => {
    expect(groupStacks(["b/one", "solo", "a/x", "b/two", "a/y"])).toEqual([
      { kind: "group", group: "b", stacks: ["b/one", "b/two"] },
      { kind: "stack", stack: "solo" },
      { kind: "group", group: "a", stacks: ["a/x", "a/y"] },
    ]);
  });
});
