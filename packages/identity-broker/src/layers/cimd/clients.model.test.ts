// The stored state of the CIMD layer as a machine (README "The CIMD layer", design C.2 to C.4).
// Facts:
//   clock               now, moves only forward
//   block of a host     set by a block, cleared by an unblock
//   card of a client    return addresses, start of the read it holds, freshUntil, removal; or none
//   reads in progress   client, start, return address; several of one client, ending in any order
//   fetch budget        a bucket of fetchesPerMinute tokens that refills fetchesPerMinute each minute
//   new-client budget   a bucket of newClientsPerHour tokens that refills newClientsPerHour each hour
//   cards of a host     at most clientsPerHost at a time
//   sign-in budget      the row of a host's key, shared by its cards
//   sign-ins            pending, at the provider, or finished
//   sign-in page hosts  the patterns whose hosts skip the sign-in page
// Events (store commands):
//   a read starts       cimd.begin: "stopped", "fresh" (a sign-in starts at once), "fetch" (a read),
//                       "rate_limited"
//   a read ends, good   cimd.put; its sign-in starts when the document lists the read's address
//   a read ends, gone   cimd.remove: the file answers 404, or the reader or the policy refuses it
//   a read ends, short  nothing: no answer, 429 or 5xx, and the card stays
//   block, unblock      cimd.blockHost, cimd.unblockHost
//   skip, show          cimd.skipSignInPage, cimd.showSignInPage
//   time passes         the step clock moves on
//   the cleanup runs    lifecycle.cleanup
//   a person continues  authRequests.startUpstream
//   a person finishes   authRequests.claimUpstream, complete and exchangeCode
import fc from "fast-check";
import { describe, expect, test } from "vite-plus/test";
import { makeMemoryStore } from "../../hosts/memory.ts";
import { rowsOf } from "../../rules/testing.ts";
import { hostMatches } from "./policy.ts";

const T0 = 1_700_000_000_000;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** README: an unused card goes 24 hours after its last good read; a used one stays 14 days. */
const UNUSED_MS = DAY;
const USED_MS = 14 * DAY;
const REQUEST_MS = 10 * MINUTE;

// `a.example.co` starts with the same text as `a.example.com`, and is another host.
const CLIENTS = [
  { id: "https://a.example.com/one.json", host: "a.example.com" },
  { id: "https://a.example.com/two.json", host: "a.example.com" },
  { id: "https://a.example.com/three.json", host: "a.example.com" },
  { id: "https://a.example.co/c.json", host: "a.example.co" },
  { id: "https://b.example.com/c.json", host: "b.example.com" },
] as const;
const HOSTS = ["a.example.com", "a.example.co", "b.example.com"] as const;
/** `*.example.com` matches two of the hosts, and not `a.example.co`. */
const PATTERNS = ["a.example.com", "*.example.com", "a.example.co"] as const;
const PATHS = ["/cb1", "/cb2"] as const;
/** The return addresses of each document a read can find, as paths on the client's origin. */
const DOCUMENTS = [["/cb1"], ["/cb2"], ["/cb1", "/cb2"]] as const;
const FRESH_MS = [0, MINUTE, HOUR, DAY] as const;
const TICKS = [1, 1, 1_000, 30_000, MINUTE, 10 * MINUTE, HOUR, DAY, USED_MS] as const;
/** Small limits, so that a story reaches them: fetchesPerMinute 4, newClientsPerHour 2. */
const FETCHES = { rate: 4, periodMs: MINUTE, capacity: 4 };
const NEW_CLIENTS = { rate: 2, periodMs: HOUR, capacity: 2 };
const CLIENTS_PER_HOST = 2;
const BROKER = { configured: ["g"], liveGates: [] };

type Event =
  | { kind: "readStart"; client: number; path: number }
  | { kind: "readGood"; read: number; document: number; freshMs: number }
  | { kind: "readGone"; read: number }
  | { kind: "readShort"; read: number }
  | { kind: "block"; host: number }
  | { kind: "unblock"; host: number }
  | { kind: "skip"; pattern: number }
  | { kind: "show"; pattern: number }
  | { kind: "tick"; ms: number }
  | { kind: "cleanup" }
  | { kind: "continue"; signIn: number }
  | { kind: "finish"; signIn: number };

