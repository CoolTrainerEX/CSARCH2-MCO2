const ZERO = BigInt(0);
const ONE = BigInt(1);
const TWO = BigInt(2);
const TEN = BigInt(10);

export const ROUNDING_MODES = [
  { id: "nearest", label: "Round to nearest, ties to even" },
  { id: "zero", label: "Round toward zero" },
  { id: "positive", label: "Round toward positive infinity" },
  { id: "negative", label: "Round toward negative infinity" },
] as const;

export type RoundingModeId = (typeof ROUNDING_MODES)[number]["id"];
export type RoundingInputFormat = "Decimal value" | "Binary32 bit pattern";
export type PrecisionUnit = "Decimal digits" | "Binary bits";

export type RoundingRow = { id: RoundingModeId; label: string; value: string; decimal?: string };

export type RoundingResult =
  | { ok: true; input: string; rows: RoundingRow[] }
  | { ok: false; error: string };

type Value = { neg: boolean; num: bigint; den: bigint } | "NaN" | "+Infinity" | "-Infinity";

// Parses a decimal string into an exact fraction, returns null if invalid.
function parseDecimal(raw: string): Value | null {
  const s = raw.trim().toLowerCase();

  if (/^[+-]?nan$/.test(s)) return "NaN";
  if (/^\+?inf(inity)?$/.test(s)) return "+Infinity";
  if (/^-inf(inity)?$/.test(s)) return "-Infinity";

  const m = /^([+-]?)(\d*)\.?(\d*)(?:e([+-]?\d+))?$/.exec(s);
  if (!m || (m[2] === "" && m[3] === "")) return null;

  const exp = Number(m[4] ?? 0) - m[3].length;
  if (Math.abs(exp) > 1000) return null;

  const num = BigInt(m[2] + m[3]) * TEN ** BigInt(Math.max(exp, 0));
  const den = TEN ** BigInt(Math.max(-exp, 0));
  return { neg: m[1] === "-", num, den };
}

// Parses a 32-bit IEEE-754 bit pattern (sign | 8 exponent bits | 23 fraction bits) into an exact fraction.
function parseBinary32(raw: string): Value | null {
  const bits = raw.replace(/\s+/g, "");
  if (!/^[01]{32}$/.test(bits)) return null;

  const neg = bits[0] === "1";
  const exponent = parseInt(bits.slice(1, 9), 2);
  const fraction = BigInt("0b" + bits.slice(9));

  if (exponent === 255) return fraction !== ZERO ? "NaN" : neg ? "-Infinity" : "+Infinity";

  const significand = exponent === 0 ? fraction : fraction + TWO ** BigInt(23);

  const power = exponent === 0 ? -149 : exponent - 150;
  return power >= 0
    ? { neg, num: significand * TWO ** BigInt(power), den: ONE }
    : { neg, num: significand, den: TWO ** BigInt(-power) };
}

// Rounds the fraction to a whole number using the chosen rounding mode.
function roundToInteger(num: bigint, den: bigint, neg: boolean, mode: RoundingModeId): bigint {
  const q = num / den;
  const r = num % den;
  if (r === ZERO) return q;

  if (mode === "zero") return q;
  if (mode === "positive") return neg ? q : q + ONE;
  if (mode === "negative") return neg ? q + ONE : q;

  if (TWO * r > den) return q + ONE;
  if (TWO * r < den) return q;
  return q % TWO === ZERO ? q : q + ONE;
}

// Converts the fraction to an exact decimal string using long division.
function toDecimal(num: bigint, den: bigint): string {
  let s = (num / den).toString();
  let r = num % den;
  if (r !== ZERO) s += ".";
  while (r !== ZERO) {
    r *= TEN;
    s += (r / den).toString();
    r %= den;
  }
  return s;
}

// Rounds x to a number of decimal places.
function roundDecimal(x: { neg: boolean; num: bigint; den: bigint }, digits: number, mode: RoundingModeId) {
  const k = roundToInteger(x.num * TEN ** BigInt(digits), x.den, x.neg, mode);

  const padded = k.toString().padStart(digits + 1, "0");
  const intPart = padded.slice(0, padded.length - digits);
  const fracPart = padded.slice(padded.length - digits);
  return (x.neg ? "-" : "") + intPart + (digits > 0 ? "." + fracPart : "");
}

// Rounds x to a number of bits after the leading 1 and returns it as plain binary.
function roundBinary(x: { neg: boolean; num: bigint; den: bigint }, bits: number, mode: RoundingModeId) {
  const sign = x.neg ? "-" : "";
  if (x.num === ZERO) return { value: sign + "0" };

  let num = x.num;
  let den = x.den;
  let e = 0;
  while (num >= TWO * den) { den *= TWO; e++; }
  while (num < den) { num *= TWO; e--; }

  let k = roundToInteger(num * TWO ** BigInt(bits), den, x.neg, mode);

  if (k === TWO ** BigInt(bits + 1)) {
    k /= TWO;
    e++;
  }

  return { value: sign + toPlainBinary(k, e) };
}

// Writes the rounded bits k as a plain binary number, placing the binary point using exponent e.
function toPlainBinary(k: bigint, e: number): string {
  const b = k.toString(2);
  const intDigits = e + 1;

  if (intDigits <= 0) return "0." + "0".repeat(-intDigits) + b;
  if (intDigits >= b.length) return b + "0".repeat(intDigits - b.length);
  return b.slice(0, intDigits) + "." + b.slice(intDigits);
}

// Main function called by page.tsx: parses the input and rounds it with all four modes.
export function roundValue(
  rawInput: string,
  format: RoundingInputFormat,
  rawPrecision: string,
  unit: PrecisionUnit,
): RoundingResult {
  const x = format === "Decimal value" ? parseDecimal(rawInput) : parseBinary32(rawInput);
  if (!x) {
    return {
      ok: false,
      error: format === "Decimal value"
        ? "Enter a valid decimal number (e.g. 12.5, -1e-3, inf, nan)."
        : "Enter exactly 32 binary digits (spaces are allowed).",
    };
  }

  if (rawPrecision.trim() === "") return { ok: false, error: "Enter a target precision." };
  const n = Number(rawPrecision);
  if (!Number.isInteger(n) || n < 0 || n > 200) {
    return { ok: false, error: "Target precision must be a whole number from 0 to 200." };
  }

  if (typeof x === "string") {
    return { ok: true, input: x, rows: ROUNDING_MODES.map(({ id, label }) => ({ id, label, value: x })) };
  }

  const rows = ROUNDING_MODES.map(({ id, label }) =>
    unit === "Decimal digits"
      ? { id, label, value: roundDecimal(x, n, id) }
      : { id, label, ...roundBinary(x, n, id) },
  );

  return { ok: true, input: (x.neg ? "-" : "") + toDecimal(x.num, x.den), rows };
}