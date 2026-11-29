/**
 * Request validation for the OpenID Provider endpoints: pure functions over URLs, form bodies and
 * headers, with the error shapes the handlers turn into OAuth responses.
 */

export type Validation<T> =
  | { ok: true; value: T }
  | { ok: false; status: number; error: string; description: string };

const MAX_STATE_LENGTH = 4096;
const MAX_REDIRECT_URI_LENGTH = 2048;
const pkceValuePattern = /^[A-Za-z0-9\-._~]{43,128}$/;
/** The `prompt` values of OIDC Core 3.1.2.1. */
const PROMPT_VALUES = new Set(["none", "login", "consent", "select_account"]);

export type TokenEndpointAuthMethod = "client_secret_post" | "client_secret_basic";

function invalid<T>(status: number, error: string, description: string): Validation<T> {
  return { ok: false, status, error, description };
}

/** RFC 6749 sections 3.1 and 3.2: a request parameter must not be included more than once. */
function hasRepeatedParameter(params: URLSearchParams): boolean {
  // RFC 8707 permits repeated resource parameters. The resource flow rejects unsupported sets.
  const names = [...params.keys()].filter((name) => name !== "resource");
  return new Set(names).size !== names.length;
}

/** The loopback hosts on which http is allowed, as `URL.hostname` spells them. */
export const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(["localhost", "127.0.0.1", "[::1]"]);

function isLoopbackHost(hostname: string): boolean {
  return LOOPBACK_HOSTS.has(hostname);
}

/** https, or http on a loopback host for local development. */
export function isSecureUrl(url: URL): boolean {
  return url.protocol === "https:" || (url.protocol === "http:" && isLoopbackHost(url.hostname));
}

/**
 * The parameters of the authorization response. The response adds them to the redirect URI's query,
 * which it must retain (RFC 6749 section 3.1.2), so a redirect URI whose query has one is refused.
 */
const RESPONSE_PARAMETERS = ["code", "state", "iss", "error", "error_description", "error_uri"];