const event: fc.Arbitrary<Event> = fc.oneof(
  {
    weight: 6,
    arbitrary: fc.record({
      kind: fc.constant("readStart" as const),
      client: fc.oneof(
        { weight: 4, arbitrary: fc.constant(0) },
        fc.nat({ max: CLIENTS.length - 1 }),
      ),
      path: fc.nat({ max: PATHS.length - 1 }),
    }),
  },
  {
    weight: 4,
    arbitrary: fc.record({
      kind: fc.constant("readGood" as const),
      read: fc.nat({ max: 7 }),
      document: fc.nat({ max: DOCUMENTS.length - 1 }),
      freshMs: fc.constantFrom(...FRESH_MS),
    }),
  },
  {
    weight: 2,
    arbitrary: fc.record({ kind: fc.constant("readGone" as const), read: fc.nat({ max: 7 }) }),
  },
  {
    weight: 1,
    arbitrary: fc.record({ kind: fc.constant("readShort" as const), read: fc.nat({ max: 7 }) }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      kind: fc.constant("block" as const),
      host: fc.nat({ max: HOSTS.length - 1 }),
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      kind: fc.constant("unblock" as const),
      host: fc.nat({ max: HOSTS.length - 1 }),
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      kind: fc.constant("skip" as const),
      pattern: fc.nat({ max: PATTERNS.length - 1 }),
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      kind: fc.constant("show" as const),
      pattern: fc.nat({ max: PATTERNS.length - 1 }),
    }),
  },
  {
    weight: 4,
    arbitrary: fc.record({ kind: fc.constant("tick" as const), ms: fc.constantFrom(...TICKS) }),
  },
  { weight: 1, arbitrary: fc.constant({ kind: "cleanup" as const }) },
  {
    weight: 2,
    arbitrary: fc.record({ kind: fc.constant("continue" as const), signIn: fc.nat({ max: 7 }) }),
  },
  {
    weight: 2,
    arbitrary: fc.record({ kind: fc.constant("finish" as const), signIn: fc.nat({ max: 7 }) }),
  },
);

/** A good read that the store took (inserted, replaced, or older), as the model knows it. */
type StoredRead = { start: number; redirectUris: ReadonlyArray<string>; freshUntil: number };
/** `skips`: each answer of "the host skips the page" from the read's begin to now. */
type Read = { client: number; start: number; redirectUri: string; skips: Set<boolean> };
type SignIn = {
  requestId: string;
  client: number;
  redirectUri: string;
  step: "pending" | "upstream" | "done";
};
/** What the model knows of one client, from the events alone. */
type ClientModel = {
  /** The good reads that the store took since the card last appeared; none: no card. */
  stored: StoredRead[];
  /** The read that the card holds: design C.2 step 6 replaces it only by a read that started after it. */
  card: StoredRead | undefined;
  lastGoodAt: number;
  lastSignInAt: number | undefined;
  /** The ended reads that found the file gone. */
  gone: number[];
};

const latestStart = (reads: ReadonlyArray<StoredRead>) =>
  Math.max(...reads.map((read) => read.start));
const emptyModel = (): ClientModel => ({
  stored: [],
  card: undefined,
  lastGoodAt: 0,
  lastSignInAt: undefined,
  gone: [],
});

/** The token-bucket rule of a budget: in any span [a, b], at most capacity + rate * (b - a) / period spends. */
function expectBucket(times: ReadonlyArray<number>, limits: typeof FETCHES) {
  for (let i = 0; i < times.length; i += 1) {
    for (let j = i; j < times.length; j += 1) {
      const span = (times[j] ?? 0) - (times[i] ?? 0);
      expect(j - i + 1).toBeLessThanOrEqual(
        limits.capacity + (limits.rate * span) / limits.periodMs,
      );
    }
  }
}

