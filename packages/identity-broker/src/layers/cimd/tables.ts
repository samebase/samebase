// The CIMD layer's field of a public card (`cimd`), its one table, and its view of a step. Its
// cards are rows of `clients`, its stops rows of `stops`, and its two broker-wide budgets rows of
// `signInBudgets`.
import { Context, Schema } from "effect";
import type { Tables } from "../../store/tables.ts";
import { s, type TxShape } from "../../store/Tx.ts";

export const cimdTables = {
  /**
   * One row per pattern of hosts whose cards skip the sign-in page: a host, or `*.` and a host.
   * `begin` and `put` write each card's `confirm` from these rows.
   */
  skipSignInPageHosts: {
    schema: Schema.Struct({ pattern: Schema.String, at: Schema.Finite }),
    indexes: { by_pattern: [s("pattern")] },
  },
} as const;

/** What only this layer reads about a client: the fetch that the card holds. */
export const CimdClient = Schema.Struct({
  /** The step clock when the fetch of the document started: a later fetch replaces the card. */
  fetchStartedAt: Schema.Finite,
  /** Until when the document is fresh; after it, a new sign-in reads the document again. */
  freshUntil: Schema.Finite,
});

/**
 * Optional, as a layer's field of a card is: the core's code and the integrations part write a card
 * of the core's fields with the stored fields spread in. The layer writes it on each of its cards.
 */
export const cardFields = { cimd: Schema.optionalKey(CimdClient) };

/** The layer's view of a step: every table of the broker, with the cards' `cimd` fields. */
export class CimdTx extends Context.Service<CimdTx, TxShape<Tables>>()(
  "identity-broker/layers/cimd/CimdTx",
) {}
