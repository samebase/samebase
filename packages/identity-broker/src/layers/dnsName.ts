// The rules of a DNS name and of a pattern of hosts, for the layers and for the moderation API,
// which imports no server code.
import { getPublicSuffix } from "tldts";

/**
 * A host as the URL parser writes it that is a DNS name: not an IP address and not a localhost
 * name. The parser lowercases a host and writes an IPv4 address in dotted decimal, so a DNS name
 * is the one form whose last label starts with a letter.
 */
export const isDnsName = (hostname: string) =>
  /^(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]*$/.test(hostname) && !hostname.endsWith(".localhost");

/** A pattern of hosts: a DNS name, or `*.` and a name of one or more labels, such as `*.com`. */
export const isHostPattern = (pattern: string) =>
  isDnsName(pattern.startsWith("*.") ? `x${pattern.slice(1)}` : pattern);

/**
 * The public suffix of the Public Suffix List (ICANN and private sections) that a wildcard covers
 * whole, such as `com` of `*.com` or `workers.dev` of `*.workers.dev`, so strangers own its hosts.
 * Undefined for `*.domain.com` and for an exact host.
 */
export const wholePublicSuffix = (pattern: string) => {
  if (!pattern.startsWith("*.")) {
    return undefined;
  }
  const parent = pattern.slice(2);
  return getPublicSuffix(parent, { allowPrivateDomains: true }) === parent ? parent : undefined;
};
