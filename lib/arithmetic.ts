

export type ArithmeticOperation = "Addition" | "Multiplication";
export type OperandFormat = "Decimal value" | "IEEE-754 hex";
export type RoundingModeId =
  | "nearest-even"
  | "toward-zero"
  | "toward-positive"
  | "toward-negative";

export const ARITHMETIC_ROUNDING_MODES: ReadonlyArray<{
  id: RoundingModeId;
  label: string;
}> = [
  { id: "nearest-even", label: "Round to nearest, ties to even" },
  { id: "toward-zero", label: "Round toward zero" },
  { id: "toward-positive", label: "Round toward positive infinity" },
  { id: "toward-negative", label: "Round toward negative infinity" },
];

const MODE_LABEL: Record<RoundingModeId, string> = {
  "nearest-even": "Round to nearest, ties to even",
  "toward-zero": "Round toward zero",
  "toward-positive": "Round toward positive infinity",
  "toward-negative": "Round toward negative infinity",
};

export interface StepRow {
  label: string;
  value: string;
}

export interface SolutionStep {
  title: string;
  summary: string;
  rows: StepRow[];
}

export interface BinaryFields {
  sign: string;
  exponent: string;
  fraction: string;
  full: string;
}

export interface OperandSummary {
  label: string;
  entered: string;
  format: OperandFormat;
  type: string;
  bits: BinaryFields;
  hex: string;
  decimal: string;
  notes: string[];
}

export interface ResultSummary {
  type: string;
  bits: BinaryFields;
  hex: string;
  decimal: string;
}

export type ArithmeticOutcome =
  | {
      ok: true;
      operation: ArithmeticOperation;
      roundingMode: string;
      operands: [OperandSummary, OperandSummary];
      specialCase: string | null;
      steps: SolutionStep[];
      result: ResultSummary;
      exceptions: string[];
    }
  | { ok: false; error: string };


const ZERO = BigInt(0);
const ONE = BigInt(1);
const TWO = BigInt(2);
const FIVE = BigInt(5);
const TEN = BigInt(10);
const HIDDEN = ONE << BigInt(23); 
const LIMIT = ONE << BigInt(24); 

type Sign = 0 | 1;
type Kind = "zero" | "subnormal" | "normal" | "infinity" | "nan";

const QNAN_BITS = 0x7fc00000;
const MAX_FINITE_MAG = 0x7f7fffff;

function bitLength(x: bigint): number {
  return x === ZERO ? 0 : x.toString(2).length;
}

function floorLog2Ratio(num: bigint, den: bigint): number {
  const e = bitLength(num) - bitLength(den);
  const atLeast =
    e >= 0 ? num >= den << BigInt(e) : num << BigInt(-e) >= den;
  return atLeast ? e : e - 1;
}

function groupLeft(fraction: string): string {
  return fraction.replace(/(\d{4})(?=\d)/g, "$1 ");
}

function fixedBinary(value: bigint, fracBits: number, intWidth: number): string {
  const s = value.toString(2).padStart(fracBits + intWidth, "0");
  const cut = s.length - fracBits;
  if (fracBits === 0) return s;
  return `${s.slice(0, cut)}.${groupLeft(s.slice(cut))}`;
}

function normalizedBinary(value: bigint): string {
  const bin = value.toString(2);
  return bin.length === 1 ? "1.0" : `1.${groupLeft(bin.slice(1))}`;
}

const signChar = (s: Sign) => (s === 1 ? "-" : "+");
const biased = (e: number) => `${e} (biased ${e + 127})`;


interface Decoded {
  bits: number;
  sign: Sign;
  expField: number;
  frac: number;
  kind: Kind;
  quiet: boolean;
  effExp: number;
  sig: bigint;
}

function decode(raw: number): Decoded {
  const bits = raw >>> 0;
  const sign = (bits >>> 31) as Sign;
  const expField = (bits >>> 23) & 0xff;
  const frac = bits & 0x7fffff;
  let kind: Kind;
  if (expField === 0xff) kind = frac === 0 ? "infinity" : "nan";
  else if (expField === 0) kind = frac === 0 ? "zero" : "subnormal";
  else kind = "normal";
  return {
    bits,
    sign,
    expField,
    frac,
    kind,
    quiet: (frac & 0x400000) !== 0,
    effExp: expField === 0 ? -126 : expField - 127,
    sig: BigInt(frac) | (expField === 0 ? ZERO : HIDDEN),
  };
}

