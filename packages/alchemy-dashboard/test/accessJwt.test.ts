import * as Base64Url from "effect/encoding/Base64Url";
import * as Effect from "effect/Effect";
import { describe, expect, it } from "vite-plus/test";
import { mockStateStore, serveDashboard, storeClient } from "../dev/mockStateStore.ts";
import { accessTokenGate, verifyAccessToken } from "../src/accessJwt.ts";

const RS256 = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
const TEAM = "https://acme.cloudflareaccess.com";
const AUD = "a".repeat(64);
const NOW = 1_800_000_000_000;

const team = await crypto.subtle.generateKey(
  { ...RS256, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) },
  true,
  ["sign", "verify"],
);
const other = await crypto.subtle.generateKey(
  { ...RS256, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) },
  true,
  ["sign", "verify"],
);
const certs = { keys: [{ ...(await crypto.subtle.exportKey("jwk", team.publicKey)), kid: "k1" }] };

/** A token of `claims`, signed with `key`. */
const sign = async (claims: Record<string, unknown>, key = team.privateKey, kid = "k1") => {
  const head = Base64Url.encode(JSON.stringify({ alg: "RS256", kid }));
  const body = Base64Url.encode(JSON.stringify(claims));
  const signature = await crypto.subtle.sign(
    RS256,
    key,
    new TextEncoder().encode(`${head}.${body}`),
  );
  return `${head}.${body}.${Base64Url.encode(new Uint8Array(signature))}`;
};

const claims = { iss: TEAM, aud: [AUD], exp: NOW / 1000 + 60, iat: NOW / 1000 - 60 };

/** The verdict on `token`, and the key set URLs that the check read. */
const verdict = async (token: string | undefined) => {
  const urls: string[] = [];
  const ok = await Effect.runPromise(
    verifyAccessToken(token, AUD, NOW, async (url) => {
      urls.push(url);
      return certs;
    }),
  );
  return { ok, urls };
};

describe("verifyAccessToken", () => {
  it("accepts a token of the team for the application, with the team's keys", async () => {
    expect(await verdict(await sign(claims))).toEqual({
      ok: true,
      urls: [`${TEAM}/cdn-cgi/access/certs`],
    });
    expect((await verdict(await sign({ ...claims, aud: AUD }))).ok).toBe(true);
  });

  it("refuses no token, another audience, an expired or early token, and another issuer", async () => {
    expect((await verdict(undefined)).ok).toBe(false);
    expect((await verdict("a.b")).ok).toBe(false);
    expect((await verdict(await sign({ ...claims, aud: ["b".repeat(64)] }))).ok).toBe(false);
    expect((await verdict(await sign({ ...claims, exp: NOW / 1000 }))).ok).toBe(false);
    expect((await verdict(await sign({ ...claims, nbf: NOW / 1000 + 60 }))).ok).toBe(false);
    for (const iss of [
      "https://acme.example.com",
      "http://acme.cloudflareaccess.com",
      `${TEAM}/x`,
    ]) {
      expect(await verdict(await sign({ ...claims, iss }))).toEqual({ ok: false, urls: [] });
    }
  });

  it("refuses a signature by another key, an unknown key id, and a changed payload", async () => {
    expect((await verdict(await sign(claims, other.privateKey))).ok).toBe(false);
    expect((await verdict(await sign(claims, team.privateKey, "k2"))).ok).toBe(false);
    const [head, , signature] = (await sign(claims)).split(".");
    const changed = Base64Url.encode(JSON.stringify({ ...claims, aud: [AUD, "x"] }));
    expect((await verdict(`${head}.${changed}.${signature}`)).ok).toBe(false);
  });

  it("refuses when the key set cannot be read", async () => {
    const token = await sign(claims);
    const failing = (keysOf: (url: string) => Promise<unknown>) =>
      Effect.runPromise(verifyAccessToken(token, AUD, NOW, keysOf));
    expect(await failing(async () => Promise.reject(new Error("down")))).toBe(false);
    expect(await failing(async () => ({ keys: "none" }))).toBe(false);
  });
});

describe("accessTokenGate", () => {
  it("answers /api/session with the Access logout to a signed-in caller only", async () => {
    const gate = accessTokenGate(Effect.succeed(AUD), async () => certs);
    const state = storeClient(mockStateStore());
    const session = (headers: Record<string, string>) =>
      serveDashboard(
        new Request("https://dashboard.example/api/session", { headers }),
        state,
        gate,
      ).then(async (response) => ({ status: response.status, body: await response.json() }));
    const token = await sign({ ...claims, exp: Math.floor(Date.now() / 1000) + 60 });
    expect(await session({ "cf-access-jwt-assertion": token })).toEqual({
      status: 200,
      body: { signOut: "/cdn-cgi/access/logout" },
    });
    expect((await session({})).status).toBe(403);
  });
});
