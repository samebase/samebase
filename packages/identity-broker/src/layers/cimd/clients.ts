// The cards that the CIMD layer writes, each in the command that writes it: the step before a
// fetch of a document, the card from a document, its removal, the block of a host, and the hosts
// that skip the sign-in page. The id is the one fact a card is computed from: its host gives the
// card's gate and budget, `cimd:host:<host>`, and its `confirm`.
import { Effect, Schema } from "effect";
import { spendBudget } from "../../rules/authRequests.ts";
import type { Step } from "../../rules/commands.ts";
import { UrlClientId } from "../../rules/tables.ts";
import { first, unique } from "../../store/Tx.ts";
import { skipPatternRefusal } from "../dnsName.ts";
import { hostMatches, readClientId } from "./policy.ts";
import { CimdTx } from "./tables.ts";

const Str = Schema.String;
const Strs = Schema.Array(Str);

/** A card that nobody signed in with is removed this long after its last good check. */
export const UNUSED_MS = 24 * 60 * 60 * 1000;

/** The broker-wide budgets of the layer: rows of `signInBudgets` under these keys. */
export const FETCH_BUDGET = "cimd:fetches";
export const NEW_CLIENT_BUDGET = "cimd:new-clients";

const HOST_KEY_PREFIX = "cimd:host:";
/** The gate and the sign-in budget of every card of `host`, and the key of its stop. */
export const hostKey = (host: string) => `${HOST_KEY_PREFIX}${host}`;

const Limits = Schema.Struct({
  rate: Schema.Finite,
  periodMs: Schema.Finite,
  capacity: Schema.Finite,
});

export const BeginArgs = Schema.Struct({
  clientId: UrlClientId,
  redirectUri: Str,
  /** The layer's connectors of now: a card with others is read again. */
  connectors: Strs,
  /** The layer's `skipSignInPage`, beside the rows of `skipSignInPageHosts`. */
  skipSignInPage: Strs,
  fetches: Limits,
});
export const BeginResult = Schema.Union([
  Schema.Struct({ next: Schema.Literals(["stopped", "fresh", "rate_limited"]) }),
  Schema.Struct({ next: Schema.Literal("fetch"), fetchStartedAt: Schema.Finite }),
]);

export const PutArgs = Schema.Struct({
  clientId: UrlClientId,
  /** The return address of the sign-in that read the document. */
  redirectUri: Str,
  fetchStartedAt: Schema.Finite,
  freshUntil: Schema.Finite,
  redirectUris: Strs,
  connectors: Strs,
  skipSignInPage: Strs,
  /** The most cards of one host at a time. */
  clientsPerHost: Schema.Finite,
  newClients: Limits,
});
export const PutResult = Schema.Literals([
  "inserted",
  "replaced",
  "older",
  "stopped",
  "rate_limited",
  "not_listed",
]);

export const RemoveArgs = Schema.Struct({ clientId: UrlClientId, fetchStartedAt: Schema.Finite });
export const RemoveResult = Schema.Struct({ removed: Schema.Boolean });

export const HostArgs = Schema.Struct({ host: Str });
export const HostResult = Schema.Struct({ changed: Schema.Boolean });

export const PatternArgs = Schema.Struct({ pattern: Str });

/** The host of an id that the policy takes. Any other id is a defect of the caller. */
const hostOf = (clientId: string) => {
  const id = readClientId(clientId);
  return id._tag === "ClientId"
    ? Effect.succeed(id.hostname)
    : Effect.die(new Error(`Not a client id of the CIMD layer: ${id.code}`));
};

const isStopped = Effect.fnUntraced(function* (host: string) {
  return (yield* first(yield* CimdTx, "stops", "by_key", [hostKey(host)])) !== undefined;
});