function typeLabel(d: Decoded): string {
  switch (d.kind) {
    case "zero":
      return d.sign ? "Zero (-0)" : "Zero (+0)";
    case "subnormal":
      return "Subnormal number";
    case "normal":
      return "Normal number";
    case "infinity":
      return d.sign ? "Infinity (-\u221E)" : "Infinity (+\u221E)";
    case "nan":
      return d.quiet ? "NaN (quiet)" : "NaN (signaling)";
  }
}

function toBinaryFields(bits: number): BinaryFields {
  const s = (bits >>> 0).toString(2).padStart(32, "0");
  const sign = s.slice(0, 1);
  const exponent = s.slice(1, 9);
  const fraction = s.slice(9);
  return { sign, exponent, fraction, full: `${sign} ${exponent} ${fraction}` };
}

function toHex(bits: number): string {
  return `0x${(bits >>> 0).toString(16).toUpperCase().padStart(8, "0")}`;
}

function exactDecimal(d: Decoded): string {
  if (d.kind === "nan") return "NaN";
  if (d.kind === "infinity") return d.sign ? "-Infinity" : "Infinity";
  if (d.kind === "zero") return d.sign ? "-0" : "0";
  const q = d.effExp - 23; 
  let text: string;
  if (q >= 0) {
    text = (d.sig << BigInt(q)).toString();
  } else {
    const k = -q;
    const scaled = (d.sig * FIVE ** BigInt(k)).toString().padStart(k + 1, "0");
    const intPart = scaled.slice(0, scaled.length - k);
    const fracPart = scaled.slice(scaled.length - k).replace(/0+$/, "");
    text = fracPart ? `${intPart}.${fracPart}` : intPart;
  }
  return d.sign ? `-${text}` : text;
}

const infBits = (s: Sign) => ((s << 31) | 0x7f800000) >>> 0;
const zeroBits = (s: Sign) => (s << 31) >>> 0;


interface RoundDetail {
  sign: Sign;
  exponent: number;
  inSubnormalRange: boolean;
  denormShift: number;
  kept: bigint;
  guard: 0 | 1;
  sticky: 0 | 1;
  inexact: boolean;
  roundUp: boolean;
  rounded: bigint;
  carried: boolean;
  promotedToNormal: boolean;
  finalExponent: number;
  overflow: boolean;
  overflowToInfinity: boolean;
  underflow: boolean;
  bits: number;
}

function overflowGoesToInfinity(sign: Sign, mode: RoundingModeId): boolean {
  switch (mode) {
    case "nearest-even":
      return true;
    case "toward-zero":
      return false;
    case "toward-positive":
      return sign === 0;
    case "toward-negative":
      return sign === 1;
  }
}

