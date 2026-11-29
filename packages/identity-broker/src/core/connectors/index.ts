// The connector constructors, which the main export names `Connectors`.
import { githubIdentity } from "./github.ts";
import type { ClientSecrets, ConnectorSpec, OauthConnector } from "./types.ts";

/**
 * Google as an OIDC connector: discovery and id_token claims. Google documents no `login` value
 * for `prompt`, only `none`, `consent`, and `select_account`, and no `max_age` it obeys, so a
 * `prompt=login` or a `max_age` through it answers `login_required`. Its name is `google` unless `name` sets another.
 */
export const google = <R1 = never, R2 = never>(
  options: ClientSecrets<R1, R2> & { readonly name?: string; readonly selectAccount?: boolean },
): ConnectorSpec<R1 | R2> => ({
  kind: "oidc",
  provider: "google",
  name: options.name ?? "google",
  label: "Google",
  issuer: "https://accounts.google.com",
  scopes: ["openid", "email", "profile"],
  promptLogin: false,
  maxAge: false,
  selectAccount: options.selectAccount ?? true,
  clientId: options.clientId,
  clientSecret: options.clientSecret,
});

/**
 * GitHub as an OAuth connector. The callback must be registered on the OAuth App or GitHub App.
 * `selectAccount` sends `prompt=select_account`: GitHub then shows its account picker on each
 * sign-in, also to a user who authorized the app before and has one account signed in, in place of
 * passing the user through with no click. Its name is `github` unless `name` sets another.
 */
export const github = <R1 = never, R2 = never>(
  options: ClientSecrets<R1, R2> & { readonly name?: string; readonly selectAccount?: boolean },
): ConnectorSpec<R1 | R2> => ({
  kind: "oauth",
  provider: "github",
  name: options.name ?? "github",
  label: "GitHub",
  // GitHub publishes RFC 8414 metadata for this issuer and sends it as `iss` on its
  // authorization response (RFC 9207).
  issuer: "https://github.com/login/oauth",
  // No `read:user`: with it, `/user` holds private members, and its body goes to the app.
  scopes: ["user:email"],
  identity: githubIdentity,
  selectAccount: options.selectAccount ?? true,
  clientId: options.clientId,
  clientSecret: options.clientSecret,
});

/**
 * Discord as an OIDC connector. Its id_token holds only `sub`, so the user comes from its
 * userinfo endpoint. Discord documents `prompt` as `consent` and `none` only, so `selectAccount` is
 * off and an app's `prompt=select_account` that offers this connector is refused; a `prompt=login`
 * or a `max_age` through it answers `login_required`. Its name is `discord` unless `name` sets
 * another.
 */
export const discord = <R1 = never, R2 = never>(
  options: ClientSecrets<R1, R2> & { readonly name?: string },
): ConnectorSpec<R1 | R2> => ({
  kind: "oidc",
  provider: "discord",
  name: options.name ?? "discord",
  label: "Discord",
  issuer: "https://discord.com",
  scopes: ["openid", "identify", "email"],
  promptLogin: false,
  maxAge: false,
  selectAccount: false,
  userinfo: true,
  clientId: options.clientId,
  clientSecret: options.clientSecret,
});

/**
 * LinkedIn as an OIDC connector, with its userinfo endpoint. LinkedIn refuses PKCE and returns no
 * nonce, so the connector sends neither. `selectAccount` is off, so an app's
 * `prompt=select_account` that offers this connector is refused. LinkedIn's `sub` is per LinkedIn
 * app. Its name is `linkedin` unless `name` sets another.
 */
export const linkedin = <R1 = never, R2 = never>(
  options: ClientSecrets<R1, R2> & { readonly name?: string },
): ConnectorSpec<R1 | R2> => ({
  kind: "oidc",
  provider: "linkedin",
  name: options.name ?? "linkedin",
  label: "LinkedIn",
  issuer: "https://www.linkedin.com/oauth",
  scopes: ["openid", "profile", "email"],
  promptLogin: false,
  maxAge: false,
  selectAccount: false,
  userinfo: true,
  pkce: false,
  nonce: false,
  tokenEndpointAuthMethod: "client_secret_post",
  clientId: options.clientId,
  clientSecret: options.clientSecret,
});

/**
 * Any OpenID Connect provider found through discovery. Set `promptLogin` only when the provider
 * documents `prompt=login`, `maxAge` only when it obeys `max_age` and returns `auth_time`, and
 * `userinfo` when its id_token holds too few claims.
 */
export const oidc = <R1 = never, R2 = never>(
  options: ClientSecrets<R1, R2> & {
    readonly name: string;
    readonly label: string;
    readonly issuer: string;
    readonly provider?: string;
    readonly scopes?: ReadonlyArray<string>;
    readonly promptLogin?: boolean;
    readonly maxAge?: boolean;
    readonly selectAccount?: boolean;
    readonly userinfo?: boolean;
    readonly tokenEndpointAuthMethod?: "client_secret_post" | "client_secret_basic";
  },
): ConnectorSpec<R1 | R2> => ({
  kind: "oidc",
  provider: options.provider ?? options.name,
  name: options.name,
  label: options.label,
  issuer: options.issuer,
  scopes: [...(options.scopes ?? ["openid", "email", "profile"])],
  promptLogin: options.promptLogin ?? false,
  maxAge: options.maxAge ?? false,
  selectAccount: options.selectAccount ?? true,
  userinfo: options.userinfo ?? false,
  ...(options.tokenEndpointAuthMethod === undefined
    ? {}
    : { tokenEndpointAuthMethod: options.tokenEndpointAuthMethod }),
  clientId: options.clientId,
  clientSecret: options.clientSecret,
});

/**
 * A plain OAuth 2.0 provider found through its RFC 8414 metadata, whose `identity` reads the user
 * with the access token. `selectAccount` is off unless set: such a server may not know `prompt`.
 */
export const oauth = <R1 = never, R2 = never>(
  options: ClientSecrets<R1, R2> & {
    readonly name: string;
    readonly label: string;
    readonly issuer: string;
    readonly scopes: ReadonlyArray<string>;
    readonly identity: OauthConnector["identity"];
    readonly provider?: string;
    readonly selectAccount?: boolean;
    readonly tokenEndpointAuthMethod?: "client_secret_post" | "client_secret_basic";
  },
): ConnectorSpec<R1 | R2> => ({
  kind: "oauth",
  provider: options.provider ?? options.name,
  name: options.name,
  label: options.label,
  issuer: options.issuer,
  scopes: [...options.scopes],
  identity: options.identity,
  selectAccount: options.selectAccount ?? false,
  ...(options.tokenEndpointAuthMethod === undefined
    ? {}
    : { tokenEndpointAuthMethod: options.tokenEndpointAuthMethod }),
  clientId: options.clientId,
  clientSecret: options.clientSecret,
});