/** The card of `clientId`, which is a public card when there is one. */
const cardOf = Effect.fnUntraced(function* (clientId: string) {
  const row = yield* unique(yield* CimdTx, "clients", "by_client_id", [clientId]);
  if (row === undefined) {
    return undefined;
  }
  const { id, doc } = row;
  return doc.tokenEndpointAuthMethod === "none"
    ? // A card that no fetch of the layer wrote is older than any fetch, and never fresh.
      { id, doc, fetched: doc.cimd ?? { fetchStartedAt: 0, freshUntil: 0 } }
    : yield* Effect.die(new Error("A secret card has an https client id"));
});

const sameSet = (a: ReadonlyArray<string>, b: ReadonlyArray<string>) =>
  a.length === b.length && a.every((name) => b.includes(name));

/**
 * The patterns that can match `host`, as `hostMatches` reads them: the host itself, then `*.` and
 * each parent of two or more labels. For `a.b.x.com`: `a.b.x.com`, `*.b.x.com`, `*.x.com`.
 */
export const patternKeys = (host: string) => {
  const labels = host.split(".");
  return [host, ...labels.slice(1, -1).map((_, at) => `*.${labels.slice(at + 1).join(".")}`)];
};

/**
 * Whether a pattern of the layer's `skipSignInPage` or a row of `skipSignInPageHosts` matches `host`:
 * one point lookup for each key of the rows.
 */
const skipsPage = Effect.fnUntraced(function* (
  host: string,
  skipSignInPage: ReadonlyArray<string>,
) {
  if (hostMatches(skipSignInPage, host)) {
    return true;
  }
  const tx = yield* CimdTx;
  for (const pattern of patternKeys(host)) {
    if ((yield* first(tx, "skipSignInPageHosts", "by_pattern", [pattern])) !== undefined) {
      return true;
    }
  }
  return false;
});

/**
 * The step before a fetch: a blocked host stops here; a card that holds the request's return
 * address and the layer's connectors of now is used as it is when it is fresh, or when the
 * broker-wide fetch budget is empty; else the fetch takes a token of that budget, and its start is
 * the step clock. A stored card gets its `confirm` from `skipsPage` of now, so a change of either
 * list applies from the next sign-in on.
 */
export const begin = Effect.fnUntraced(function* (args: typeof BeginArgs.Type, step: Step) {
  const host = yield* hostOf(args.clientId);
  if (yield* isStopped(host)) {
    return { next: "stopped" as const };
  }
  const card = yield* cardOf(args.clientId);
  if (card !== undefined) {
    const confirm = !(yield* skipsPage(host, args.skipSignInPage));
    if (card.doc.confirm !== confirm) {
      yield* (yield* CimdTx).replace("clients", card.id, { ...card.doc, confirm });
    }
  }
  const usable =
    card !== undefined &&
    card.doc.redirectUris.includes(args.redirectUri) &&
    sameSet(card.doc.connectors, args.connectors);
  if (usable && card.fetched.freshUntil > step.now) {
    return { next: "fresh" as const };
  }
  if (!(yield* spendBudget(FETCH_BUDGET, step.now, args.fetches))) {
    return usable ? { next: "fresh" as const } : { next: "rate_limited" as const };
  }
  return { next: "fetch" as const, fetchStartedAt: step.now };
});

/** The cards of `host`, at most `limit`: each id of a host starts with `https://<host>/`. */
const hostCards = Effect.fnUntraced(function* (host: string, limit: number) {
  return yield* (yield* CimdTx).query("clients", "by_client_id", {
    eq: [],
    // `0` is the code unit after `/`.
    range: [
      { op: "gte", value: `https://${host}/` },
      { op: "lt", value: `https://${host}0` },
    ],
    order: "asc",
    limit,
  });
});

/**
 * The card from a document that the layer accepted. With no card of the id, and fewer than
 * `clientsPerHost` cards of its host, a token of the new-client budget makes one. A card is
 * replaced only by a fetch that started after the fetch that it holds: an older, slower fetch
 * changes nothing. A document that does not list the sign-in's
 * address still replaces a card, but makes none, and the answer is `not_listed`. The block and the
 * id are checked again here, so no other path writes a public card of a blocked host or of another
 * kind of id. A written card gets its `confirm` from `skipsPage` of now.
 */
