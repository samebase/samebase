# More sign-in providers, and the provider's own profile

## Decision

Not decided, 2026-11-30. The package has the connectors `google` and `github`, and `oidc` and
`oauth` for others. It has no connector for Discord or LinkedIn, and no claim with the provider's
own profile. The trial below is on the branch `identity-broker-provider-profile`
([pull request 2087](https://github.com/samebase/samebase/pull/2087)), which is not merged.

## The trial

The question was whether the connector model is general enough for more providers than Google and
GitHub, so that a broker can stand in for the provider itself. Discord and LinkedIn were the two
test providers. The branch adds:

- The claim `provider_profile` in the id_token: the provider's profile as the provider sent it, an
  object with no fixed shape, when the granted scope has both `email` and `profile`, at most 8,000
  bytes. The access token and `/userinfo` do not hold it.
- `userinfo: true` on an OIDC connector: the broker also reads the provider's userinfo endpoint, and
  takes the claims and the profile from that answer.
- `pkce: false` and `nonce: false` on an OIDC connector.
- The connectors `discord` and `linkedin`.

## What it showed

The model is not general enough. The `oidc` connector expects three things of a provider: the
id_token holds the user's claims, the token endpoint accepts PKCE, and the id_token returns the
nonce. Neither test provider does all three, so each one needs code of its own.

| Provider | Where it differs                                                                                                                                                                                                                                                                                                |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Discord  | The id_token holds `sub` and no other claim of the user. `email`, `email_verified`, `preferred_username`, `nickname`, `picture` and `locale` are in the userinfo answer. There is no `name`. Its discovery lists PKCE with S256 and the `iss` parameter of RFC 9207.                                            |
| LinkedIn | The token endpoint refuses a `code_verifier` from a client with a secret ([Auth.js pull request 10765](https://github.com/nextauthjs/next-auth/pull/10765)). The id_token returns no nonce. `email_verified` is the text `"true"` in the id_token and a boolean in userinfo. `locale` is an object in userinfo. |
| LinkedIn | Its discovery has `subject_types_supported: ["pairwise"]`: the `sub` belongs to one LinkedIn app. A user has a different id at each broker, so an app that moves to another broker loses the link to its LinkedIn users.                                                                                        |
| GitHub   | It is not an OpenID provider and has its own file. With the scope `read:user`, `GET /user` also holds private members of the account. Since 0.51.0 the connector asks for `user:email` only.                                                                                                                    |

Discord needs only `userinfo`. LinkedIn needs all three switches.

## Precedent

How other systems give an app the provider's own data, read on 2026-11-29:

- The raw profile as an object with no fixed shape, next to a few standard fields: Auth0, Firebase
  (`additionalUserInfo.profile`), Passport (`_json`), Ory Kratos (`raw_claims`).
- A typed profile for each provider, in one file for each provider: Auth.js, Better Auth.
- Standard fields only: Keycloak, WorkOS, Supabase Auth, and Dex, which has open requests for more
  ([1182](https://github.com/dexidp/dex/issues/1182),
  [1964](https://github.com/dexidp/dex/issues/1964)).
- The provider's tokens only: OpenAuth.

For GitHub, Supabase Auth and Dex ask for `user:email` only. Auth.js and Better Auth ask for
`read:user user:email`.

## Why it is not in the package

- An app that reads `provider_profile` depends on it, and an operator depends on each connector
  option. The branch turns the claim on for every broker, so a release of the package would also
  decide it for a public broker, whose sites do not choose when it upgrades.
- LinkedIn's `sub` for each app breaks a property that Google, GitHub and Discord keep: an app can
  move from one broker to another and keep the ids of its users.
- Two providers needed three switches. A third provider is likely to need more.

## Open

- More providers with the standard claims only, and no `provider_profile`.
- `provider_profile` as an option of a broker, off unless the operator turns it on.
- One issuer for each connector, such as `<issuer>/google`, in place of the `connector` parameter:
  an app then configures each provider as a plain OpenID provider. The router can already mount a
  broker under a path.

## Not verified

- A real Discord sign-in and a real LinkedIn sign-in through a broker. The branch's tests use a fake
  provider, made from answers that the two providers gave on 2026-11-29.
- Whether Discord returns the nonce in the id_token.
- That `GET /user` holds only public members for a token with `user:email` alone. GitHub's documents
  say so.