/**
 * Plays `events` on the memory store and checks the rules after each one. `strict` adds the rule
 * that the store does not keep: after a later read found the file gone, an earlier read never
 * stores the card, and no new sign-in starts until a later good read.
 */
function play(events: ReadonlyArray<Event>, strict = false) {
  const t = makeMemoryStore({ now: T0 });
  let now = T0;
  const blocked = new Set<string>();
  const patterns = new Set<string>();
  const reads: Read[] = [];
  const signIns: SignIn[] = [];
  const fetchStarts: number[] = [];
  const inserts: number[] = [];
  const clients = CLIENTS.map(emptyModel);
  const uriOf = (client: number, path: string) =>
    `${new URL(CLIENTS[client]?.id ?? "").origin}${path}`;
  const hostOf = (client: number) => CLIENTS[client]?.host ?? "";
  const model = (client: number) => clients[client] ?? emptyModel();
  /** The rule of `hosts`: the design takes it for the patterns of the sign-in page. */
  const skips = (client: number) => hostMatches([...patterns], hostOf(client));
  const cardRow = (client: number) =>
    rowsOf(t, "clients", "by_client_id").find((row) => row.clientId === CLIENTS[client]?.id);

  /** No read of `client` that started after the read of its card found the file gone. */
  const laterGoodRead = (client: number) => {
    const { gone, card } = model(client);
    return card !== undefined && gone.every((start) => start <= card.start);
  };

  const onCard = (client: number, redirectUri: string) =>
    model(client).card?.redirectUris.includes(redirectUri) === true;

  /** The model's cards of `host`. */
  const cardsOf = (host: string) =>
    clients.filter((client, index) => hostOf(index) === host && client.card !== undefined).length;

  /** The stored row of a budget key, if any. */
  const budgetRow = (key: string) =>
    rowsOf(t, "signInBudgets", "by_key").find((row) => row.key === key);

  /** No read could start in the last minute: the fetch bucket is empty only then. */
  const fetchesSpent = () => now - (fetchStarts.at(-1) ?? -Infinity) < FETCHES.periodMs;

  /**
   * `skipped`: each answer of "the host skips the page" from the sign-in's begin to now. A sign-in
   * with no page had a matching pattern at some moment of it, and one with the page had none.
   */
  const startSignIn = (client: number, redirectUri: string, skipped: ReadonlySet<boolean>) => {
    const requestId = `r${signIns.length}`;
    const created = t.run("authRequests.create", {
      requestId,
      clientId: CLIENTS[client]?.id ?? "",
      redirectUri,
      scope: "openid",
      codeChallenge: "challenge",
      requested: [],
      ...BROKER,
      freshLogin: false,
      txnCookieHash: `cookie-${requestId}`,
      createdAt: now,
      expiresAt: now + REQUEST_MS,
    });
    if (blocked.has(hostOf(client)) || !onCard(client, redirectUri)) {
      expect(created.ok).toBe(false);
    }
    if (created.ok) {
      expect(skipped.has(!created.confirm)).toBe(true);
      signIns.push({ requestId, client, redirectUri, step: "pending" });
    }
  };

  const takeRead = (index: number) => {
    const at = index % Math.max(1, reads.length);
    return reads.splice(at, 1)[0];
  };

  // oxlint-disable-next-line complexity -- one case per event of the machine, each with its checks.
  const apply = (e: Event) => {
    switch (e.kind) {
      case "readStart": {
        const redirectUri = uriOf(e.client, PATHS[e.path] ?? "");
        const { card, gone } = model(e.client);
        const begun = t.run("cimd.begin", {
          clientId: CLIENTS[e.client]?.id ?? "",
          redirectUri,
          connectors: ["g"],
          skipSignInPage: [],
          fetches: FETCHES,
        });
        if (blocked.has(hostOf(e.client))) {
          expect(begun.next).toBe("stopped");
          return;
        }
        expect(begun.next).not.toBe("stopped");
        // A stored card gets its `confirm` from the patterns of now, on each answer.
        if (card !== undefined) {
          expect(cardRow(e.client)?.confirm).toBe(!skips(e.client));
        }
        // README: a card that holds the address is used while its file is fresh, and when no read
        // can start (the fetch budget is empty); else the file is read. With no such card and no
        // read possible, the answer is 429.
        const holds = card !== undefined && card.redirectUris.includes(redirectUri);
        const fresh = holds && card.freshUntil > now;
        if (fresh) {
          expect(begun.next).toBe("fresh");
        }
        if (!holds) {
          expect(begun.next).not.toBe("fresh");
        }
        if (holds) {
          expect(begun.next).not.toBe("rate_limited");
        }
        // A bucket of N each minute always has a token after a minute with no read.
        if (begun.next === "rate_limited" || (begun.next === "fresh" && !fresh)) {
          expect(fetchesSpent()).toBe(true);
        }
        if (begun.next === "fetch") {
          reads.push({
            client: e.client,
            start: begun.fetchStartedAt,
            redirectUri,
            skips: new Set([skips(e.client)]),
          });
          fetchStarts.push(now);
        }
        if (begun.next === "fresh") {
          if (strict) {
            expect(laterGoodRead(e.client)).toBe(true);
          }
          // The bounded promise: a card that an earlier read stored again gives sign-ins only while
          // that read is fresh, or while no read can start.
          if (card !== undefined && gone.some((start) => start > card.start)) {
            expect(now < card.freshUntil || fetchesSpent()).toBe(true);
          }
          startSignIn(e.client, redirectUri, new Set([skips(e.client)]));
        }
        return;
      }
      case "readGood": {
        const read = takeRead(e.read);
        if (read === undefined) {
          return;
        }
        const redirectUris = (DOCUMENTS[e.document] ?? [])
          .map((path) => uriOf(read.client, path))
          .sort();
        const client = model(read.client);
        const { card } = client;
        const newClientsBefore = budgetRow("cimd:new-clients");
        const hostFull = cardsOf(hostOf(read.client)) >= CLIENTS_PER_HOST;
        const put = t.run("cimd.put", {
          clientId: CLIENTS[read.client]?.id ?? "",
          redirectUri: read.redirectUri,
          fetchStartedAt: read.start,
          freshUntil: now + e.freshMs,
          redirectUris,
          connectors: ["g"],
          skipSignInPage: [],
          clientsPerHost: CLIENTS_PER_HOST,
          newClients: NEW_CLIENTS,
        });
        expect(put === "stopped").toBe(blocked.has(hostOf(read.client)));
        if (put === "stopped") {
          return;
        }
        if (!redirectUris.includes(read.redirectUri)) {
          // An address that the document does not list makes no card, and a later read still replaces one.
          expect(put).toBe("not_listed");
          if (card === undefined) {
            return;
          }
          const stored = { start: read.start, redirectUris, freshUntil: now + e.freshMs };
          client.stored.push(stored);
          if (read.start > card.start) {
            client.card = stored;
            client.lastGoodAt = now;
          }
          // The resolver refuses; a sign-in that tried anyway with an address off the card would not start.
          if (!onCard(read.client, read.redirectUri)) {
            startSignIn(read.client, read.redirectUri, read.skips);
          }
          return;
        }
        expect(put === "inserted" || put === "rate_limited").toBe(card === undefined);
        if (card === undefined && hostFull) {
          // A host with clientsPerHost cards gets no new one, and spends no new-client token.
          expect(put).toBe("rate_limited");
          expect(budgetRow("cimd:new-clients")).toEqual(newClientsBefore);
        }
        if (put === "rate_limited") {
          // A bucket of N each hour always has a token after an hour with no new client.
          expect(hostFull || now - (inserts.at(-1) ?? -Infinity) < NEW_CLIENTS.periodMs).toBe(true);
          return;
        }
        if (card !== undefined) {
          expect(put).toBe(read.start > card.start ? "replaced" : "older");
        }
        if (strict && put === "inserted") {
          expect(client.gone.every((start) => start <= read.start)).toBe(true);
        }
        const stored = { start: read.start, redirectUris, freshUntil: now + e.freshMs };
        if (put === "inserted") {
          inserts.push(now);
          client.stored = [stored];
          client.card = stored;
          client.lastGoodAt = now;
          client.lastSignInAt = undefined;
        } else {
          client.stored.push(stored);
        }
        if (put === "replaced") {
          client.card = stored;
          client.lastGoodAt = now;
        }
        // A written card gets its `confirm` from the patterns of now; `older` keeps the card.
        if (put !== "older") {
          expect(cardRow(read.client)?.confirm).toBe(!skips(read.client));
        }
        startSignIn(read.client, read.redirectUri, read.skips);
        return;
      }
      case "readGone": {
        const read = takeRead(e.read);
        if (read === undefined) {
          return;
        }
        const client = model(read.client);
        const hostBudget = `cimd:host:${hostOf(read.client)}`;
        const budgetBefore = budgetRow(hostBudget);
        const { removed } = t.run("cimd.remove", {
          clientId: CLIENTS[read.client]?.id ?? "",
          fetchStartedAt: read.start,
        });
        // Design C.2 step 7: the card goes when this read started after the read that the card holds.
        expect(removed).toBe(client.card !== undefined && read.start > client.card.start);
        // The sign-in budget of the host stays: a removed card does not refill it.
        expect(budgetRow(hostBudget)).toEqual(budgetBefore);
        if (removed) {
          client.stored = [];
          client.card = undefined;
        }
        client.gone.push(read.start);
        return;
      }
      case "readShort":
        takeRead(e.read);
        return;
      case "block":
        t.run("cimd.blockHost", { host: HOSTS[e.host] ?? "" });
        blocked.add(HOSTS[e.host] ?? "");
        return;
      case "unblock":
        t.run("cimd.unblockHost", { host: HOSTS[e.host] ?? "" });
        blocked.delete(HOSTS[e.host] ?? "");
        return;
      case "skip":
      case "show": {
        const pattern = PATTERNS[e.pattern] ?? "";
        const changed = e.kind === "skip" ? !patterns.has(pattern) : patterns.has(pattern);
        const command = e.kind === "skip" ? "cimd.skipSignInPage" : "cimd.showSignInPage";
        // Idempotent: one row for each pattern at most.
        expect(t.run(command, { pattern })).toEqual({ changed });
        if (e.kind === "skip") {
          patterns.add(pattern);
        } else {
          patterns.delete(pattern);
        }
        expect(rowsOf(t, "skipSignInPageHosts", "by_pattern")).toHaveLength(patterns.size);
        for (const read of reads) {
          read.skips.add(skips(read.client));
        }
        return;
      }
      case "tick":
        now += e.ms;
        t.setNow(now);
        return;
      case "cleanup": {
        t.run("lifecycle.cleanup", { now });
        const present = new Set(rowsOf(t, "clients", "by_client_id").map((row) => row.clientId));
        clients.forEach((client, index) => {
          if (client.card === undefined) {
            return;
          }
          const removeAt = Math.max(
            client.lastGoodAt + UNUSED_MS,
            client.lastSignInAt === undefined ? -Infinity : client.lastSignInAt + USED_MS,
          );
          expect(present.has(CLIENTS[index]?.id ?? "")).toBe(removeAt >= now);
          if (removeAt < now) {
            client.stored = [];
            client.card = undefined;
          }
        });
        return;
      }
      case "continue": {
        const open = signIns.filter((s) => s.step !== "done");
        const signIn = open[e.signIn % Math.max(1, open.length)];
        if (signIn === undefined) {
          return;
        }
        const started = t.run("authRequests.startUpstream", {
          requestId: signIn.requestId,
          connector: "g",
          upstreamStateHash: `state-${signIn.requestId}`,
          upstreamCodeVerifier: "verifier",
          ...BROKER,
          now,
        });
        // A sign-in goes on only while the card holds its address.
        if (blocked.has(hostOf(signIn.client)) || !onCard(signIn.client, signIn.redirectUri)) {
          expect(started.ok).toBe(false);
        }
        if (started.ok) {
          signIn.step = "upstream";
        }
        return;
      }
      case "finish": {
        const waiting = signIns.filter((s) => s.step === "upstream");
        const signIn = waiting[e.signIn % Math.max(1, waiting.length)];
        if (signIn === undefined) {
          return;
        }
        signIn.step = "done";
        const isBlocked = blocked.has(hostOf(signIn.client));
        const claimed = t.run("authRequests.claimUpstream", {
          upstreamStateHash: `state-${signIn.requestId}`,
          connector: "g",
          txnCookieHashes: [`cookie-${signIn.requestId}`],
          ...BROKER,
          now,
        });
        if (isBlocked || !onCard(signIn.client, signIn.redirectUri)) {
          expect(claimed.status).not.toBe("claimed");
        }
        if (claimed.status !== "claimed") {
          return;
        }
        const codeHash = `code-${signIn.requestId}`;
        const completed = t.run("authRequests.complete", {
          requestId: signIn.requestId,
          identity: { connector: "g", upstreamId: "person" },
          authTime: now,
          codeHash,
          codeExpiresAt: now + MINUTE,
          ...BROKER,
          now,
        });
        if (!completed.ok) {
          return;
        }
        const exchanged = t.run("authRequests.exchangeCode", {
          clientId: CLIENTS[signIn.client]?.id ?? "",
          authentication: { method: "none" },
          codeHash,
          redirectUri: signIn.redirectUri,
          codeChallengeOfVerifier: "challenge",
          ...BROKER,
          now,
        });
        if (exchanged.ok) {
          model(signIn.client).lastSignInAt = now;
        }
        return;
      }
      default:
        return e satisfies never;
    }
  };

  for (const e of events) {
    apply(e);
    const rows = rowsOf(t, "clients", "by_client_id");
    // A stored client: https return addresses on the origin of its id, no secret, no integration.
    for (const row of rows) {
      expect(row.tokenEndpointAuthMethod).toBe("none");
      expect(row.secretHash).toBeNull();
      expect(row.connections).toEqual([]);
      for (const uri of row.redirectUris) {
        expect(new URL(uri).protocol).toBe("https:");
        expect(new URL(uri).origin).toBe(new URL(row.clientId).origin);
      }
    }
    // The card holds the document of the stored read that started last, in any order of the ends.
    clients.forEach((client, index) => {
      const row = rows.find((r) => r.clientId === CLIENTS[index]?.id);
      expect(row !== undefined).toBe(client.card !== undefined);
      if (row === undefined || client.card === undefined) {
        return;
      }
      expect(row.cimd?.fetchStartedAt).toBe(latestStart(client.stored));
      expect(row.redirectUris).toEqual(client.card.redirectUris);
      expect(row.cimd?.freshUntil).toBe(client.card.freshUntil);
    });
    expectBucket(fetchStarts, FETCHES);
    expectBucket(inserts, NEW_CLIENTS);
    for (const host of HOSTS) {
      expect(cardsOf(host)).toBeLessThanOrEqual(CLIENTS_PER_HOST);
    }
  }
}

const stories = fc.array(event, { minLength: 1, maxLength: 40, size: "max" });

describe("the stored state of the CIMD layer", () => {
  test("blocks, the sign-in page of each sign-in from the patterns between its begin and its start, card shape, the later read wins, freshness, a held card when no read can start, the two budgets as token buckets, the cards of a host, the host's budget after a removal, and the card's lifetime hold after every event", () => {
    fc.assert(
      fc.property(stories, (events) => {
        play(events);
      }),
      { numRuns: 600, seed: 4_0207 },
    );
  }, 120_000);

  test("the model finds the known limit: an earlier read stores the card again after a later read found the file gone", () => {
    const result = fc.check(
      fc.property(stories, (events) => {
        play(events, true);
      }),
      { numRuns: 300, seed: 4_0208 },
    );
    expect(result.failed).toBe(true);
  }, 120_000);
});
