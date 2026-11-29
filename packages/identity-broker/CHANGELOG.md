# Changelog

## 0.51.0

- Added: the id_token holds `provider_profile`, the profile that the provider sent, when the granted
  scope holds both `email` and `profile`. For an OIDC connector it is the id_token's claims without
  the token's own; for `github` it is the body of `GET /user`. A profile over 8,000 bytes is left
  out, and so is one that is not a JSON object, which an `oauth` connector's `identity` can store.
  The access token and `/userinfo` do not change. Discovery lists the claim. A sign-in stored by
  0.50.0 has no profile and gives no claim. See
  [The provider's profile](./README.md#the-providers-profile).
- Added: `userinfo` on `Connectors.oidc` reads the user from the provider's userinfo endpoint after
  the code exchange. The answer must be JSON and name the id_token's `sub`, or the sign-in fails.
  The claims and the profile then come from that answer alone. Off by default.
- Added: `Connectors.discord`, with `userinfo` and without `selectAccount`, `promptLogin` and
  `maxAge`, and Discord's mark on the sign-in page.
- Added: `Connectors.linkedin`, as `discord`, and LinkedIn's mark on the sign-in page. It sends no
  PKCE, which LinkedIn refuses, and no nonce, which LinkedIn does not return, through the new `pkce`
  and `nonce` members of an OIDC connector, both on unless set to false. LinkedIn's `sub` is per
  LinkedIn app.
- Changed: the GitHub connector no longer asks for `read:user`, only `user:email`, so `GET /user`
  holds the public profile only.
- Changed: an OIDC connector's `name` is the provider's `name`, else `nickname`, else
  `preferred_username`, each only when it is not empty.
- Changed: with both scopes, the sign-in page says that the app gets the provider profile too.
- For a store of your own: the identity that `authRequests` stores, and that the commands
  `authRequests.complete` and `authRequests.exchangeCode` carry, has the optional string `profile`.

## 0.50.0

- Added: `/authorize` takes `prompt=consent` and `prompt=select_account` (OIDC Core 3.1.2.1).
  `consent` shows the broker's page, also to a client whose host skips it, and goes no further
  upstream. `select_account` goes on when each connector of the sign-in has `selectAccount`, which
  `google`, `github` and `oidc` have by default, and is refused with a page when one has it off.
  Other values are refused as before.

## 0.49.0

- Changed: two tables of the GitHub layer are renamed, as the CIMD layer's `skipSignInPageHosts`:
  `signInPageExemptions` is `skipSignInPageRepositories`, and `everyAppExemptions` is
  `skipSignInPageEveryApp`. Their fields and indexes, and `/moderation/sign-in-page`, stay the same.
- Changed: at its start, a SQL store drops each stored table that this build lacks when the table is
  empty, and throws with the table's name when it holds a row. So a store of 0.48.0 whose two old
  tables are empty gets the two new tables and keeps its other rows. A store with a row in an old
  table does not start: remove those rows with 0.48.0 first (`/moderation/sign-in-page` with
  `skip: false`), and set them again after the upgrade.
- On Convex, the two old tables leave the component's schema and the deploy succeeds. Convex keeps
  their documents, which this build does not read, so set again each row that you need.

## 0.48.0

- Changed: `hosts` of `Registration.clientIdMetadataDocuments` is required. `hosts: "any"` gives the
  public layer, which `clientIdMetadataDocuments()` gave before; a list of patterns gives the
  private layer, as before. A call without `hosts` is a type error, and throws at start.
- New in the CIMD layer: hosts that skip the sign-in page. A sign-in of a matching host with one
  connector goes straight to it; a blocked host stays blocked. Two places list them:
  - the option `skipSignInPage`, a list of patterns in code, with `hosts: "any"` or a list. Each
    pattern must be inside `hosts`: each host that it matches is matched by `hosts` too.
  - `POST /moderation/sign-in-page-hosts` with `{ pattern, skip }`, which adds (`skip: true`) or
    removes a pattern (typed client: `moderation.changeSignInPageHost`). `GET` lists the patterns,
    newest first (`moderation.signInPageHosts`). A change applies from the next sign-in.
- New rule for both skip lists: a wildcard over a public suffix of the Public Suffix List (both
  sections), such as `*.com`, `*.co.uk` or `*.workers.dev`, is refused; `*.example.com` and
  `*.me.workers.dev` are fine. A wildcard over a name that the list cannot read, such as `*.a-`, is
  refused too, and a skip pattern has at most 253 characters. The rule does not apply to `hosts`. A
  bad pattern of `skipSignInPage` throws at start with an error that names it; the command
  `cimd.skipSignInPage` refuses one too. A removal (`skip: false`) takes each well-formed pattern,
  also one that the list refuses since it was added. New dependency: `tldts`. See
  [The CIMD layer](./README.md#the-cimd-layer).
- For a store of your own: the table `skipSignInPageHosts` (`pattern`, `at`, index `by_pattern`) and
  the commands `cimd.skipSignInPage`, `cimd.showSignInPage` and `cimd.skipSignInPageHosts` join the
  catalog. `cimd.begin` and `cimd.put` take the layer's `skipSignInPage` and now write a card's
  `confirm`. A SQL store of 0.47.0 gets the table at its start and keeps its rows.

## 0.47.0

- Changed in the CIMD layer: when the read budget (`fetchesPerMinute`) is empty, a card that holds
  the request's return address and the layer's connectors is used as it is, fresh or not. So callers
  who spend the budget no longer stop sign-in at sites that already have a card. A blocked host is
  still refused first, and a site with no such card still gets 429.
- New option of the CIMD layer: `clientsPerHost`, the most clients of one host at a time (default
  5). One more answers 429 and spends no token of `newClientsPerHour`. `a.example.com` and
  `example.com` are two hosts.
- Changed: the default of `newClientsPerHour` is 200 (was 30).
- Changed in the CIMD layer: a client id whose scheme or host is not in lower case is refused
  (`The scheme or the host of the client ID is not in lower case.`), so each id of a host starts
  with `https://<host>/`.
- Changed in the CIMD layer: a removed card keeps the sign-in budget of its host, which its other
  cards share. The cleanup removes an idle budget row with the last card, as before.
- Changed on Cloudflare: the Durable Object's cleanup runs every 10 minutes (was once a day at 04:17
  UTC). A stored daily job moves to 10 minutes from the object's next start.
- Removed: the broker keeps no record of who signed in. `/token` no longer writes a `signIns` row,
  and the cleanup deletes every stored row of it, whatever its age. The `sign_in` log line stays.
- Changed at `/token`: HTTP Basic with an empty password is no client authentication (`none`), so a
  public client may send `client_id:` in Basic.
- Changed in discovery: `token_endpoint_auth_methods_supported` lists `client_secret_post` and
  `client_secret_basic` only when a mounted layer makes clients with a secret. A broker with only
  the CIMD layer lists `["none"]`.
- Changed: a form body over 16 KB answers 413, and the broker stops reading it there.
- For a store of your own: the command `signIns.record` is gone, and `lifecycle.cleanup` takes
  `{ now }` (no `signInRetentionMs`). `cimd.put` takes `clientsPerHost`. The `signIns` table stays
  in the layout, and no index changes.

## 0.46.0

- New: a page's script on any site can read the answers of discovery, the JWKS, `/token` and
  `/userinfo`, errors too: they carry `Access-Control-Allow-Origin: *`. `OPTIONS` on `/token` and
  `/userinfo` answers the preflight with 204. No other route sends a CORS header, and none allows
  credentials. So a site with no server, such as a static site, can sign in with the code flow and
  PKCE as a public client. On Convex, `addHttpRoutes` also routes `OPTIONS` to the broker.
- New: the moderation API is a part of the broker, so a broker with only the CIMD layer has it too.
  Each endpoint belongs to a layer, and answers 404 while the broker does not mount that layer:
  `POST /moderation/host-blocks` now answers 404 on a broker without the CIMD layer. See
  [Moderation](./README.md#moderation).
- New: `GET /moderation/host-blocks` lists the newest blocks of hosts, each with its time, newest
  first (typed client: `moderation.hostBlocks`).
- New: without `?owner=`, `GET /moderation/clients` has `cimd.clients` while the broker mounts the
  CIMD layer: that layer's clients, newest first, each with `clientId`, `host`, `createdAt` and
  `lastSignInAt`. Its answer is otherwise unchanged.
- Breaking: `moderation` moves to `identityBroker`. Change
  `Registration.githubActions(allowList, { moderation: moderation({ key }) })` to
  `identityBroker({ ..., moderation: moderation({ key }) })`. A host of your own gives it to
  `makeHandle(registration, part, moderation)`, or as the fourth argument of `brokerRuntime`.
- For a store of your own: the read-only commands `cimd.hostBlocks` and `cimd.clients` join the
  catalog. Stored rows of 0.45.0 stay valid, and no index changes.

## 0.45.0

- New: clients with no registration and no secret, whose `client_id` is the https address of their
  Client ID Metadata Document (CIMD)
  ([draft-ietf-oauth-client-id-metadata-document-03](https://www.ietf.org/archive/id/draft-ietf-oauth-client-id-metadata-document-03.html)).
  `Registration.clientIdMetadataDocuments(options)` mounts it, beside another layer or alone. See
  [Sign in with a Client ID Metadata Document](./README.md#sign-in-with-a-client-id-metadata-document)
  and [The CIMD layer](./README.md#the-cimd-layer). Without `hosts` the layer accepts any host, so
  the broker needs its `service` settings.
- New entry `@samebase/identity-broker/cimd`: the reader of a metadata document (`parseClientId`,
  `fetchDocument`, `checkDocument`, `freshUntil`, `refusalDescriptions`), with no dependency on the
  broker. [docs/cimd.md](./docs/cimd.md) maps each requirement of the draft to its function and
  test.
- New: `identityBroker({ registration })` and `makeHandle` take one layer or a list. The broker
  refuses to start when two routes have the same method, path and match (so the GitHub and the keys
  layers cannot go together: both own `POST /register`), when two layers resolve ids, or when a
  public layer has no `service`. `Registration.githubActions` and `clientIdMetadataDocuments()` have
  the type `PublicRegistration`; `Registration.keys` and `clientIdMetadataDocuments({ hosts })` have
  the new type `PrivateRegistration`, which needs no `service`.
- New: `POST /moderation/host-blocks` blocks or unblocks every client of one host of the CIMD layer.
  The typed client has `moderation.changeHostBlock`.
- Breaking for a host of your own: `makeHandle(registration, part)` is now an Effect that needs the
  broker's settings and gives the handler. Run it once at start (README, "Write your own host").
- Breaking for a store of your own: the store command `authRequests.exchangeCode` takes
  `authentication` (`{ method: "none" }`, or `{ method, secretHash }`) in place of
  `clientSecretHash` and `tokenEndpointAuthMethod`. The new commands `cimd.begin`, `cimd.put`,
  `cimd.remove`, `cimd.blockHost` and `cimd.unblockHost` join the catalog. A card is a union: the
  secret card of 0.44.0, or a public card with `tokenEndpointAuthMethod: "none"`,
  `secretHash: null`, an https `clientId` and the field `cimd`. Stored rows of 0.44.0 stay valid,
  and no index changes.
- Changed at `/authorize`: a HEAD answers 405 with `Allow: GET, POST` and stores nothing. Every
  check of the request (its target, `resource`, PKCE, the scope) runs before the client's card is
  read, so a bad request to an unknown client now gets the request's error, not "Unknown client". An
  `https://` client id is not trimmed; without a layer that resolves such ids, it is an unknown
  client even when its card is stored.
- Changed at `/token`: a request with `client_assertion` or `client_assertion_type` answers
  `invalid_client`. A request with a `client_id` and no secret is a public client; a secret client
  that sends no secret still gets `invalid_client`.
- Discovery names `none` in `token_endpoint_auth_methods_supported` and has
  `client_id_metadata_document_supported: true` while a layer resolves ids.
- On Convex, run the broker in an HTTP action, never in a `"use node"` action: only the default
  runtime refuses a fetch to a private address.

## 0.44.0

- 0.43.0 on npm does not have these changes: it still has the entry `./connections`.
- Breaking: the API providers for which the broker gets tokens are now **integrations**. A connector
  is still a sign-in provider, and a connection is still one person's authorization of one
  integration. The old names are gone:
  - The entry `@samebase/identity-broker/connections` -> `@samebase/identity-broker/integrations`.
    Import `* as Integrations from "@samebase/identity-broker/integrations"`; the constructors keep
    their names, such as `Integrations.cloudflare({...})`.
  - The option `connections` of `identityBroker` -> `integrations`.
  - The field `connections` of a `Registration.Key` -> `integrations`.
  - Types and functions: `ConnectionSpec` -> `IntegrationSpec`, `ConnectionProvider` ->
    `Integration`, `makeConnections` -> `makeIntegrations`.
  - Configuration error messages say "integration", such as
    `The integrations setting names no provider`.
- Breaking for operators: each integration's callback moves from
  `<issuer>/connections/<name>/callback` to `<issuer>/integrations/<name>/callback`, and the old
  path answers 404. Before you deploy, add the new address as a redirect URL of the OAuth client at
  each API provider, such as `<issuer>/integrations/cloudflare/callback`.
- Stored data and the wire do not change: the tables `connectionRequests` and `connectionCodes`, the
  card field `connections`, the Durable Object instance name `connections`, the store commands
  `connections.*`, and the log events `connection` and `connection_refused`.

## 0.43.0

- New entry `@samebase/identity-broker/alchemy`: `IdentityBroker.Client`, `registrationKey`, and
  `providers()`, the client side of the broker's registration for an app's Alchemy stack. It moved
  from `@samebase/alchemy-convex/identity-broker` (0.46.0) with no change in behaviour. It needs
  `alchemy` and `effect`, and nothing of Cloudflare or Convex. The other entries still load without
  `alchemy`.
- To upgrade an app, import `@samebase/identity-broker/alchemy` in place of
  `@samebase/alchemy-convex/identity-broker`, and add `IdentityBroker.providers()` to the stack's
  providers, such as `Layer.mergeAll(Cloudflare.providers(), IdentityBroker.providers())`. Saved
  rows stay valid: the resource type `IdentityBroker.Client`, its old types `IdentityHub.Client` and
  `IdentityHub.SharedClient`, and its attributes are the same, so the next deploy updates each
  client in place and registers no new one.
- New entry `@samebase/identity-broker/client`: `BROKER_DISABLED` (value `broker-disabled`), the
  client ID and the secret of a deployment without a broker client. It is for code that an app runs,
  and it imports nothing, so a Convex function, a Worker, or a browser bundle can take it. Replace
  `IdentityBroker.DISABLED` of `@samebase/alchemy-convex/identity-broker` with
  `import { BROKER_DISABLED } from "@samebase/identity-broker/client"`; `./alchemy` does not export
  it.
- Breaking: the registration layers move from the root entry to the new entry
  `@samebase/identity-broker/registration`, named after the option `registration` of
  `identityBroker`, and get new names. Import
  `* as Registration from "@samebase/identity-broker/registration"`:
  - `github` -> `Registration.githubActions`, with the same arguments.
  - `stack({ keys })` -> `Registration.keys(keys)`: it takes the record of keys directly, such as
    `Registration.keys({ preview: { key: Config.Redacted("BROKER_PREVIEW_KEY") } })`.
  - type `StackKey` -> `Registration.Key`. The type `StackSettings` is gone.
  - Stored and wire values do not change, such as the card reference `stack:<name>`. The root keeps
    the types `Registration` and `PublicRegistration`.
- Breaking: the entry `./moderation/api` is now `./moderation-api`. Import
  `@samebase/identity-broker/moderation-api` in place of `@samebase/identity-broker/moderation/api`.
  Its exports are the same.

## 0.42.0

- Breaking: one name for the package's software, "identity broker". Each export with "hub" in its
  name has a new name, and the old name is gone:
  - `hub` -> `identityBroker`
  - `hubRuntime` -> `brokerRuntime`
  - `hubSettings` -> `brokerSettings`, `HubSettings` -> `BrokerSettings`
  - `hubLogger` -> `brokerLogger`
  - `HubConfig` -> `BrokerConfig` (service key `identity-broker/core/BrokerConfig`),
    `HubConfigError` -> `BrokerConfigError`, `HubConfigInput` -> `BrokerConfigInput`
  - `./convex`: `convexHub` -> `convexBroker`
  - `./cloudflare`: `HubObject` -> `BrokerStoreObject`, `HUB_INSTANCE` ->
    `BROKER_STORE_INSTANCE_NAME`, `hubWorkerProps` -> `brokerWorkerProps`
  - `./testing`: `hubLogLine` -> `brokerLogLine`; the `hub` field of `createBroker`'s result ->
    `broker`
  - The `hub` field of the sign-in page's facts -> `broker`
  - `./moderation/api`: the `HttpApi` id `identity-hub-moderation` -> `identity-broker-moderation`.
    The routes under `/moderation` are the same.
- Breaking for log filters: the log markers `hub_event` -> `broker_event`, `hub_error` ->
  `broker_error`, and `hub_clients:github_unavailable` -> `broker_clients:github_unavailable`.
- Error messages and `error_description` texts say "broker". The `error` codes are the same.
- Stored data and the wire do not change. The Durable Object keeps its class name `Hub` (now
  `BROKER_STORE_CLASS_ID` of `./cloudflare`) and its instance name `connections`, so a deployed
  broker keeps its data. The subpaths `./convex` and `./cloudflare` are the same; only their files
  moved.

## 0.41.0

- A positive `max_age` means "a login that is not older than this", as OpenID Connect Core section
  3.1.2.1 says, no longer "log in again now". An OIDC connector has a new required field, `maxAge`:
  the provider obeys `max_age` and returns `auth_time`. `Connectors.oidc` takes it as an option, off
  by default; `Connectors.google` has it off.
- With `maxAge`, the hub sends a positive `max_age` upstream as itself, without `prompt=login`, and
  accepts the provider's login when its `auth_time` is not later than now plus 60 seconds and not
  older than `max_age`, with no tolerance. Otherwise the app gets `login_required`.
- Without `maxAge`, a positive `max_age` is a forced login on a connector with `promptLogin`, as
  before, and the hub also checks the age. `prompt=login` and `max_age=0` are forced logins, as
  before; with `prompt=login` and a positive `max_age`, the age is checked too.
- The id_token has `auth_time` when the request had `prompt=login` or a `max_age`.
- A stored request has a new optional field, `maxAge`. A request stored by 0.40.0 still reads.
- `max_age` must be decimal digits that make a safe integer: `1e3` and `0x10` are `invalid_request`.
- An app that used a positive `max_age` to force a new login can now get an older one: send
  `max_age=0` or `prompt=login` for that.

## 0.40.0

- `connectors` is an array, in the order that the sign-in page and discovery name them. The new
  entry `./connectors` makes each one: `google`, `github`, `oidc` for any OpenID Connect provider,
  and `oauth` for a plain OAuth 2.0 provider with its own `identity` function. `oidc` and `oauth`
  also take `tokenEndpointAuthMethod` (`client_secret_post` or `client_secret_basic`).
- `connections` is an array too, made with `convex`, `cloudflare`, `github` and `oauth` of the new
  entry `./connections`. `oauth` takes the endpoints, the exact `resource` and the issuer of another
  OAuth 2.0 server. A hub without connections imports none of them.
- `makeConnections` is an export of `./connections` and takes the array. The third argument of
  `hubRuntime` is the array.
- The hub checks at its start, before it reads any secret, that connector and connection names and
  providers are `[a-z0-9-]+` and unique, that connector labels are non-empty, that upstream issuers
  and endpoints are HTTPS, that OIDC connectors include `openid`, and that connection resources are
  unique absolute URIs with no fragment or whitespace.
- Gone: the `{ google, github }` and `{ convex, cloudflare, github }` objects, `ConnectionSettings`,
  and `makeConnections` of the main entry.

## 0.39.0

- The hub is one Effect of the main export: `hub(options)`, with the settings, `registration`,
  `connections` and `keys`. It needs one service, `Store`, and gives `fetch` in the shape of
  Alchemy's platform classes. `hubRuntime(settings, registration, connections)` is the lower piece,
  for a hub with its own connectors; its `settings` give `Keys` too.
- A secret is any `Effect` of a `Redacted<string>`. A `Config` is read when the hub starts, as
  before. With another Effect, such as a Secrets Store secret through Alchemy's
  `Cloudflare.SecretsStore.ReadSecret`, the hub builds at its first request; a failed build answers
  500 and the next request builds again. The hub still checks the issuer, its connectors and its
  connections at the start, and the log line of a failed build names the reason.
- On Cloudflare the app writes its own `Cloudflare.Worker` class: it spreads `hubWorkerProps` of
  `./cloudflare` and provides `DurableObjectStore`. A hub on a domain sets `workersDev: false`.
  Gone: `hubWorker`, `HubOptions`, the `secretsStore` option, and `hubRuntime` of `./cloudflare`.
- `convexHub(component, hub)` takes the hub Effect in place of its settings, registration and
  connections.
- `service` (the name, terms and privacy notice) is optional. Without it the sign-in page has no
  links to them, discovery has no `op_tos_uri`, and a registration answer has no `terms`. A hub with
  the `github` layer still needs it, as a type error.

## 0.38.0

- On Convex, each command is its own function of the component: a query for a read-only command, a
  mutation for the others, at `<group>:<name>` (such as `authRequests:exchangeCode`). The dashboard
  shows each one's calls, errors and timing, and runs it with its typed arguments. Its arguments are
  `{ args, now }`; arguments and result are Convex values, no longer JSON text.
- `commands.run` is gone. An app that mounts the component deploys again after the update.
- A result with no return address has no `back` field, never `back: undefined`.

## 0.37.0

- The moderation API is back: `moderation({ key })` of `./moderation`, mounted with
  `github(allowList, { moderation })`. It has the nine requests of 0.34.0 under `/moderation/`, with
  the same success answers. Its errors follow RFC 6750: no token answers 401 with a bare
  `WWW-Authenticate: Bearer` challenge, a wrong token `invalid_token`, and a request that does not
  decode `invalid_request` (400), each with `Cache-Control: no-store`.
- `./moderation/api` declares the API with Effect's `HttpApi`, for a typed client and the OpenAPI
  document. It imports no server code.
- `github` takes `"any"`, or entries `{ ownerId, repositoryId? }`: an entry without `repositoryId`
  covers every repository of that owner. `{ paused }` refuses every registration and sign-in step of
  the layer's clients, as `paused` of 0.34.0's policy did.
- Four new tables: `registrations`, `blocks`, `blockEvents` and `everyAppExemptions`. A SQLite store
  of 0.36.0 gets them when it opens and keeps its rows; any other change of a stored layout is still
  refused.

## 0.36.0

- The main export, `@samebase/identity-broker`, is the hub with no platform: `makeHandle`, the
  services a host provides (`Store`, `Keys`, `Random`, `Fetch`, `hubSettings`, `hubLogger`), the
  Store's command contract (`decodeCommand`, `TxShape`, `tables`, and `sqlTx` with `ensureLayout`
  for SQLite), `cleanupBatch`, `makeConnections`, and the registration layers `github` and `stack`.
  The README's "Write your own host" shows a host on Node with `node:sqlite`.
- `checkStore` of `./testing` checks a host's storage against the memory store. It needs
  `fast-check`, an optional peer dependency.
- The Convex and Cloudflare hosts use only the main export.
- Moved: `stack` from `./stack`, and `github` and `hubSettings` from `./convex`, to the main export.
  `./stack` is gone.
- `convex` is an optional peer dependency.

## 0.35.0

- A new implementation in Effect replaces the package, with two hosts: a Convex component
  (`./convex.config` and `convexHub` of `./convex`) and a Cloudflare Worker (`hubWorker` of
  `./cloudflare`). A hub mounts one registration layer: `github` of `./convex`, or `stack` of
  `./stack`. The README shows how to mount each.
- Gone: `defineIdentityBroker`, the component's tables, the moderation API, the
  `identity-broker keys` command, and `@samebase/identity-broker/test`. No data moves to the new
  tables, so each client registers again. The README shows how to make `IDENTITY_BROKER_KEYS`.
- `convex`, `effect`, and for the Cloudflare host `alchemy` and `@alchemy.run/cloudflare`, are peer
  dependencies.

## 0.34.0

- `cloudflareConnection` takes `scopes`, the Cloudflare API scopes that your apps need, and adds
  `offline_access`. It asked for a fixed list before, which was samebase.com's. To ask for the same
  scopes as before, pass
  `["workers-ci.read", "workers-ci.write", "workers-scripts.read", "workers-scripts.write", "account-settings.read"]`.

## 0.33.6

- README: the sentence about how long a new hub takes is removed. No code change.

## 0.33.5

- `/authorize` refuses a sign-in request with `id_token_hint` on the hub's error page, with
  `login_required` (OIDC Core section 3.1.2.2). The hint was ignored, so a sign-in could end as
  another user.
- `/authorize` answers `400` on the hub's error page, with no redirect, to a `response_mode` other
  than `query` (OIDC Core section 3.1.2.6). The parameter was ignored.
- The connector callback refuses an upstream id that makes a `sub` longer than 255 characters or not
  ASCII (OIDC Core section 2), with `server_error` at the redirect URI. Google and GitHub ids are
  not affected.
- `/userinfo` answers a request with no Bearer token in the `Authorization` header with
  `WWW-Authenticate: Bearer realm="userinfo"` and no body (RFC 6750 section 3.1). It was
  `invalid_token`.
- `POST /register` and `/register/<client>` answer a request with no Bearer token with
  `WWW-Authenticate: Bearer realm="register"`. It was `Bearer` with no parameter, which RFC 6750
  section 3 does not allow.
- No `error_description` holds the label of a connector. A label such as `Identité` gave characters
  that RFC 6749 section 4.1.2.1 does not allow.
- A redirect URI whose query has `code`, `state`, `iss`, `error`, `error_description`, or
  `error_uri` is refused: registration answers `invalid_redirect_uri`, and `/authorize` and `/token`
  answer `invalid_request`. The authorization response replaced these values, where RFC 6749 section
  3.1.2 requires the query to be retained.
- README, docs/design.md and docs/standards.md: false claims about sign-in, `auth_time`, and the
  registration members that the hub ignores are corrected. The missing CORS headers and the check of
  an upstream ID Token with more than one audience are named departures.

## 0.33.4

- `/token` and `/revoke` treat a parameter with an empty value as omitted. `resource=` on a code
  exchange or a refresh no longer answers `invalid_target`.
- `/token` and `/revoke` answer `400 invalid_request` to a body that is not
  `application/x-www-form-urlencoded`. It was `415`.
- `/token` answers `400 invalid_request` when `grant_type` is missing or empty. It was
  `unsupported_grant_type`.
- A refresh request with `scope` answers `400 invalid_scope`. The provider is not called and the
  grant stays.
- No `error_description` holds a `"` character (RFC 6749 sections 4.1.2.1 and 5.2).

## 0.33.3

- README: the title and the first sentence use the package name, `@samebase/identity-broker`. No
  code change.

## 0.33.2

- README: removed the statements that only say what the broker does not have or does not do, where
  no reader expects the opposite. The certification status is in `docs/standards.md`. No code
  change.

## 0.33.1

- README: the first two sentences say what the component implements and what that gives you. A table
  near the top lists each standard and the main differences from it. Shorter text in each section.
  No code change.

## 0.33.0

- Breaking: the hub's registration endpoint is RFC 7591's, `POST /register`, in place of
  `POST /hub-clients`, which is gone. The Bearer is the same proof, now the RFC's initial access
  token. The body and the answers use the RFC's names:
  - `redirectUris` is `redirect_uris`, `app` is `software_id`, `softwareVersion` is
    `software_version`. `connectors` keeps its name.
  - `software_id` takes the app name alone or the full form `<tenant id>/<app name>`, such as
    `gh-123456789/weather-app`, whose repository must be the proof's. The answer always holds the
    full form.
  - New optional members: `token_endpoint_auth_method` (`client_secret_post` or
    `client_secret_basic`, default `client_secret_basic`), `grant_types`, `response_types`,
    `application_type` (`web` only), `subject_type` (`public` only), and
    `id_token_signed_response_alg` (`RS256` only). Without `software_id` the app is `app`, without
    `software_version` the version is `unknown`, and without `connectors` the client enrolls in
    every connector the policy and the repository's grants allow. Members the hub cannot honor, such
    as `sector_identifier_uri` and the encryption members, are refused; other members are ignored.
  - The 201 answer adds `client_id_issued_at`, `client_secret_expires_at` (`0`), `client_name` (the
    stage: `prod`, `pr-<n>`, or `development`), `software_id`, `software_version`,
    `token_endpoint_auth_method`, `grant_types`, `response_types`, `application_type`,
    `subject_type`, and `id_token_signed_response_alg`, with `Cache-Control: no-store` and
    `Pragma: no-cache`.
  - Errors: 401 `invalid_token` for no or a malformed `Authorization` header is 401 with
    `WWW-Authenticate: Bearer` and no body (RFC 6750 section 3.1). 401 `invalid_token` for a bad
    proof also has `WWW-Authenticate: Bearer error="invalid_token"`. 403 `not_allowed` with a
    `reason` is 403 `insufficient_scope` with the same `reason` and its challenge. 400
    `invalid_request` is 400 `invalid_client_metadata`, or `invalid_redirect_uri` for the return
    addresses. 400 `invalid_connectors` is 400 `invalid_client_metadata` with
    `reason: "invalid_connectors"` and `allowed`. 403 `not_allowed` for a verification file
    (`verification_file_missing`, `host_unreachable`, `verification_file_invalid`,
    `repository_mismatch`) is 400 `invalid_redirect_uri` with that `reason`. Every refusal has
    `error_description`. The `hub_event` line keeps its `reason` values.
  - The RFC 7592 read of `/register/<client>` also answers `registration_access_token`, the Bearer
    it was sent. 403 `access_denied` for a suspended client or a production client's delete is 403
    `insufficient_scope` with `WWW-Authenticate: Bearer error="insufficient_scope"`. `PUT` answers
    405 with `Allow: GET, DELETE`.
  - Discovery in hub mode has `registration_endpoint` and `op_tos_uri`.
- `IdentityHub.Client` of `@samebase/alchemy-convex` 0.40.0 speaks this endpoint. No table changes.
- `/userinfo` answers 401 `invalid_token` for the access token of a deleted client (RFC 7592 section
  2.3).

## 0.32.2

- The README only, no code change. It starts with the `redirect_uri_mismatch` problem, shows a
  sign-in in four steps and the `id_token` an app gets, and gives the steps for an app that uses a
  hub: the verification file, the registration request with its answer, and each refusal.

## 0.32.1

- The README only, no code change. It starts with the three ways to use the broker, shows the
  sign-in page, and lists what the broker does. The registration reference is in sections, and it
  now names the `redirectUris` list of 0.31.0, the GitHub connection, and the `hub_event` line of
  0.32.0.

## 0.32.0

- The broker writes one console line, `hub_event` and a JSON object, for each sign-in that ends with
  tokens at `/token`, each sign-in that a block, the policy, or a limit refuses at `/authorize`, and
  each answer to `POST /hub-clients` once the hub knows the repository. The object has `event`
  (`sign_in`, `sign_in_refused`, `registration`, `registration_refused`), `repository`, `app`,
  `deployment`, `connector`, and `reason`: for a refused sign-in `suspended`, `off`, `unavailable`,
  `paused`, or `rate_limited`, for a refused registration the rule that a 403 names, else its error.
  The line names no user, token, or return address. A log stream of the deployment, such as PostHog
  Logs, carries it out of Convex.

## 0.31.0

- Breaking: a client holds a list of return addresses, `redirectUris`, one to eight, sorted and
  unique, in place of one `redirectUri`: on the `clients` row, in the body of `POST /hub-clients`,
  in `registration.register` and `renew`, in the policy's facts, in the moderation list, and as
  `redirect_uris` in the 201 answer and the RFC 7592 record. A deployment registers every handler
  that receives the hub's answers, such as a sign-in callback and a connections callback, on one
  client. Existing `clients` rows do not pass the new schema: clear the table and let every
  deployment register again.
- `/authorize` accepts any address of the list, exact match, and the request keeps the one it named.
  `/token` requires `redirect_uri` for every authorization code, sign-in and resource alike, and it
  must be the request's (RFC 6749 section 4.1.3); it was optional for a sign-in code.
- `POST /hub-clients` verifies each distinct origin of the list with `/samebase-verification.json`,
  refuses the whole list when one origin fails, and refuses a GitHub run's list that holds a
  loopback address anywhere. A development client may mix loopback and verified https addresses.
- The sign-in page names the origin of the address the request named.
- `deleteApp` (`apps.remove`) also deletes the app's initial access tokens. Before, the token of a
  deleted app could register a development client of it again.

## 0.30.0

- `GET /moderation/clients?owner=<GitHub id>` lists the clients of every repository whose recorded
  owner is that account, newest first, as `{ owner, clients, limitReached }`. Like the full list it
  stops at 500 clients and says so. A transferred repository's clients follow its new owner. The
  `repository` filter is gone, and any parameter other than one `owner` is refused with 400, so a
  caller asking for a filter this version lacks never gets the full list. `tenants` gets the index
  `by_owner_id`.
- `DELETE /moderation/clients/<id>?owner=<GitHub id>` deletes only while the client's repository is
  recorded under that owner, checked in the same transaction, and answers `{ changed: false }`
  otherwise: a console that listed a client for one owner cannot delete it after a transfer.
- The GitHub connection (`githubConnection`) sends `prompt=select_account`, so GitHub shows its
  account picker instead of reusing the account the browser is signed in to, as the `github` sign-in
  connector does with `selectAccount`.

## 0.29.0

- Connector grants and sign-in page exemptions belong to a repository and an owner, not to an app:
  one row covers every app and deployment of the repository. `connectorGrants` is keyed by
  `tenantId`, `ownerId`, and `connector`; a repository exemption's target is
  `{ scope: "repository", tenantId, ownerId }`. Rows of different owners coexist, and a row counts
  while the tenant's recorded owner and the client's are its owner.
- `POST /moderation/connector-grants` takes `repositoryId` (the numeric GitHub id) in place of
  `appId`, and `POST /moderation/sign-in-page` the target
  `{ scope: "repository", repositoryId, expectedOwnerId }`. Neither needs the hub to know the
  repository, so a row can come before its first registration; both answer 409 `owner_changed` for a
  row of another owner than the recorded one, and no longer 404 `unknown_app`. A revoke or a removal
  deletes only the row of the owner it names. The lists answer rows by `repositoryId` and `ownerId`,
  and a client's `signInPage` is `repository` in place of `this_app`.
- Nothing that apps call changes. A hub must delete its grant and exemption rows before it deploys
  this version, and set them again after: Convex does not accept the new shape over old rows.

- An app is a repository plus an exact name: `appIdOf(tenantId, app)` has no `-preview` app. Its
  production, preview, and development clients are clients of that one app, so its connector grants
  and its sign-in page exemption cover all of them.
- An app has two budgets of 30 clients: production, and previews with development servers. Each
  evicts only within itself, by the rules of 0.27.0.
- The grant and exemption lists no longer answer `production`; `connectorGrants.forRegistration`
  takes no `production`. Old `-preview` apps stay until the operator deletes them.

## 0.27.0

- `POST /hub-clients` takes a GitHub Actions token only when its audience is the hub's issuer.
  Before, every hub took the audience `samebase`, so a token that a deploy made for one hub also
  worked at every other hub, and that hub's operator could replay it within its lifetime. Apps ask
  for the new audience with `Convex.SharedHubClient` 0.34. With 0.33 or earlier, a renewal still
  works, and a new client (a new preview, or another connector set) is refused until the app
  upgrades.
- The mark under every page says where the broker comes from: the Samebase square and "Samebase", in
  the color of the links next to it. It no longer says "Managed with", which was not true of a hub
  that someone else runs.

## 0.26.1

- The card of the broker's pages no longer jumps when the page loads with a browser extension that
  adds an element to the body, such as LanguageTool: the card owns the first row of the page's grid,
  and the added element goes into a row below the screen.

## 0.26.0

Connector grants, set by the hub's administrator (RFC 137 decision 10).

- The policy can name only the host's own connectors and API resources: `google()`, `github()`, and
  the resource providers return their names as literal types, and `defineIdentityBroker` passes them
  to the policy's `connectors` and `resources`, so a misspelt name does not compile. Keep the
  connector list without a `Connector[]` annotation, which would widen the names to `string`.

- A new table, `connectorGrants`: one row per broker app (a repository's production app, or its
  preview app with its development clients) and connector, bound to the repository's recorded owner.
  Additive: no data to clear.
- A grant adds its connector to what the host's policy gives the app's clients: a client may enroll
  in and use the policy's connectors and its app's granted ones, of the host's configured
  connectors. A row counts only while the tenant's recorded owner and the owner that registered the
  client are the row's owner; at registration, the owner of the incoming proof. It counts again if
  the repository comes back to that owner.
- Every step reads the grants in its own transaction: `POST /hub-clients` and both creating
  mutations (`policyConnectors` goes to them, and a grant revoked while the host checked answers
  `400 invalid_connectors` with the allowed names), `/authorize`'s stored set (`authRequests.create`
  takes the decision, decides the set with the grants of its own transaction, and answers it, and
  the page renders that set; `off` when none is left), `/continue`, the callback's claim and
  completion, and code exchange. Revoking a grant stops a sign-in at its next step; issued tokens
  and app sessions stay. `decision.connectors` stays the policy's part, and the host adds the grants
  that the client's facts carry (`granted` on `clients.withApp`) with `usableNow`.
- A grant counts only for one of the host's configured connectors: the decision carries them
  (`configured`), and the creating mutations take `configuredConnectors`, so a connector removed
  from the host's configuration stops at the next step, a kept grant of it included.
- `GET /moderation/connector-grants` answers the host's connector names and every grant, each with
  its owner and whether it is `active`; `POST /moderation/connector-grants` grants or revokes one,
  with a reason and the admin's email, and appends a `connector_grant_change` event in the same
  transaction. Granting answers 409 `owner_changed` when the recorded owner is not the one the admin
  saw, 404 `unknown_app` for an app the broker does not have, and 400 `unknown_connector` for a
  connector the host does not configure. Revoking answers 409 `owner_changed` when the row is bound
  to another owner than the one the admin saw, and needs neither the app nor the connector, so a row
  of an app that `apps.remove` deleted, which would count again when the app registers again, or of
  a connector the host dropped can always go.
- The clients of `/moderation/clients` carry `policyConnectors`, `usableConnectors`, and
  `grantedConnectors`.
- Grants give no API resource and skip no sign-in page; exemptions grant no connector.

## 0.25.0

Exemptions from the sign-in page, set by the hub's administrator (RFC 137 decision 5, as amended).

- A new table, `signInPageExemptions`: one row for every app, or one for a broker app (a
  repository's production app, or its preview app with its development clients), bound to the
  repository's recorded owner. Additive: no data to clear.
- The policy loses `consent`: it answers `{ connectors, resources, paused }` from the registration's
  facts. In hub mode the sign-in page shows for every client unless an exemption covers it, every
  app or its app; the exemptions are the one lever, and the broker applies them. A hub that skipped
  the page in its policy sets an exemption on its admin page instead. The policy never sees the
  exemptions. Only `/authorize` reads them, with the client's facts in one query
  (`clients.forAuthorize`), and the moderation list; never from a request. A one-app row counts only
  while the tenant's recorded owner and the owner that registered the client are the row's owner.
- `GET /moderation/sign-in-page` lists them, each one-app row with its owner and whether it is
  `active` (bound to the repository's recorded owner now), and `POST /moderation/sign-in-page` sets
  or removes one, with a reason and the admin's email, and appends a `sign_in_page_change` event in
  the same transaction. Setting a one-app row answers 409 `owner_changed` when the recorded owner is
  not the one the admin saw, removing one when the row is bound to another owner than the one the
  admin saw, and 404 `unknown_app` for an app the broker does not have.
- The clients of `/moderation/clients` carry `ownerId`, the tenant's recorded owner, and
  `signInPage`, by the rule `/authorize` applies: `shown`, or skipped by `every_app` or `this_app`.
- The page is decided at `/authorize` only: a sign-in that passed it finishes with that decision.
  Removing an exemption is not a revocation; a block is.
- A plain OAuth connector takes `selectAccount`, as an OIDC connector does, and `github()` passes it
  on: GitHub then shows its account picker on each sign-in (`prompt=select_account`).

## 0.24.1

- The hub's pages are as tall as the phone screen with the browser's address bar shown (`100svh`),
  so they no longer scroll a little on a phone.

## 0.24.0

One hub model (RFC 137): connectors by enrollment, and the policy as hub code.

- `apps` loses `firstParty` and `connector`; `clients` and the authorization requests gain
  `connectors`. Clear `apps`, `clients`, `authRequests`, `authorizationCodes`, `resourceRequests`,
  and `refreshGrants` before the deploy: the first two change shape, and the other four point at
  them. Every deployment then registers a new client at its next deploy, and users of API resources
  connect their providers again.
- `POST /hub-clients` takes `connectors`: at least one name, `[a-z0-9-]{1,64}`, duplicates
  collapsed. Each must be one of the hub's connectors and one that the policy allows, else
  `400 invalid_connectors` with the allowed names. The enrollment is per client and never changes;
  the 201 answer and the RFC 7592 record repeat it. `registration.register` takes `connectors` too.
  `Convex.SharedHubClient` of `@samebase/alchemy-convex` 0.33.0 sends it.
- `registration` is `{ name, terms, privacy, moderationKey, policy }`. `ownRepositoryIds`,
  `thirdPartyConnector`, and `paused` go; `reserved` on a connector goes. `policy` decides, from a
  registration's facts, the connectors it may enroll in and use, the API resources (by provider
  name) its client may authorize, whether the sign-in page asks for consent, and whether it is
  paused. It runs at registration and at each use, on the client's and the tenant's rows. A throwing
  or malformed policy refuses the request. Without hub mode every client may use its enrollment and
  every resource.
- `connector` on `/authorize` is a space-delimited list. One name goes straight to the connector
  when the policy asks for no consent; none offers every connector the client may use; several offer
  those. A name outside the enrollment answers `invalid_request`; an enrolled connector that the
  policy no longer allows is not offered, and none left is "Sign-in is off" (403). `/continue`, the
  callback, and code exchange accept only a connector in the request's set, the enrollment, and the
  policy of the moment. Discovery adds `connectors_supported`.
- One sign-in page: a "Continue with" button per offered connector, with the consent (host, deploy,
  repository, what the app gets) when the policy asks for it, also for production clients. Every
  refusal before the user continued is an error page of the hub; after, every outcome goes to the
  return address.
- A pause refuses registration, sign-in, API authorization, callback completion, code exchange, and
  refresh before the provider; reads, renewals, revocation, self-delete, and moderation stay. A
  callback completion decides the policy again after the provider answered, and the mutation that
  issues the code reads the blocks, the owner, the enrollment, and the request's set once more. A
  refresh has two policy evaluations, admission and release; a refused release, also one whose read
  of the client failed, keeps the rotation and answers `401 invalid_client`.
- A bound browser that comes back to a callback too late, or while the policy fails, or whose client
  is gone, goes back to the app with an authorization error instead of a page of the hub.
- A log of a provider failure names a standard OAuth error code or the exception's class, never the
  provider's text.
- The sign-in budget per tenant applies to every app.
- Model-based tests: property A gains `policyAtRegistration` and `enrollmentImmutable`, property B
  the pause and a withdrawn resource under `noTokenAfterStop`, and property C (sign-in) proves
  `enrollmentHonored`, `noSignInWhenStopped`, `codeSingleUse`, and `connectorClaimIsOne`.

## 0.23.0

- `registration.name` is required: the hub's name as users know it, which the consent page uses in
  "<name> has not reviewed this app."
- `registration.privacy` is required: the hub's privacy notice. The sign-in page links it and
  `registration.terms` under its card, as Google's user data policy and GDPR articles 13 and 14 ask
  of the service that passes users' data on.
- A third-party app's preview or development client shows a consent page before its connector: the
  host that gets the sign-in, the GitHub repository, the deploy, and what the app receives, with
  Continue. It has no Cancel: the browser's Back does that. Production clients go straight to the
  connector as before.
- A third-party app whose connector is not configured answers an error page instead of the chooser,
  which offered the host's own connectors.
- The broker's pages (consent, chooser, errors) are one card that follows the system's light or dark
  theme. A connector button shows its provider's mark: Google's G in Google's own button colors, and
  GitHub's mark.

## 0.22.0

Fixes from the RFC 136 security review, each found by a model-based test that now guards it.

- A registration that is refused writes nothing past the repository and owner counts of `admit`: the
  initial access tokens of another owner go only when the registration succeeds.
- A new owner counts in the new-owners window when its registration succeeds, not when it is
  admitted, so failed host checks cannot use up the window for everyone. A full window found after
  the host check answers `429 rate_limited` with `window: "new_owners"`. `rateLimits` loses
  `newOwnersWindowStartedAt`: clear the table, then deploy. A deploy that still finds a row with the
  field (a request in between) fails and changes nothing: clear again and deploy again.
- `POST /hub-clients` requires `iat` in GitHub's token, and `tenants.ownerProofIssuedAt` keeps the
  newest one. A token of another owner that is not newer, the same second included, is refused with
  `403 stale_proof`, so a retained token cannot move a transferred repository back.
- A provider refresh reads the client, its app, and the blocks again after the provider answers: a
  block or a client delete in that time answers `401 invalid_client`. Each attempt finishes or fails
  the grant only while its own claim holds it (`attempt` on `claimRefresh`, `finishRefresh`,
  `failRefresh`), so an attempt that another attempt took over changes nothing.
- A client that deletes itself, or that the cap evicts, loses its refresh grants. API authorization
  of a blocked app answers 403 before it goes to the provider.

## 0.21.0

- `GET /moderation/clients?repository=<GitHub id>`, with the parameter once per repository (at most
  100), answers every client of those repositories, newest first, as `{ clients }`, and
  `DELETE /moderation/clients/<client id>` deletes one client and its provider grants, as
  `{ changed }`. Both take the moderation key, so a hub's console can show each developer the
  clients of their own repositories.
- `clients.remove` answers `{ changed }`, false for a client that was already gone.

## 0.20.0

- `clients.app` and `clients.registeredBy` are required. Remove `tenants.disconnected` and
  `migration.importHubRows`. Upgrade from 0.18.0 through 0.19.0 and its import: a client row without
  both fields fails this deploy.

## 0.19.0

The broker holds every row and every rule of a hub (RFC 135). A hub is configuration only.

- `registration` in the config is the hub mode, with the options `ownRepositoryIds`,
  `thirdPartyConnector` (a reserved connector), `paused`, `moderationKey`, and `terms`, all
  required. It mounts `POST /hub-clients`, where a GitHub Actions run (GitHub's OIDC token) or a
  laptop (the app's initial access token) gets a client, and `/moderation/*` for the hub's
  administrator, next to `/register/<client>`.
- New tables: `blocks`, the one block state that registration, renewal, sign-in, and code exchange
  read; `events`, the append-only history of registrations and block changes; `initialAccessTokens`;
  `rateLimits`. Each client has `app` and `registeredBy`.
- `moderation.setBlock` replaces `registration.switchConnection` and `registration.setOwnerBlocked`.
  The table `blockedOwners` is removed; `tenants.disconnected` is read by nothing.
- `registration.register` takes `app` and `registeredBy`, for a host that proves its callers in
  another way. `clients.list` is removed: `moderation.clientList` lists the clients with who made
  them.
- Upgrade from a hub that kept these rows itself: deploy, then call `migration.importHubRows` with
  its rows while registration is paused. 0.20.0 makes `app` and `registeredBy` required and removes
  `migration` and `tenants.disconnected`.

## 0.18.0

- The host's own mutation is the only way to make a client: `newClientCredentials` and
  `registration.register`. Remove the admin functions `createApp`, `registerClient`, and
  `renewClient`, and the component mutations `apps.create`, `clients.create`, and `clients.renew`. A
  client renews at `GET /register/<client>` (RFC 7592), which stays with `DELETE`.
- Remove `POST /register` and `POST /tenant-connection`, the `initialAccessToken` and `connector`
  options of `RegistrationConfig`, and `registration.setConnection`. Discovery names no
  `registration_endpoint`. `registration.switchConnection` sets `disconnected` only, and
  `tenants.connectionRevision` is removed: clear it from the rows before you deploy.
- Remove the admin function `setTenantSuspended`, `registration.setSuspended`, and
  `tenants.suspendedAt`. `registration.switchConnection` and `registration.setOwnerBlocked` are the
  only switches.
- id_tokens and UserInfo no longer carry `connector_account_id`, and discovery no longer lists it.
  Read the provider's id from `sub`, `<provider>:<id>`.
- Schema: `apps.tenantId`, `clients.registrationTokenHash`, and `clients.renewedAt` are required;
  `apps.allowedCallbackHosts` and `tenants.suspendedAt` are gone. Delete the rows that lack them
  before the upgrade: the apps without a tenant and their clients.

## 0.17.0

- Public subjects (OIDC Core section 8): `sub` is `<provider>:<upstreamId>`, such as
  `google:104325...`, the same in every app and every broker. Discovery says
  `subject_types_supported: ["public"]`. Every existing user of every app gets a new `sub` once; an
  app that finds its users by email or by `connector_account_id` keeps them. docs/design.md records
  why the pairwise subjects stopped.
- Each connector has a required `provider`. `google()` sets `google` and `github()` sets `github`,
  whatever the connector's name. `defineIdentityBroker` refuses a provider that is not `[a-z0-9-]+`
  and two connectors of one provider with two issuers.
- `IDENTITY_BROKER_KEYS` holds no salt. `createKeySet` and `rotateKeySet` write none, and
  `parseKeySet` reads none, so a key set from before still parses. Remove `appSalt`,
  `pairwiseSubject`, and `rotateKeySetWithoutOverlap`: `keys --rotate --no-overlap` prints a new key
  set.
- `registration.register` takes `trust`: `{ firstParty: true }` for an app of the host, or
  `{ firstParty: false, connector }` in place of `connector`. An existing app of the other kind
  answers `app_taken`.
- The sign-in budget of a tenant and the pause apply to third-party apps only, also when a
  first-party app has a tenant.
- A provider refresh is refused while the client's tenant is suspended or disconnected, or its owner
  is blocked, as a code exchange is. A revocation still works.

## 0.16.0

- `registration.register` takes `deploymentType: "development"`, for a client on a laptop. It gets a
  removal date 14 days ahead, as a preview client does, and at the cap of an app it can evict any
  row, as a preview client can. `POST /register` still takes `production` and `preview` only.
- Remove `registration.recordOwner`. Its one caller, a one-time import of the host, has run.

## 0.15.0

- Add the admin function `renewClient({ clientId, expires })`. It answers whether the client exists,
  sets `renewedAt`, and moves a removal date 14 days forward. With `expires: true`, a preview or
  development client without a removal date gets one. A production client never gets one.
- `registerClient` takes an optional `expires`. With `true`, a preview or development client gets a
  removal date 14 days ahead. Without it, the client gets no removal date, as before.
- A resource authorization and a provider refresh move the removal date 14 days forward, as a
  sign-in does.
- `clients.create` takes a required `expires`, and `clients.renew` is new.

## 0.14.0

- Add `clients.list`, which lists the clients of every app, first-party apps included, newest first
  and at most `limit`.

## 0.13.0

- Add an owner switch. `registration.register` takes an optional `ownerId` and records it on the
  tenant, and `registration.setOwnerBlocked` blocks an owner. A tenant whose owner is blocked is
  refused on registration, renewal, sign-in start, and code exchange, as a suspended or disconnected
  tenant is. `registration.recordOwner` records the owner of a tenant that has none.
- Add `registration.switchConnection`, which the host calls in its own transaction to connect or
  disconnect a tenant. It raises the stored revision by one, and leaves the administrator's
  suspension as it is.
- Add a management-only registration mode: leave out `registration.initialAccessToken`, and
  `POST /register`, `/tenant-connection`, and `registration_endpoint` in discovery are not served.
  Each client still reads and deletes its own record with its own token, and `paused` still stops
  sign-in.
- Add `broker.newClientCredentials()` for a host that creates clients in its own mutation, and
  `@samebase/identity-broker/test` to register the component in a host's convex-test backend.

## 0.12.0

- Add Convex team and Cloudflare API authorization through RFC 6749 authorization code, S256 PKCE,
  and RFC 8707 resource indicators. Sign-in keeps its existing OIDC contract.
- Add confidential-client refresh grants with upstream rotation and RFC 7009 revocation. API grants
  stay in the private broker component and create no users.
- Restrict API resources to first-party apps. Bind requests to the browser and client, and stop
  grants when their client is deleted.
