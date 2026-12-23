/**
 * Arabic (ar) - paying online.
 */

import type { PaymentStrings } from "../types/payment";

export const arPayment: PaymentStrings = {
  payLabel: "كيف تريد أن تدفع؟",
  payCash: "الدفع عند الاستلام",
  payCashHint: "تدفع عند استلام طلبك.",
  payOnline: "الدفع عبر الإنترنت",
  payOnlineHint: "تدفع كامل الطلب الآن، في صفحة {provider} الآمنة.",
  payFeeShopper: "تضيف {provider} رسومها إلى المبلغ.",
  payFeeShared: "تضيف {provider} جزءًا من رسومها إلى المبلغ.",
  payTest: "تجربة: لن يُسحب أي مبلغ",
  payUnavailable: "لا يمكن دفع هذا الطلب عبر الإنترنت. اختر الدفع عند الاستلام.",
  payNoAnswer: "خدمة الدفع لا تستجيب. أعد المحاولة، أو اختر الدفع عند الاستلام.",
  payPageTitle: "الدفع",
  payWaitingTitle: "لم يُدفع طلبك بعد",
  payWaitingText: "نحتفظ به لك حتى {time}. ادفع عبر الإنترنت، أو اختر الدفع عند الاستلام.",
  payFailedTitle: "لم تنجح عملية الدفع",
  payFailedText: "طلبك لم يضِع: نحتفظ به حتى {time}. أعد المحاولة، أو اختر الدفع عند الاستلام.",
  payEndedTitle: "لم يُؤكَّد هذا الطلب",
  payEndedText: "لم يُدفع في الوقت المحدد، فلم نحتفظ به. يمكنك الطلب من جديد.",
  payNotFoundTitle: "لم نجد عملية الدفع هذه",
  payNotFoundText: "تحقّق من الرابط، أو عد إلى المتجر.",
  payUnknownTitle: "لا يمكننا التحقق من الدفع الآن",
  payUnknownText: "إن كنت قد دفعت فلن يضيع شيء. تحقّق مجددًا بعد لحظات.",
  payRefused: "لم ينجح ذلك. أعد المحاولة بعد لحظات، أو اختر طريقة دفع أخرى.",
  payTotalLabel: "المبلغ الواجب دفعه",
  payNow: "ادفع عبر الإنترنت الآن",
  payAgain: "أعد محاولة الدفع",
  payCashInstead: "أدفع عند الاستلام",
  payCheckAgain: "لقد دفعت: تحقّق مجددًا",
};