/** A redirect URI: absolute, no fragment, secure, and no authorization response parameter. */
export function parseRedirectUri(value: string): URL | null {
  if (value.length === 0 || value.length > MAX_REDIRECT_URI_LENGTH) {
    return null;
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  return url.hash.length === 0 &&
    isSecureUrl(url) &&
    !RESPONSE_PARAMETERS.some((name) => url.searchParams.has(name))
    ? url
    : null;
}

/**
 * Whether `clientId` names a metadata document. Such an id is never trimmed: its text is the
 * identity (draft-ietf-oauth-client-id-metadata-document section 3).
 */
export const isUrlClientId = (clientId: string) => clientId.trim().startsWith("https://");

export type AuthorizeInput = {
  clientId: string;
  redirectUri: string;
  scopes: string[];
  state: string | undefined;
  nonce: string | undefined;
  codeChallenge: string;
  prompt: string[];
  maxAge: number | undefined;
  /**
   * The connectors the app asks for, from `connector`: a space-delimited list, as `scope` and
   * `prompt` are (OIDC Core section 3.1.2.1). Empty when the parameter is absent, empty, or
   * whitespace (RFC 6749 section 3.1): the page then offers every connector the client may use.
   */
  connectors: string[];
};

/**
 * The first half of /authorize validation: the parameters that identify the client and where to
 * send errors. Everything else is checked by `validateAuthorizeRest` once the client is known, so
 * those errors can go back to the registered redirect URI. A repeated parameter of any name is
 * refused first, so an ambiguous `client_id` or `redirect_uri` never picks a redirect target.
 */
export function validateAuthorizeTarget(
  params: URLSearchParams,
): Validation<{ clientId: string; redirectUri: string }> {
  if (hasRepeatedParameter(params)) {
    return invalid(400, "invalid_request", "A parameter is repeated.");
  }
  const raw = params.get("client_id") ?? "";
  const clientId = isUrlClientId(raw) ? raw : raw.trim();
  if (clientId.length === 0) {
    return invalid(400, "invalid_request", "client_id is required.");
  }
  const redirectUri = params.get("redirect_uri") ?? "";
  if (parseRedirectUri(redirectUri) === null) {
    return invalid(400, "invalid_request", "redirect_uri is missing or invalid.");
  }
  return { ok: true, value: { clientId, redirectUri } };
}

export function validateAuthorizeRest(
  params: URLSearchParams,
  target: { clientId: string; redirectUri: string },
  flow: "identity" | "resource" = "identity",
): Validation<AuthorizeInput> {
  // Discovery says neither is supported, and OIDC Core sections 6.1 and 6.2 name these errors.
  if (params.has("request")) {
    return invalid(400, "request_not_supported", "Request Objects are not supported.");
  }
  if (params.has("request_uri")) {
    return invalid(400, "request_uri_not_supported", "request_uri is not supported.");
  }
  // OIDC Core section 3.1.2.6: an unsupported response mode answers 400 with no error parameters.
  const responseMode = params.get("response_mode");
  if (responseMode !== null && responseMode !== "query") {
    return invalid(400, "invalid_request", "response_mode must be query.");
  }
  // OIDC Core section 3.1.2.2: with no sessions the broker cannot check the hint's user, so it refuses.
  if (flow === "identity" && params.has("id_token_hint")) {
    return invalid(400, "login_required", "id_token_hint is not supported.");
  }
  if (params.get("response_type") !== "code") {
    return invalid(400, "unsupported_response_type", "response_type must be code.");
  }
  const scopes = (params.get("scope") ?? "").split(/\s+/).filter((scope) => scope.length > 0);
  if (flow === "identity" && !scopes.includes("openid")) {
    return invalid(400, "invalid_scope", "scope must include openid.");
  }
  const state = params.get("state") ?? undefined;
  if (state !== undefined && state.length > MAX_STATE_LENGTH) {
    return invalid(400, "invalid_request", `state must be at most ${MAX_STATE_LENGTH} characters.`);
  }
  const nonce = params.get("nonce") ?? undefined;
  if (nonce !== undefined && nonce.length > MAX_STATE_LENGTH) {
    return invalid(400, "invalid_request", `nonce must be at most ${MAX_STATE_LENGTH} characters.`);
  }
  const codeChallenge = params.get("code_challenge") ?? "";
  if (!pkceValuePattern.test(codeChallenge)) {
    return invalid(
      400,
      "invalid_request",
      "code_challenge is required: 43 to 128 URL-safe characters.",
    );
  }
  if (params.get("code_challenge_method") !== "S256") {
    return invalid(400, "invalid_request", "code_challenge_method must be S256.");
  }
  const prompt = (params.get("prompt") ?? "").split(/\s+/).filter((value) => value.length > 0);
  if (prompt.some((value) => !PROMPT_VALUES.has(value))) {
    return invalid(400, "invalid_request", "prompt value not supported");
  }
  if (prompt.includes("none") && prompt.length > 1) {
    return invalid(400, "invalid_request", "prompt=none cannot be combined with other values.");
  }
  const maxAgeRaw = params.get("max_age");
  let maxAge: number | undefined;
  if (maxAgeRaw !== null) {
    maxAge = Number(maxAgeRaw);
    // Decimal digits only: `Number` also reads "", " 5", "1e3" and "0x10".
    if (!/^\d+$/.test(maxAgeRaw) || !Number.isSafeInteger(maxAge)) {
      return invalid(400, "invalid_request", "max_age must be a non-negative integer.");
    }
  }
  const connectors = [
    ...new Set((params.get("connector") ?? "").split(/\s+/).filter((name) => name.length > 0)),
  ];
  return {
    ok: true,
    value: {
      clientId: target.clientId,
      redirectUri: target.redirectUri,
      scopes,
      state,
      nonce,
      codeChallenge,
      prompt,
      maxAge,
      connectors,
    },
  };
}

/**
 * How a token request authenticates its client: a secret by HTTP Basic or in the body, or no
 * authentication, which only a client with no secret uses.
 */
export type ClientCredentials =
  | { method: "none"; clientId: string }
  | { method: TokenEndpointAuthMethod; clientId: string; clientSecret: string };

export type TokenInput = {
  code: string;
  /** Required: every authorization request here names one, so RFC 6749 section 4.1.3 requires it. */
  redirectUri: string;
  codeVerifier: string;
  client: ClientCredentials;
};

/**
 * Client credentials from HTTP Basic (RFC 6749 section 2.3.1) or the form body. The first look at a
 * token request, so it also refuses a repeated parameter (RFC 6749 section 3.2) and a request that
 * uses both methods (section 2.3): an Authorization header and a `client_secret` in the body. A
 * `client_id` in the body names the client and is not a method; an empty `client_secret` counts as
 * omitted (section 3.2). No Authorization header and no `client_secret` is no authentication, and
 * so is HTTP Basic with an empty password: the client has no secret (RFC 7591 `none`). A
 * client assertion (RFC 7521) is refused: the broker checks none.
 */
export function readClientAuthentication(
  authorization: string | null,
  params: URLSearchParams,
): Validation<ClientCredentials> {
  if (hasRepeatedParameter(params)) {
    return invalid(400, "invalid_request", "A parameter is repeated.");
  }
  if (params.has("client_assertion") || params.has("client_assertion_type")) {
    return invalid(401, "invalid_client", "Client assertions are not supported.");
  }
  if (authorization !== null) {
    if (params.get("client_secret")) {
      return invalid(400, "invalid_request", "Use one client authentication method, not two.");
    }
    const match = authorization.trim().match(/^basic\s+(.+)$/i);
    if (match === null || match[1] === undefined) {
      return invalid(401, "invalid_client", "Only HTTP Basic client authentication is supported.");
    }
    let decoded: string;
    try {
      decoded = atob(match[1]);
    } catch {
      return invalid(401, "invalid_client", "The Authorization header is not valid Base64.");
    }
    const separator = decoded.indexOf(":");
    if (separator <= 0) {
      return invalid(
        401,
        "invalid_client",
        "The Authorization header must hold client_id:client_secret.",
      );
    }
    try {
      const clientId = decodeURIComponent(decoded.slice(0, separator));
      const clientSecret = decodeURIComponent(decoded.slice(separator + 1));
      return {
        ok: true,
        value:
          clientSecret.length === 0
            ? { method: "none", clientId }
            : { clientId, clientSecret, method: "client_secret_basic" },
      };
    } catch {
      return invalid(401, "invalid_client", "The Authorization header is not valid form encoding.");
    }
  }
  const clientId = params.get("client_id") ?? "";
  const clientSecret = params.get("client_secret") ?? "";
  if (clientId.length === 0) {
    return invalid(401, "invalid_client", "client_id is required.");
  }
  if (clientSecret.length === 0) {
    return { ok: true, value: { method: "none", clientId } };
  }
  return { ok: true, value: { clientId, clientSecret, method: "client_secret_post" } };
}

export function validateTokenRequest(
  params: URLSearchParams,
  client: TokenInput["client"],
): Validation<TokenInput> {
  const grantType = params.get("grant_type");
  if (grantType === null) {
    return invalid(400, "invalid_request", "grant_type is required.");
  }
  if (grantType !== "authorization_code") {
    return invalid(400, "unsupported_grant_type", "This grant_type is not supported.");
  }
  const code = params.get("code")?.trim() ?? "";
  if (code.length === 0) {
    return invalid(400, "invalid_request", "code is required.");
  }
  const redirectUri = params.get("redirect_uri") ?? "";
  if (parseRedirectUri(redirectUri) === null) {
    return invalid(400, "invalid_request", "redirect_uri is missing or invalid.");
  }
  const codeVerifier = params.get("code_verifier") ?? "";
  if (!pkceValuePattern.test(codeVerifier)) {
    return invalid(
      400,
      "invalid_request",
      "code_verifier is required: 43 to 128 URL-safe characters.",
    );
  }
  return { ok: true, value: { code, redirectUri, codeVerifier, client } };
}

export function readBearerToken(authorization: string | null): string | null {
  const match = authorization?.trim().match(/^bearer\s+(.+)$/i);
  return match?.[1]?.trim() || null;
}
