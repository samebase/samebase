export type StackEntry =
  | { kind: "stack"; stack: string }
  | { kind: "group"; group: string; stacks: readonly string[] };

const prefixOf = (stack: string) => {
  const slash = stack.indexOf("/");
  return slash === -1 ? null : stack.slice(0, slash);
};

/**
The stacks in the order of the store, with the stacks that share the text before their first `/`
in one group. A group needs two or more stacks and takes the place of its first member.
*/
export function groupStacks(stacks: readonly string[]): StackEntry[] {
  const members = new Map<string, string[]>();
  for (const stack of stacks) {
    const group = prefixOf(stack);
    if (group !== null) {
      members.set(group, [...(members.get(group) ?? []), stack]);
    }
  }
  const entries: StackEntry[] = [];
  for (const stack of stacks) {
    const group = prefixOf(stack);
    const shared = group === null ? undefined : members.get(group);
    if (group === null || shared === undefined || shared.length < 2) {
      entries.push({ kind: "stack", stack });
    } else if (shared[0] === stack) {
      entries.push({ kind: "group", group, stacks: shared });
    }
  }
  return entries;
}
