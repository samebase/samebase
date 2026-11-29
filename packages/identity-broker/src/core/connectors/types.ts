import type { Effect, Redacted } from "effect";

/** What a connector attested about the user. `upstreamId` is the connector's stable account id. */
export type UpstreamIdentity = {
  upstreamId: string;
  email?: string;
  emailVerified?: boolean;
  name?: string;
  picture?: string;
  /**
   * The provider's profile as JSON text, which the id_token gives as `provider_profile`: text, as
   * the Convex host refuses member names that start with `$` or `_`.
   */
  profile?: string;
};

type Credentials = {
  /**
   * The provider whose accounts the connector signs in, such as `google`: lowercase letters, digits,
   * and hyphens. Every `sub` the connector makes is `<provider>:<upstreamId>`, so two connectors of
   * one provider, such as two Google clients, give one account the same `sub`. LinkedIn's id is per
   * LinkedIn app (its discovery says `pairwise`), so a site that moves between brokers matches
   * LinkedIn users by email.
   */
  provider: string;
  /** Redacted, so a log line or an error that holds the connector does not print them. */
  clientId: Redacted.Redacted<string>;
  clientSecret: Redacted.Redacted<string>;
  /** How the broker authenticates at the provider's token endpoint. Default: `client_secret_post`. */
  tokenEndpointAuthMethod?: "client_secret_post" | "client_secret_basic";
};

/**
 * A plain OAuth 2.0 provider found through its RFC 8414 metadata: identity comes from an API call
 * with the access token.
 */
/** `Name` is the connector's name as a literal type. */
export type OauthConnector<Name extends string = string> = Credentials & {
  kind: "oauth";
  name: Name;
  /** Shown on the chooser button, e.g. "GitHub". */
  label: string;
  issuer: string;
  scopes: string[];
  /** `fetch` is the core's `Fetch` service. */
  identity: (
    accessToken: string,
    fetch: (request: Request) => Promise<Response>,
  ) => Promise<UpstreamIdentity>;
  /**
   * Sends `prompt=select_account`, so the provider shows its account screen on each sign-in, as
   * for an OIDC connector. GitHub documents it for OAuth Apps (changelog 2024-06-07).
   */
  selectAccount?: boolean;
};

/** An OpenID Connect provider found through discovery: identity comes from the id_token. */
export type OidcConnector<Name extends string = string> = Credentials & {
  kind: "oidc";
  name: Name;
  label: string;
  issuer: string;
  scopes: string[];
  /**
   * The provider documents `prompt=login`, so a forced login (`prompt=login` or `max_age=0`) is
   * sent upstream as that. Without it, a forced login answers `login_required`.
   */
  promptLogin: boolean;
  /**
   * The provider obeys `max_age` and returns `auth_time`, so a positive `max_age` goes upstream as
   * itself. Without it, a positive `max_age` is a forced login, or `login_required` with neither.
   */
  maxAge: boolean;
  /**
   * Sends `prompt=select_account`, so the provider shows its account screen on each sign-in and
   * cannot pass a user through with no click because an earlier app of this broker was approved.
   */
  selectAccount?: boolean;
  /**
   * After the code exchange, reads the user from the provider's `userinfo_endpoint` with the access
   * token, for a provider whose id_token holds few claims, such as Discord's. The answer must be
   * JSON and name the id_token's `sub` (OIDC Core 5.3.2); the profile, `email`, `email_verified`,
   * `name` and `picture` then come from it alone. Off: they come from the id_token.
   */
  userinfo?: boolean;
  /**
   * Sends PKCE S256 upstream. Off only for a provider that refuses it, such as LinkedIn; `state`
   * still binds the callback to the browser's request. Default: on.
   */
  pkce?: boolean;
  /**
   * Sends a `nonce` upstream and expects it in the id_token. Off only for a provider that returns
   * none, such as LinkedIn; `state` still binds the callback to the browser's request. Default: on.
   */
  nonce?: boolean;
};

export type Connector<Name extends string = string> = OauthConnector<Name> | OidcConnector<Name>;

/** A secret of the broker: a `Config`, or another Effect such as a Secrets Store read. */
export type Secret<R = never> = Effect.Effect<Redacted.Redacted<string>, unknown, R>;

/** The broker's client at one provider, each secret an Effect that the broker reads when it builds. */
export type ClientSecrets<R1 = never, R2 = R1> = {
  readonly clientId: Secret<R1>;
  readonly clientSecret: Secret<R2>;
};

/** The services that the secrets of `Spec` need. */
export type SecretServices<Spec> = Spec extends ClientSecrets<infer A, infer B> ? A | B : never;

/** A connector as `identityBroker` takes it: what the broker checks at its start, and its two secrets unread. */
export type ConnectorSpec<R = never> =
  | (Omit<OauthConnector, "clientId" | "clientSecret"> & ClientSecrets<R>)
  | (Omit<OidcConnector, "clientId" | "clientSecret"> & ClientSecrets<R>);