function roundRational(
  sign: Sign,
  num: bigint,
  den: bigint,
  mode: RoundingModeId,
): RoundDetail {
  const exponent = floorLog2Ratio(num, den);
  const normal = exponent >= -126;
  const qt = Math.max(exponent, -126) - 23;
  const n = qt <= 0 ? num << BigInt(-qt) : num;
  const d = qt <= 0 ? den : den << BigInt(qt);
  const kept = n / d;
  const rem = n % d;
  const twice = rem * TWO;
  const guard: 0 | 1 = twice >= d ? 1 : 0;
  const sticky: 0 | 1 = twice - (guard === 1 ? d : ZERO) !== ZERO ? 1 : 0;
  const inexact = rem !== ZERO;

  let roundUp = false;
  switch (mode) {
    case "nearest-even":
      roundUp = guard === 1 && (sticky === 1 || (kept & ONE) === ONE);
      break;
    case "toward-zero":
      roundUp = false;
      break;
    case "toward-positive":
      roundUp = inexact && sign === 0;
      break;
    case "toward-negative":
      roundUp = inexact && sign === 1;
      break;
  }

  let rounded = kept + (roundUp ? ONE : ZERO);
  let finalExponent = exponent;
  let carried = false;
  let promotedToNormal = false;
  let overflow = false;
  let expField = 0;
  let fracField = 0;

  if (normal) {
    if (rounded === LIMIT) {
      rounded = rounded >> ONE;
      finalExponent = exponent + 1;
      carried = true;
    }
    expField = finalExponent + 127;
    if (expField >= 255) overflow = true;
    else fracField = Number(rounded - HIDDEN);
  } else if (rounded >= HIDDEN) {
    promotedToNormal = true;
    finalExponent = -126;
    expField = 1;
    fracField = Number(rounded - HIDDEN);
  } else {
    finalExponent = -126;
    expField = 0;
    fracField = Number(rounded);
  }

  const toInf = overflow && overflowGoesToInfinity(sign, mode);
  let bits: number;
  if (overflow) {
    bits = toInf ? infBits(sign) : ((sign << 31) | MAX_FINITE_MAG) >>> 0;
  } else {
    bits = ((sign << 31) | (expField << 23) | fracField) >>> 0;
  }

  return {
    sign,
    exponent,
    inSubnormalRange: !normal,
    denormShift: normal ? 0 : -126 - exponent,
    kept,
    guard,
    sticky,
    inexact,
    roundUp,
    rounded,
    carried,
    promotedToNormal,
    finalExponent,
    overflow,
    overflowToInfinity: toInf,
    underflow: !normal && inexact,
    bits,
  };
}

function roundDyadic(
  sign: Sign,
  m: bigint,
  q: number,
  mode: RoundingModeId,
): RoundDetail {
  return q >= 0
    ? roundRational(sign, m << BigInt(q), ONE, mode)
    : roundRational(sign, m, ONE << BigInt(-q), mode);
}

function exceptionsOf(d: RoundDetail): string[] {
  const out: string[] = [];
  if (d.inexact) out.push("Inexact");
  if (d.overflow) out.push("Overflow");
  if (d.underflow) out.push("Underflow");
  return out;
}

function describeDecision(d: RoundDetail, mode: RoundingModeId): string {
  if (!d.inexact) {
    return "All discarded bits are zero, so the result is exact (no rounding needed).";
  }
  const place =
    d.guard === 1
      ? d.sticky === 1
        ? "more than half"
        : "exactly half"
      : "less than half";
  const head = `Guard = ${d.guard}, sticky = ${d.sticky}: the discarded part is ${place} of the last kept place. `;
  const odd = (d.kept & ONE) === ONE;
  let tail: string;
  switch (mode) {
    case "nearest-even":
      if (d.guard === 0) tail = "Below the halfway point, so truncate.";
      else if (d.sticky === 1) tail = "Above the halfway point, so round up (in magnitude).";
      else
        tail = odd
          ? "Exact tie and the last kept bit is 1 (odd), so round up to the even neighbour."
          : "Exact tie and the last kept bit is 0 (even), so keep it (truncate).";
      break;
    case "toward-zero":
      tail = "Rounding toward zero never increases the magnitude, so truncate.";
      break;
    case "toward-positive":
      tail =
        d.sign === 0
          ? "Positive result with non-zero discarded bits, so round up (in magnitude)."
          : "Negative result: rounding toward +infinity shrinks the magnitude, so truncate.";
      break;
    case "toward-negative":
      tail =
        d.sign === 1
          ? "Negative result with non-zero discarded bits, so round up (in magnitude)."
          : "Positive result: rounding toward -infinity shrinks the magnitude, so truncate.";
      break;
  }
  return head + tail;
}