export const put = Effect.fnUntraced(function* (args: typeof PutArgs.Type, step: Step) {
  const tx = yield* CimdTx;
  const host = yield* hostOf(args.clientId);
  if (yield* isStopped(host)) {
    return "stopped" as const;
  }
  const listed = args.redirectUris.includes(args.redirectUri);
  const cimd = { fetchStartedAt: args.fetchStartedAt, freshUntil: args.freshUntil };
  const card = yield* cardOf(args.clientId);
  if (card === undefined) {
    if (!listed) {
      return "not_listed" as const;
    }
    if ((yield* hostCards(host, args.clientsPerHost)).length >= args.clientsPerHost) {
      return "rate_limited" as const;
    }
    if (!(yield* spendBudget(NEW_CLIENT_BUDGET, step.now, args.newClients))) {
      return "rate_limited" as const;
    }
    yield* tx.insert("clients", {
      tokenEndpointAuthMethod: "none",
      clientId: args.clientId,
      secretHash: null,
      redirectUris: args.redirectUris,
      connectors: args.connectors,
      connections: [],
      gates: [hostKey(host)],
      confirm: !(yield* skipsPage(host, args.skipSignInPage)),
      budget: hostKey(host),
      ref: `cimd:${args.clientId}`,
      removeAt: step.now + UNUSED_MS,
      createdAt: step.now,
      cimd,
    });
    return "inserted" as const;
  }
  if (card.fetched.fetchStartedAt >= args.fetchStartedAt) {
    return listed ? ("older" as const) : ("not_listed" as const);
  }
  yield* tx.replace("clients", card.id, {
    ...card.doc,
    redirectUris: args.redirectUris,
    connectors: args.connectors,
    confirm: !(yield* skipsPage(host, args.skipSignInPage)),
    // The lease of a sign-in (`used` of src/rules/clients.ts) can be the later one.
    removeAt: Math.max(card.doc.removeAt ?? 0, step.now + UNUSED_MS),
    cimd,
  });
  return listed ? ("replaced" as const) : ("not_listed" as const);
});

/**
 * A fetch whose document is gone or refused deletes the card, when it started after the card's.
 * The sign-in budget of its host stays: the other cards of the host share it.
 */
export const remove = Effect.fnUntraced(function* (args: typeof RemoveArgs.Type) {
  const card = yield* cardOf(args.clientId);
  if (card === undefined || card.fetched.fetchStartedAt >= args.fetchStartedAt) {
    return { removed: false };
  }
  yield* (yield* CimdTx).delete("clients", card.id);
  return { removed: true };
});

/** Blocks every card of `host` at once (its gate), and every new one (`begin` and `put`). */
export const blockHost = Effect.fnUntraced(function* (args: typeof HostArgs.Type, step: Step) {
  const tx = yield* CimdTx;
  if ((yield* first(tx, "stops", "by_key", [hostKey(args.host)])) !== undefined) {
    return { changed: false };
  }
  yield* tx.insert("stops", { key: hostKey(args.host), at: step.now });
  return { changed: true };
});

/** The rows that one list reads: every stop of a host, every pattern, or every card of the layer. */
const MAX_LISTED_ROWS = 5_000;
const HOST_LIST_LIMIT = 200;
const CLIENT_LIST_LIMIT = 500;

/** Code-unit order, the same on every host. */
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** The rows of an index whose key starts with `prefix`, at most `MAX_LISTED_ROWS`. */
const startingWith = (prefix: `${string}:`) => ({
  eq: [],
  // `;` is the code unit after `:`.
  range: [
    { op: "gte" as const, value: prefix },
    { op: "lt" as const, value: `${prefix.slice(0, -1)};` },
  ],
  order: "asc" as const,
  limit: MAX_LISTED_ROWS,
});

