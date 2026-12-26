// Base-62 lexicographical midpoint key generator (mirrors server/src/utils/fractionalIndex.js)
const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const BASE = DIGITS.length;

function digitValue(ch) {
  const idx = DIGITS.indexOf(ch);
  return idx === -1 ? 0 : idx;
}

export function generateKeyBetween(a = null, b = null) {
  if (a !== null && b !== null && a >= b) {
    // Graceful tie-breaker if concurrent identical keys somehow occur
    return a + DIGITS[Math.floor(BASE / 2)];
  }

  let result = '';
  let i = 0;

  while (true) {
    const aDigit = a && i < a.length ? digitValue(a[i]) : 0;
    const bDigit = b && i < b.length ? digitValue(b[i]) : BASE;

    if (aDigit === bDigit) {
      result += DIGITS[aDigit];
      i += 1;
      continue;
    }

    const mid = Math.floor((aDigit + bDigit) / 2);
    if (mid > aDigit && mid < bDigit) {
      result += DIGITS[mid];
      return result;
    }

    result += DIGITS[aDigit];
    b = null;
    i += 1;
    if (i > 24) {
      return result + DIGITS[Math.floor(BASE / 2)];
    }
  }
}
