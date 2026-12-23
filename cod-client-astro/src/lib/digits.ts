const ARABIC_DIGITS = /[٠-٩۰-۹]/g;
const ZEROS = [0x0660, 0x06f0];

/** A text with its Arabic digits, of either form, as 0 to 9. */
export const latinDigits = (text: string) => text.replace(ARABIC_DIGITS, (digit) => String(digit.charCodeAt(0) - ZEROS.findLast((zero) => digit.charCodeAt(0) >= zero)!));
