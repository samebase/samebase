// The one rule of a DNS name, for the layers and for the moderation API, which imports no server
// code.

/**
 * A host as the URL parser writes it that is a DNS name: not an IP address and not a localhost
 * name. The parser lowercases a host and writes an IPv4 address in dotted decimal, so a DNS name
 * is the one form whose last label starts with a letter.
 */
export const isDnsName = (hostname: string) =>
  /^(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]*$/.test(hostname) && !hostname.endsWith(".localhost");
