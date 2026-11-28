// The patterns of the CIMD layer's two lists, README "The CIMD layer": which patterns each list
// takes, what a pattern matches, and when a pattern of `skipSignInPage` is inside `hosts`.
import fc from "fast-check";
import { Schema } from "effect";
import { describe, expect, test } from "vite-plus/test";
import { SignInPageHostChange } from "../../moderation/api.ts";
import { covers, hostMatches } from "./policy.ts";
import { clientIdMetadataDocuments } from "./registration.ts";

const takenByHosts = (pattern: string) => {
  try {
    clientIdMetadataDocuments({ hosts: [pattern] });
    return "yes";
  } catch {
    return "no";
  }
};

const takenBySkip = (pattern: string) => {
  try {
    clientIdMetadataDocuments({ hosts: "any", skipSignInPage: [pattern] });
    return "yes";
  } catch {
    return "no";
  }
};

const takenByModeration = (pattern: string) =>
  Schema.is(SignInPageHostChange)({ pattern, skip: true }) ? "yes" : "no";

describe("the patterns that each list takes", () => {
  // pattern                 hosts   skipSignInPage and the moderation list
  test.each([
    ["domain.com", "yes", "yes"],
    ["*.domain.com", "yes", "yes"],
    ["*domain.com", "no", "no"],
    ["*.com", "yes", "no"],
    ["*", "no", "no"],
    ["*.", "no", "no"],
    ["com", "no", "no"],
    ["a.*.com", "no", "no"],
    ["*.*.domain.com", "no", "no"],
    [".domain.com", "no", "no"],
    ["domain.com.", "no", "no"],
    ["Domain.com", "no", "no"],
    ["https://domain.com", "no", "no"],
    ["domain.com:8443", "no", "no"],
    ["domain.com/path", "no", "no"],
    ["domain.com,evil.com", "no", "no"],
    [" domain.com", "no", "no"],
    ["domain.com\n", "no", "no"],
    ["", "no", "no"],
    ["1.2.3.4", "no", "no"],
    ["localhost", "no", "no"],
    ["*.localhost", "no", "no"],
    ["münchen.de", "no", "no"],
    ["xn--mnchen-3ya.de", "yes", "yes"],
    ["*.co.uk", "yes", "no"],
    ["*.md", "yes", "no"],
    ["*.workers.dev", "yes", "no"],
    ["*.github.io", "yes", "no"],
    ["*.chatgpt.site", "yes", "no"],
    ["*.domain.co.uk", "yes", "yes"],
    ["*.me.workers.dev", "yes", "yes"],
    ["workers.dev", "yes", "yes"],
    // Names that the Public Suffix List cannot read.
    ["*.a-", "yes", "no"],
    [`*.${"a".repeat(64)}.com`, "yes", "no"],
    // 255 characters.
    [`${"a.".repeat(126)}com`, "yes", "no"],
  ])("%j: hosts %s, skip %s", (pattern, hosts, skip) => {
    expect([takenByHosts(pattern), takenBySkip(pattern), takenByModeration(pattern)]).toEqual([
      hosts,
      skip,
      skip,
    ]);
  });
});

describe("the hosts that a pattern matches", () => {
  // pattern          host                    matches
  test.each([
    ["domain.com", "domain.com", true],
    ["domain.com", "a.domain.com", false],
    ["domain.com", "xdomain.com", false],
    ["*.domain.com", "a.domain.com", true],
    ["*.domain.com", "a.b.domain.com", true],
    ["*.domain.com", "domain.com", false],
    ["*.domain.com", "xdomain.com", false],
    ["*.domain.com", "evil-domain.com", false],
    ["*.domain.com", "domain.com.evil.com", false],
  ])("%s matches %s: %s", (pattern, host, matches) => {
    expect(hostMatches([pattern], host)).toBe(matches);
  });
});

describe("a pattern of skipSignInPage inside hosts", () => {
  // hosts                       skip pattern       inside
  test.each([
    [["*.md"], "*.something.md", true],
    [["*.md"], "something.md", true],
    [["*.md"], "a.something.md", true],
    [["x.com", "*.x.com"], "x.com", true],
    [["x.com", "*.x.com"], "*.x.com", true],
    [["x.com", "*.x.com"], "*.a.x.com", true],
    [["x.com"], "*.x.com", false],
    [["*.x.com"], "x.com", false],
    [["*.a.md"], "*.b.md", false],
    [["*.a.md"], "*.md", false],
    [["*.x.com"], "*.other.com", false],
    [["*.x.com"], "*.ax.com", false],
    [[], "x.com", false],
  ])("hosts %j, skip %s: %s", (hosts, pattern, inside) => {
    expect(covers(hosts, pattern)).toBe(inside);
  });

  test('with hosts "any", every pattern is inside', () => {
    expect(() =>
      clientIdMetadataDocuments({ hosts: "any", skipSignInPage: ["x.com", "*.x.com"] }),
    ).not.toThrow();
  });

  test("inside means: each host that the skip pattern matches is matched by hosts", () => {
    const labels = ["a", "b", "x"];
    const name = fc
      .array(fc.constantFrom(...labels), { minLength: 0, maxLength: 2 })
      .chain((parts) => fc.constantFrom("com", "md").map((top) => [...parts, top].join(".")));
    const pattern = fc.tuple(fc.boolean(), name).map(([wild, host]) => (wild ? `*.${host}` : host));
    // `z` is in no pattern, so `z.X` and `z.a.X` are matched only by a wildcard over `X`.
    const samples = (p: string) =>
      p.startsWith("*.")
        ? [...labels, "z"].flatMap((label) => [`${label}${p.slice(1)}`, `${label}.a${p.slice(1)}`])
        : [p];
    fc.assert(
      fc.property(fc.array(pattern, { maxLength: 4 }), pattern, (hosts, skip) => {
        const outside = samples(skip).filter(
          (host) => hostMatches([skip], host) && !hostMatches(hosts, host),
        );
        expect(outside.length === 0).toBe(covers(hosts, skip));
      }),
      { numRuns: 2_000 },
    );
  });
});

describe("the layer stops at construction", () => {
  test("without hosts, from a caller in plain JavaScript", () => {
    // @ts-expect-error: a caller in plain JavaScript can leave out the options
    expect(() => clientIdMetadataDocuments()).toThrow("hosts is required");
    // @ts-expect-error: a caller in plain JavaScript can leave out hosts
    expect(() => clientIdMetadataDocuments({})).toThrow("hosts is required");
  });

  test("on a bad pattern of hosts, which it names", () => {
    expect(() => clientIdMetadataDocuments({ hosts: ["Domain.com"] })).toThrow(
      '"Domain.com" is not a host in lower case',
    );
  });

  test("on a skip pattern outside hosts, which it names", () => {
    expect(() =>
      clientIdMetadataDocuments({ hosts: ["x.com"], skipSignInPage: ["*.x.com"] }),
    ).toThrow('skipSignInPage "*.x.com" matches hosts that hosts does not');
  });

  test("on a skip pattern over a public suffix, which it names", () => {
    expect(() =>
      clientIdMetadataDocuments({ hosts: ["*.workers.dev"], skipSignInPage: ["*.workers.dev"] }),
    ).toThrow('skipSignInPage "*.workers.dev" covers the public suffix "workers.dev"');
  });
});