function roundingStep(d: RoundDetail, mode: RoundingModeId): SolutionStep {
  const res = decode(d.bits);
  const rows: StepRow[] = [];

  rows.push({
    label: d.inSubnormalRange
      ? "Kept significand (denormalized)"
      : "Kept significand (24 bits)",
    value: `${fixedBinary(d.kept, 23, 1)} \u00D7 2^${d.inSubnormalRange ? -126 : d.exponent}`,
  });
  rows.push({ label: "Guard bit", value: String(d.guard) });
  rows.push({ label: "Sticky bit", value: String(d.sticky) });
  rows.push({ label: "Rounding mode", value: MODE_LABEL[mode] });
  rows.push({ label: "Decision", value: describeDecision(d, mode) });
  rows.push({
    label: "Rounded significand",
    value: fixedBinary(d.rounded, 23, d.carried ? 2 : 1),
  });

  if (d.carried) {
    rows.push({
      label: "Renormalize",
      value: `Rounding carried out of the significand (10.000\u2026). Shift right 1 place and increase the exponent: ${d.exponent} \u2192 ${d.finalExponent}.`,
    });
  } else if (d.promotedToNormal) {
    rows.push({
      label: "Renormalize",
      value:
        "Rounding carried the largest subnormal up to 2^-126, the smallest normal number (exponent field 1, fraction 0).",
    });
  } else {
    rows.push({ label: "Renormalize", value: "Not necessary." });
  }

  if (d.overflow) {
    rows.push({
      label: "Overflow / underflow",
      value: `Exponent ${d.finalExponent} is above 127: OVERFLOW. With "${MODE_LABEL[mode]}" the result is ${
        d.overflowToInfinity
          ? `${d.sign ? "-" : "+"}Infinity`
          : `the largest finite value (${d.sign ? "-" : "+"}3.4028235 \u00D7 10^38)`
      }.`,
    });
  } else if (d.inSubnormalRange) {
    rows.push({
      label: "Overflow / underflow",
      value: d.underflow
        ? "The result is in the subnormal range (below 2^-126) and inexact: UNDERFLOW."
        : "The result is in the subnormal range but exact, so no underflow exception is raised.",
    });
    rows.push({
      label: "Final exponent",
      value:
        res.kind === "zero"
          ? "Rounded all the way to zero (biased exponent 0)."
          : res.kind === "normal"
            ? biased(-126)
            : "-126 (biased exponent field 0, subnormal)",
    });
  } else {
    rows.push({
      label: "Overflow / underflow",
      value: "None: the exponent is within [-126, 127].",
    });
    rows.push({ label: "Final exponent", value: biased(d.finalExponent) });
  }

  const f = toBinaryFields(d.bits);
  rows.push({ label: "Result bit pattern", value: f.full });

  return {
    title: "Round and renormalize if necessary",
    summary: d.inexact
      ? "The exact result does not fit in 24 significant bits, so it is rounded."
      : "The exact result already fits in 24 significant bits.",
    rows,
  };
}
function normalizeStep(x: bigint, q: number, prov: number): SolutionStep {
  const e = q + bitLength(x) - 1;
  const delta = e - prov;
  const rows: StepRow[] = [
    { label: "Normalized (exact)", value: `${normalizedBinary(x)} \u00D7 2^${e}` },
    {
      label: "Shift",
      value:
        delta === 0
          ? "None needed: already of the form 1.xxx."
          : delta > 0
            ? `Shift right ${delta} place${delta === 1 ? "" : "s"}; exponent increases by ${delta}.`
            : `Shift left ${-delta} place${delta === -1 ? "" : "s"}; exponent decreases by ${-delta}.`,
    },
    { label: "Exponent", value: biased(e) },
  ];
  let summary: string;
  if (e > 127) {
    rows.push({
      label: "Range check",
      value: "Exponent is above 127: the result will OVERFLOW (resolved by the rounding mode in the next step).",
    });
    summary = "Overflow detected.";
  } else if (e < -126) {
    rows.push({
      label: "Range check",
      value: `Exponent is below -126: the result is in the subnormal range. Denormalize by shifting right ${-126 - e} more place${-126 - e === 1 ? "" : "s"} so the exponent becomes -126.`,
    });
    summary = "Possible underflow: the result is below the smallest normal number.";
  } else {
    rows.push({
      label: "Range check",
      value: "Exponent is within [-126, 127]: no overflow or underflow before rounding.",
    });
    summary = "Shift the result so it has the form 1.xxx \u00D7 2^e.";
  }
  return { title: "Normalize result and check for overflow/underflow", summary, rows };
}

interface Special {
  bits: number;
  reason: string;
  exceptions: string[];
}

