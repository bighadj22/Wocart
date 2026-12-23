/**
 * Content pack types - paying online.
 *
 * Groups: the order form's choice, and the page a shopper comes back to.
 */

export type PaymentStrings = {
  /** The order form's choice, shown only when the store offers paying online. */
  payLabel: string;
  payCash: string;
  payCashHint: string;
  payOnline: string;
  /** Under the online choice; `{provider}` is its name. */
  payOnlineHint: string;
  /** Added when the shopper pays the provider's fee, in whole or in part. */
  payFeeShopper: string;
  payFeeShared: string;
  /** The store set it up with a test key. */
  payTest: string;
  /** Under the choice: this order cannot be paid this way. */
  payUnavailable: string;
  /** Under the choice: the provider did not answer. */
  payNoAnswer: string;
  payPageTitle: string;
  payWaitingTitle: string;
  /** `{time}` is until when the order is kept. */
  payWaitingText: string;
  payFailedTitle: string;
  payFailedText: string;
  payEndedTitle: string;
  payEndedText: string;
  payNotFoundTitle: string;
  payNotFoundText: string;
  payUnknownTitle: string;
  payUnknownText: string;
  payRefused: string;
  payTotalLabel: string;
  payNow: string;
  payAgain: string;
  payCashInstead: string;
  payCheckAgain: string;
};
