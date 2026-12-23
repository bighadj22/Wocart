/**
 * English (en) - paying online.
 */

import type { PaymentStrings } from "../types/payment";

export const enPayment: PaymentStrings = {
  payLabel: "How do you want to pay?",
  payCash: "Cash on delivery",
  payCashHint: "Pay when you receive your order.",
  payOnline: "Pay online",
  payOnlineHint: "You pay the whole order now, on {provider}’s secure page.",
  payFeeShopper: "{provider} adds its fee to the total.",
  payFeeShared: "{provider} adds part of its fee to the total.",
  payTest: "Test: no money is taken",
  payUnavailable: "This order can’t be paid online. Choose cash on delivery.",
  payNoAnswer: "Online payment isn’t answering. Try again, or choose cash on delivery.",
  payPageTitle: "Payment",
  payWaitingTitle: "Your order isn’t paid yet",
  payWaitingText: "We’re keeping it for you until {time}. Pay online, or choose to pay when you receive it.",
  payFailedTitle: "The payment didn’t go through",
  payFailedText: "Your order isn’t lost: we’re keeping it until {time}. Try again, or choose to pay when you receive it.",
  payEndedTitle: "This order wasn’t confirmed",
  payEndedText: "It wasn’t paid in time, so we didn’t keep it. You can order again.",
  payNotFoundTitle: "We can’t find this payment",
  payNotFoundText: "Check the link, or go back to the store.",
  payUnknownTitle: "We can’t check your payment right now",
  payUnknownText: "If you paid, nothing is lost. Check again in a moment.",
  payRefused: "That didn’t work. Try again in a moment, or choose another way to pay.",
  payTotalLabel: "Total to pay",
  payNow: "Pay online now",
  payAgain: "Try paying again",
  payCashInstead: "Pay when I receive it",
  payCheckAgain: "I’ve paid: check again",
};