function nanResult(a: Decoded, b: Decoded): Special {
  const src = a.kind === "nan" ? a : b;
  const signaling =
    (a.kind === "nan" && !a.quiet) || (b.kind === "nan" && !b.quiet);
  return {
    bits: (src.bits | 0x400000) >>> 0,
    reason:
      "An operand is NaN, so the result is NaN (the first NaN operand is propagated and quieted)." +
      (signaling ? " A signaling NaN also raises the invalid-operation exception." : ""),
    exceptions: signaling ? ["Invalid operation"] : [],
  };
}

function specialAdd(a: Decoded, b: Decoded, mode: RoundingModeId): Special | null {
  if (a.kind === "nan" || b.kind === "nan") return nanResult(a, b);
  const aInf = a.kind === "infinity";
  const bInf = b.kind === "infinity";
  if (aInf && bInf) {
    if (a.sign === b.sign) {
      return {
        bits: infBits(a.sign),
        reason: `${signChar(a.sign)}Infinity + ${signChar(b.sign)}Infinity (same sign) = ${signChar(a.sign)}Infinity.`,
        exceptions: [],
      };
    }
    return {
      bits: QNAN_BITS,
      reason: "+Infinity + -Infinity is an invalid operation, so the result is NaN.",
      exceptions: ["Invalid operation"],
    };
  }
  if (aInf || bInf) {
    const inf = aInf ? a : b;
    return {
      bits: infBits(inf.sign),
      reason: `Adding a finite number to ${signChar(inf.sign)}Infinity gives ${signChar(inf.sign)}Infinity.`,
      exceptions: [],
    };
  }
  const aZ = a.kind === "zero";
  const bZ = b.kind === "zero";
  if (aZ && bZ) {
    if (a.sign === b.sign) {
      return {
        bits: zeroBits(a.sign),
        reason: `${a.sign ? "-0" : "+0"} + ${b.sign ? "-0" : "+0"} (same sign) keeps the sign: ${a.sign ? "-0" : "+0"}.`,
        exceptions: [],
      };
    }
    const neg: Sign = mode === "toward-negative" ? 1 : 0;
    return {
      bits: zeroBits(neg),
      reason: `+0 + -0 is ${neg ? "-0 when rounding toward negative infinity" : "+0 in every other rounding mode"}.`,
      exceptions: [],
    };
  }
  if (aZ || bZ) {
    const other = aZ ? b : a;
    return {
      bits: other.bits,
      reason: "Adding zero returns the other operand unchanged (the sum is exact).",
      exceptions: [],
    };
  }
  return null;
}

function specialMul(a: Decoded, b: Decoded): Special | null {
  if (a.kind === "nan" || b.kind === "nan") return nanResult(a, b);
  const sign = (a.sign ^ b.sign) as Sign;
  const aInf = a.kind === "infinity";
  const bInf = b.kind === "infinity";
  const aZ = a.kind === "zero";
  const bZ = b.kind === "zero";
  if ((aInf && bZ) || (aZ && bInf)) {
    return {
      bits: QNAN_BITS,
      reason: "Infinity \u00D7 0 is an invalid operation, so the result is NaN.",
      exceptions: ["Invalid operation"],
    };
  }
  if (aInf || bInf) {
    return {
      bits: infBits(sign),
      reason: `Infinity \u00D7 a non-zero value is Infinity; the sign is the XOR of the operand signs (${a.sign} XOR ${b.sign} = ${sign}), so ${signChar(sign)}Infinity.`,
      exceptions: [],
    };
  }
  if (aZ || bZ) {
    return {
      bits: zeroBits(sign),
      reason: `Zero \u00D7 a finite value is zero; the sign is the XOR of the operand signs (${a.sign} XOR ${b.sign} = ${sign}), so ${sign ? "-0" : "+0"}.`,
      exceptions: [],
    };
  }
  return null;
}

interface Computation {
  steps: SolutionStep[];
  bits: number;
  exceptions: string[];
}

