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
 * Why a pattern of a list of hosts that skip the sign-in page is refused, or undefined when it is
 * accepted. A pattern has at most 253 characters, the longest DNS name. A wildcard that covers a whole public suffix of the Public Suffix List (ICANN and
 * private sections), such as `*.com` or `*.workers.dev`, matches hosts that strangers own; a
 * wildcard over a name that the list cannot read is refused too.
 */
export const skipPatternRefusal = (pattern: string) => {
  if (pattern.length > 253 || !isHostPattern(pattern)) {
    return "is not a host in lower case or *.<host> of at most 253 characters";
  }
  if (!pattern.startsWith("*.")) {
    return undefined;
  }
  const parent = pattern.slice(2);
  const suffix = getPublicSuffix(parent, { allowPrivateDomains: true });
  if (suffix === null) {
    return `covers "${parent}", which the Public Suffix List cannot read`;
  }
  return suffix === parent
    ? `covers the public suffix "${parent}", whose hosts strangers own`
    : undefined;
};
