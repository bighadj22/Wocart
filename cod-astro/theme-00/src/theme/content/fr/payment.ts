/**
 * French (fr) - paying online.
 */

import type { PaymentStrings } from "../types/payment";

export const frPayment: PaymentStrings = {
  payLabel: "Comment souhaitez-vous payer ?",
  payCash: "Paiement à la livraison",
  payCashHint: "Vous payez à la réception de votre commande.",
  payOnline: "Payer en ligne",
  payOnlineHint: "Vous réglez toute la commande maintenant, sur la page sécurisée de {provider}.",
  payFeeShopper: "{provider} ajoute ses frais au total.",
  payFeeShared: "{provider} ajoute une partie de ses frais au total.",
  payTest: "Test : aucun argent n’est prélevé",
  payUnavailable: "Cette commande ne peut pas être payée en ligne. Choisissez le paiement à la livraison.",
  payNoAnswer: "Le paiement en ligne ne répond pas. Réessayez, ou choisissez le paiement à la livraison.",
  payPageTitle: "Paiement",
  payWaitingTitle: "Votre commande n’est pas encore payée",
  payWaitingText: "Nous vous la gardons jusqu’à {time}. Payez en ligne, ou choisissez de payer à la réception.",
  payFailedTitle: "Le paiement n’a pas abouti",
  payFailedText: "Votre commande n’est pas perdue : nous la gardons jusqu’à {time}. Réessayez, ou choisissez de payer à la réception.",
  payEndedTitle: "Cette commande n’a pas été confirmée",
  payEndedText: "Elle n’a pas été payée à temps, nous ne l’avons donc pas gardée. Vous pouvez commander à nouveau.",
  payNotFoundTitle: "Paiement introuvable",
  payNotFoundText: "Vérifiez le lien, ou retournez à la boutique.",
  payUnknownTitle: "Impossible de vérifier votre paiement pour l’instant",
  payUnknownText: "Si vous avez payé, rien n’est perdu. Vérifiez à nouveau dans un instant.",
  payRefused: "Cela n’a pas fonctionné. Réessayez dans un instant, ou choisissez une autre façon de payer.",
  payTotalLabel: "Total à payer",
  payNow: "Payer en ligne maintenant",
  payAgain: "Réessayer le paiement",
  payCashInstead: "Payer à la réception",
  payCheckAgain: "J’ai payé : vérifier à nouveau",
};