function addFinite(a: Decoded, b: Decoded, mode: RoundingModeId): Computation {
  const Ea = a.effExp;
  const Eb = b.effExp;
  const Ec = Math.max(Ea, Eb);
  const Emin = Math.min(Ea, Eb);
  const dmax = Ec - Emin;
  const F = 23 + dmax; 
  const IA = a.sig << BigInt(Ea - Emin);
  const IB = b.sig << BigInt(Eb - Emin);


  const step1: SolutionStep = {
    title: "Align binary points by matching exponents",
    summary:
      dmax === 0
        ? "Both operands already have the same exponent."
        : `The operand with the smaller exponent is shifted right by ${dmax} place${dmax === 1 ? "" : "s"}. No bits are discarded here; the extra low-order bits become the guard and sticky information in the rounding step.`,
    rows: [
      {
        label: "Operand A",
        value: `${signChar(a.sign)}${fixedBinary(a.sig, 23, 1)} \u00D7 2^${Ea}`,
      },
      {
        label: "Operand B",
        value: `${signChar(b.sign)}${fixedBinary(b.sig, 23, 1)} \u00D7 2^${Eb}`,
      },
      { label: "Common exponent", value: String(Ec) },
      {
        label: "Shift",
        value:
          dmax === 0
            ? "None (exponents are equal)."
            : `Shift ${Ea < Eb ? "A" : "B"} right by ${dmax} place${dmax === 1 ? "" : "s"}.`,
      },
      { label: "A aligned", value: `${fixedBinary(IA, F, 1)} \u00D7 2^${Ec}` },
      { label: "B aligned", value: `${fixedBinary(IB, F, 1)} \u00D7 2^${Ec}` },
    ],
  };

  const sameSign = a.sign === b.sign;
  let S: bigint;
  let sign: Sign;
  let work: string;
  if (sameSign) {
    S = IA + IB;
    sign = a.sign;
    work = `  ${fixedBinary(IA, F, 2)}\n+ ${fixedBinary(IB, F, 2)}\n= ${fixedBinary(S, F, 2)}`;
  } else if (IA > IB) {
    S = IA - IB;
    sign = a.sign;
    work = `  ${fixedBinary(IA, F, 2)}\n- ${fixedBinary(IB, F, 2)}\n= ${fixedBinary(S, F, 2)}`;
  } else if (IB > IA) {
    S = IB - IA;
    sign = b.sign;
    work = `  ${fixedBinary(IB, F, 2)}\n- ${fixedBinary(IA, F, 2)}\n= ${fixedBinary(S, F, 2)}`;
  } else {
    S = ZERO;
    sign = mode === "toward-negative" ? 1 : 0;
    work = `  ${fixedBinary(IA, F, 2)}\n- ${fixedBinary(IB, F, 2)}\n= ${fixedBinary(ZERO, F, 2)}`;
  }

  const step2: SolutionStep = {
    title: "Add significands",
    summary: sameSign
      ? "The operands have the same sign, so the aligned magnitudes are added."
      : "The operands have different signs, so the smaller aligned magnitude is subtracted from the larger.",
    rows: [
      {
        label: "Signs",
        value: `A is ${signChar(a.sign)}, B is ${signChar(b.sign)}`,
      },
      { label: "Work", value: work },
      {
        label: "Result sign",
        value:
          S === ZERO
            ? `${signChar(sign)} (exact cancellation gives ${sign ? "-0 when rounding toward negative infinity" : "+0 in every other rounding mode"})`
            : signChar(sign),
      },
      {
        label: "Exact significand",
        value: `${fixedBinary(S, F, 2)} \u00D7 2^${Ec}`,
      },
    ],
  };

  if (S === ZERO) {
    return {
      steps: [
        step1,
        step2,
        {
          title: "Normalize result and check for overflow/underflow",
          summary: "The magnitudes cancelled exactly, so the result is zero.",
          rows: [
            {
              label: "Result",
              value: "There is no leading 1 to normalize; the result is exactly zero.",
            },
          ],
        },
        {
          title: "Round and renormalize if necessary",
          summary: "The result is exact; no rounding is needed.",
          rows: [
            { label: "Result bit pattern", value: toBinaryFields(zeroBits(sign)).full },
          ],
        },
      ],
      bits: zeroBits(sign),
      exceptions: [],
    };
  }

  const step3 = normalizeStep(S, Ec - F, Ec);
  const detail = roundDyadic(sign, S, Ec - F, mode);
  return {
    steps: [step1, step2, step3, roundingStep(detail, mode)],
    bits: detail.bits,
    exceptions: exceptionsOf(detail),
  };
}

