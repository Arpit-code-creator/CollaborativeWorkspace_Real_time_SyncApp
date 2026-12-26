// Lexicographical fractional indexing (base-62 midpoint keys)
// Allows concurrent Kanban card reorders without integer collisions.
const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const BASE = DIGITS.length;

function digitValue(ch) {
  const idx = DIGITS.indexOf(ch);
  return idx === -1 ? 0 : idx;
}

export function generateKeyBetween(a = null, b = null) {
  if (a !== null && b !== null && a >= b) {
    throw new Error(`Invalid fractional index bounds: "${a}" >= "${b}"`);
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

    // No integer between aDigit and bDigit; append aDigit and dig one level deeper
    result += DIGITS[aDigit];
    // Next iteration sees b as unbounded if aDigit < bDigit
    b = null;
    i += 1;

    // Safety fallback to avoid runaway loop
    if (i > 24) {
      return result + DIGITS[Math.floor(BASE / 2)];
    }
  }
}

export function generateInitialKeys(count) {
  const keys = [];
  let prev = null;
  for (let i = 0; i < count; i += 1) {
    const next = generateKeyBetween(prev, null);
    keys.push(next);
    prev = next;
  }
  return keys;
}