/** The newest blocks of hosts; `limitReached` when the read or the list is full. */
export const hostBlocks = Effect.fnUntraced(function* () {
  const rows = yield* (yield* CimdTx).query("stops", "by_key", startingWith(HOST_KEY_PREFIX));
  const blocks = rows
    .map(({ doc }) => ({ host: doc.key.slice(HOST_KEY_PREFIX.length), createdAt: doc.at }))
    .sort((a, b) => b.createdAt - a.createdAt || compare(a.host, b.host));
  return {
    blocks: blocks.slice(0, HOST_LIST_LIMIT),
    limitReached: rows.length === MAX_LISTED_ROWS || blocks.length > HOST_LIST_LIMIT,
  };
});

/** The newest cards of the layer; `limitReached` when the read or the list is full. */
export const listClients = Effect.fnUntraced(function* () {
  const rows = yield* (yield* CimdTx).query("clients", "by_ref", startingWith("cimd:"));
  const clients = [];
  for (const { doc } of rows) {
    clients.push({
      clientId: doc.clientId,
      host: yield* hostOf(doc.clientId),
      createdAt: doc.createdAt,
      lastSignInAt: doc.lastSignInAt ?? null,
    });
  }
  clients.sort((a, b) => b.createdAt - a.createdAt || compare(a.clientId, b.clientId));
  return {
    clients: clients.slice(0, CLIENT_LIST_LIMIT),
    limitReached: rows.length === MAX_LISTED_ROWS || clients.length > CLIENT_LIST_LIMIT,
  };
});

/**
 * Adds a pattern of hosts whose cards skip the sign-in page. A pattern that `skipPatternRefusal`
 * refuses is a defect of the caller.
 */
export const skipSignInPage = Effect.fnUntraced(function* (
  args: typeof PatternArgs.Type,
  step: Step,
) {
  const refusal = skipPatternRefusal(args.pattern);
  if (refusal !== undefined) {
    return yield* Effect.die(
      new Error(`A pattern that skips the sign-in page: "${args.pattern}" ${refusal}`),
    );
  }
  const tx = yield* CimdTx;
  if ((yield* first(tx, "skipSignInPageHosts", "by_pattern", [args.pattern])) !== undefined) {
    return { changed: false };
  }
  yield* tx.insert("skipSignInPageHosts", { pattern: args.pattern, at: step.now });
  return { changed: true };
});

/** Removes a pattern: its hosts see the sign-in page again. */
export const showSignInPage = Effect.fnUntraced(function* (args: typeof PatternArgs.Type) {
  const tx = yield* CimdTx;
  const row = yield* first(tx, "skipSignInPageHosts", "by_pattern", [args.pattern]);
  if (row === undefined) {
    return { changed: false };
  }
  yield* tx.delete("skipSignInPageHosts", row.id);
  return { changed: true };
});

/** The newest patterns that skip the sign-in page; `limitReached` when the read or the list is full. */
export const skipSignInPageHosts = Effect.fnUntraced(function* () {
  const rows = yield* (yield* CimdTx).query("skipSignInPageHosts", "by_pattern", {
    eq: [],
    order: "asc",
    limit: MAX_LISTED_ROWS,
  });
  const hosts = rows
    .map(({ doc }) => ({ pattern: doc.pattern, createdAt: doc.at }))
    .sort((a, b) => b.createdAt - a.createdAt || compare(a.pattern, b.pattern));
  return {
    hosts: hosts.slice(0, HOST_LIST_LIMIT),
    limitReached: rows.length === MAX_LISTED_ROWS || hosts.length > HOST_LIST_LIMIT,
  };
});

/** Removes the block of `host`. */
export const unblockHost = Effect.fnUntraced(function* (args: typeof HostArgs.Type) {
  const tx = yield* CimdTx;
  const row = yield* first(tx, "stops", "by_key", [hostKey(args.host)]);
  if (row === undefined) {
    return { changed: false };
  }
  yield* tx.delete("stops", row.id);
  return { changed: true };
});