function multiplyFinite(a: Decoded, b: Decoded, mode: RoundingModeId): Computation {
  const Ea = a.effExp;
  const Eb = b.effExp;
  const sign = (a.sign ^ b.sign) as Sign;
  const P = a.sig * b.sig; 

  const note = (d: Decoded) =>
    d.kind === "subnormal" ? " (subnormal: field is 0, effective value 1)" : "";

  const step1: SolutionStep = {
    title: "Add exponents (E1 + E2 - 127 for biased exponents)",
    summary:
      "Adding two biased exponents counts the bias twice, so one bias (127) is subtracted.",
    rows: [
      { label: "Biased E1", value: `${Ea + 127}${note(a)}` },
      { label: "Biased E2", value: `${Eb + 127}${note(b)}` },
      {
        label: "E1 + E2 - 127",
        value: `${Ea + 127} + ${Eb + 127} - 127 = ${Ea + Eb + 127}`,
      },
      { label: "Unbiased exponent", value: String(Ea + Eb) },
    ],
  };

  const step2: SolutionStep = {
    title: "Multiply significands",
    summary:
      "The two 24-bit significands are multiplied exactly, giving up to 48 bits (46 fraction bits).",
    rows: [
      { label: "Significand A", value: fixedBinary(a.sig, 23, 1) },
      { label: "Significand B", value: fixedBinary(b.sig, 23, 1) },
      {
        label: "Product",
        value: `${fixedBinary(P, 46, 2)} \u00D7 2^${Ea + Eb}`,
      },
    ],
  };

  const step3 = normalizeStep(P, Ea + Eb - 46, Ea + Eb);
  const detail = roundDyadic(sign, P, Ea + Eb - 46, mode);
  const step4 = roundingStep(detail, mode);

  const step5: SolutionStep = {
    title: "Determine the result sign from the operand signs",
    summary: "The result is negative only when exactly one operand is negative (XOR).",
    rows: [
      { label: "Operand signs", value: `A = ${a.sign}, B = ${b.sign}` },
      {
        label: "Result sign",
        value: `${a.sign} XOR ${b.sign} = ${sign} (${sign ? "negative" : "positive"})`,
      },
    ],
  };

  return {
    steps: [step1, step2, step3, step4, step5],
    bits: detail.bits,
    exceptions: exceptionsOf(detail),
  };
}

type ParsedOperand =
  | { ok: true; decoded: Decoded; summary: OperandSummary }
  | { ok: false; error: string };

type Conversion =
  | { ok: true; bits: number; notes: string[] }
  | { ok: false; error: string };

const MAX_INPUT_LENGTH = 500;

function convertDecimal(text: string, mode: RoundingModeId): Conversion {
  const special = /^([+-]?)(inf|infinity|nan)$/i.exec(text);
  if (special) {
    const sign: Sign = special[1] === "-" ? 1 : 0;
    if (special[2].toLowerCase() === "nan") {
      return {
        ok: true,
        bits: ((sign << 31) | QNAN_BITS) >>> 0,
        notes: ["Special value entered directly (quiet NaN)."],
      };
    }
    return { ok: true, bits: infBits(sign), notes: ["Special value entered directly."] };
  }

  const m = /^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:e([+-]?\d+))?$/i.exec(text);
  if (!m) {
    return {
      ok: false,
      error:
        'is not a valid decimal number. Use forms like 12.5, -0.1, 1.5e-3, Infinity or NaN.',
    };
  }
  const sign: Sign = m[1] === "-" ? 1 : 0;
  const intDigits = m[2] ?? "0";
  const fracDigits = m[3] ?? m[4] ?? "";
  const expRaw = m[5] === undefined ? 0 : Number(m[5]);
  const exp = Math.max(-1000000, Math.min(1000000, expRaw));

  const digits = (intDigits + fracDigits).replace(/^0+/, "");
  if (digits === "") {
    return { ok: true, bits: zeroBits(sign), notes: ["Entered value is zero."] };
  }
  const exp10 = exp - fracDigits.length;
  const magnitude = digits.length + exp10; 

  let num: bigint;
  let den: bigint;
  if (magnitude > 100) {
    num = TEN ** BigInt(100);
    den = ONE;
  } else if (magnitude < -100) {
    num = ONE;
    den = TEN ** BigInt(100);
  } else if (exp10 >= 0) {
    num = BigInt(digits) * TEN ** BigInt(exp10);
    den = ONE;
  } else {
    num = BigInt(digits);
    den = TEN ** BigInt(-exp10);
  }

  const d = roundRational(sign, num, den, mode);
  const notes: string[] = [];
  if (!d.inexact) {
    notes.push("Exactly representable in binary32.");
  } else {
    notes.push(
      `Not exactly representable; rounded using "${MODE_LABEL[mode]}" (guard ${d.guard}, sticky ${d.sticky}).`,
    );
  }
  if (d.overflow) {
    notes.push(
      d.overflowToInfinity
        ? "The magnitude is too large for binary32: converted to infinity."
        : "The magnitude is too large for binary32: converted to the largest finite value.",
    );
  }
  if (d.underflow) {
    notes.push("The magnitude is below the normal range: the converted value is subnormal or zero.");
  }
  return { ok: true, bits: d.bits, notes };
}

function parseOperand(
  label: string,
  raw: string,
  format: OperandFormat,
  mode: RoundingModeId,
): ParsedOperand {
  const text = raw.trim();
  if (text === "") return { ok: false, error: `${label}: enter a value.` };
  if (text.length > MAX_INPUT_LENGTH) {
    return { ok: false, error: `${label}: the input is too long.` };
  }

  let bits: number;
  const notes: string[] = [];

  if (format === "IEEE-754 hex") {
    const cleaned = text.replace(/[\s_]/g, "").replace(/^0x/i, "");
    if (!/^[0-9a-fA-F]{8}$/.test(cleaned)) {
      return {
        ok: false,
        error: `${label}: an IEEE-754 binary32 hex value must have exactly 8 hexadecimal digits, e.g. 0x41480000.`,
      };
    }
    bits = parseInt(cleaned, 16) >>> 0;
  } else {
    const conv = convertDecimal(text, mode);
    if (!conv.ok) return { ok: false, error: `${label}: "${text}" ${conv.error}` };
    bits = conv.bits;
    notes.push(...conv.notes);
  }

  const decoded = decode(bits);
  return {
    ok: true,
    decoded,
    summary: {
      label,
      entered: text,
      format,
      type: typeLabel(decoded),
      bits: toBinaryFields(bits),
      hex: toHex(bits),
      decimal: exactDecimal(decoded),
      notes,
    },
  };
}

export interface OperandInput {
  value: string;
  format: OperandFormat;
}

export function performArithmetic(
  operation: ArithmeticOperation,
  first: OperandInput,
  second: OperandInput,
  mode: RoundingModeId,
): ArithmeticOutcome {
  const pa = parseOperand("First operand", first.value, first.format, mode);
  if (!pa.ok) return pa;
  const pb = parseOperand("Second operand", second.value, second.format, mode);
  if (!pb.ok) return pb;

  const a = pa.decoded;
  const b = pb.decoded;

  const special = operation === "Addition" ? specialAdd(a, b, mode) : specialMul(a, b);

  let steps: SolutionStep[];
  let bits: number;
  let exceptions: string[];
  let specialCase: string | null = null;

  if (special) {
    specialCase = special.reason;
    bits = special.bits;
    exceptions = special.exceptions;
    steps = [
      {
        title: "Special case",
        summary: "The regular align/normalize/round procedure does not apply.",
        rows: [
          { label: "Operand types", value: `${typeLabel(a)} and ${typeLabel(b)}` },
          { label: "Rule", value: special.reason },
          { label: "Result bit pattern", value: toBinaryFields(bits).full },
        ],
      },
    ];
  } else {
    const comp =
      operation === "Addition"
        ? addFinite(a, b, mode)
        : multiplyFinite(a, b, mode);
    steps = comp.steps;
    bits = comp.bits;
    exceptions = comp.exceptions;
  }

  const r = decode(bits);
  return {
    ok: true,
    operation,
    roundingMode: MODE_LABEL[mode],
    operands: [pa.summary, pb.summary],
    specialCase,
    steps,
    result: {
      type: typeLabel(r),
      bits: toBinaryFields(bits),
      hex: toHex(bits),
      decimal: exactDecimal(r),
    },
    exceptions,
  };
}
