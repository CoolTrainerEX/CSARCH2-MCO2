export interface BinConversion {
    signBit: "0" | "1"; // Sign bit (S): 0 = positive, 1 = negative
    expBits: string;    // Exponent representation (e'): 8-bit biased exponent (e + 127)
    fracBits: string;   // Fraction part of significand (f): 23 bits
    fullBits: string;   // 32-bit IEEE-754 single-precision format: S e' f
    hex: string;        // 8-digit hexadecimal representation
    storedDec: string;  // Exact decimal value stored by the float
    type:
        | "Normalized"
        | "Denormalized"
        | "+0 (Positive Zero)"
        | "-0 (Negative Zero)"
        | "+Infinity"
        | "-Infinity"
        | "qNaN"
        | "sNaN";
}

export type ConversionResponse =
    | { ok: true; data: BinConversion }
    | { ok: false; error: string };

const MAX_DEC_EXP = 45;
const MIN_DEC_EXP = -50;

// Calculates the exact decimal value represented by the binary conversion
function getStoredDecVal(
    signBit: "0" | "1",
    expBits: string,
    fracBits: string,
): string {
    const exp = parseInt(expBits, 2);
    const mantissa = BigInt(`0b${fracBits}`);
    const signPrefix = signBit === "1" ? "-" : "";

    if(exp === 255)
        return mantissa === BigInt(0) ? `${signPrefix}Infinity` : "NaN";

    if(exp === 0 && mantissa === BigInt(0))
        return `${signPrefix}0`;

    const isSubnormal = exp === 0;
    const unbiasedExp = isSubnormal ? -126 : exp - 127;
    const significand = isSubnormal ? mantissa : (BigInt(1) << BigInt(23)) | mantissa;

    const shift = unbiasedExp - 23;

    if(shift >= 0) {
        const exactInt = significand << BigInt(shift);
        return `${signPrefix}${exactInt.toString(10)}`;
    }

    const k = -shift;
    const scaledDigits = (significand * BigInt(5) ** BigInt(k)).toString(10);
    const padded = scaledDigits.padStart(k + 1, "0");
    const intPart = padded.slice(0, padded.length - k);
    const fracPart = padded.slice(padded.length - k).replace(/0+$/, "");

    return fracPart.length > 0
        ? `${signPrefix}${intPart}.${fracPart}`
        : `${signPrefix}${intPart}`;
}

// Builds the result object
function buildResult(
    signBit: "0" | "1",
    expBits: string,
    fracBits: string,
    type: BinConversion["type"],
): ConversionResponse {
    const raw32 = `${signBit}${expBits}${fracBits}`;
    const hex = BigInt(`0b${raw32}`)
        .toString(16)
        .toUpperCase()
        .padStart(8, "0");

    return {
        ok: true,
        data: {
            signBit,
            expBits,
            fracBits,
            fullBits: `${signBit} ${expBits} ${fracBits}`,
            hex,
            storedDec: getStoredDecVal(signBit, expBits, fracBits),
            type,
        },
    };
}

// Converts the decimal to binary single-precision format.
export function convertDecToBin32(rawInput: string): ConversionResponse {
    const trimmed = rawInput.trim();
    if(!trimmed) {
        return {
            ok: false,
            error: "Enter a decimal number or special keyword (e.g., 12.50, -0, Infinity, NaN).",
        };
    }

    const lower = trimmed.toLowerCase();

    // Special cases: e' = 1111 1111 (+Infinity, -Infinity, sNaN, qNaN)
    if(lower === "infinity" || lower === "+infinity" || lower === "inf" || lower === "+inf") {
        return buildResult("0", "11111111", "0".repeat(23), "+Infinity");
    }
    if(lower === "-infinity" || lower === "-inf") {
        return buildResult("1", "11111111", "0".repeat(23), "-Infinity");
    }
    if(lower === "snan") {
        return buildResult("0", "11111111", "01" + "0".repeat(21), "sNaN");
    }
    if(lower === "nan" || lower === "qnan" || lower === "+nan" || lower === "-nan") {
        return buildResult("0", "11111111", "1" + "0".repeat(22), "qNaN");
    }

    // Parse decimal sign, integer digits, and fractional digits
    const match = trimmed.match(/^([+-])?(?:(\d+)(?:\.(\d*))?|\.(\d+))$/);
    if(!match) {
        return {
            ok: false,
            error: `Invalid decimal format: "${rawInput}". Use standard decimals, Infinity, sNaN, or qNaN.`,
        };
    }

    const signBit: "0" | "1" = match[1] === "-" ? "1" : "0";
    const intDigits = match[2] ?? "";
    const fracDigits = match[3] ?? match[4] ?? "";

    const significantDigits = `${intDigits}${fracDigits}`.replace(/^0+/, "");

    // Special case: +0 / -0 if e' = 0000 0000 and f = 0
    if(significantDigits.length === 0) {
        return buildResult(
            signBit,
            "00000000",
            "0".repeat(23),
            signBit === "1" ? "-0 (Negative Zero)" : "+0 (Positive Zero)",
        );
    }

    const scale10 = -fracDigits.length;
    const approxMagnitude10 = significantDigits.length + scale10;

    if(approxMagnitude10 > MAX_DEC_EXP) {
        return buildResult(signBit, "11111111", "0".repeat(23), signBit === "1" ? "-Infinity" : "+Infinity");
    }
    if(approxMagnitude10 < MIN_DEC_EXP) {
        return buildResult(signBit, "00000000", "0".repeat(23), signBit === "1" ? "-0 (Negative Zero)" : "+0 (Positive Zero)");
    }

    // Express magnitude as an exact fraction before converting to base-2 scientific notation
    const digitsBig = BigInt(significantDigits);
    const numerator = scale10 >= 0 ? digitsBig * BigInt(10) ** BigInt(scale10) : digitsBig;
    const denominator = scale10 < 0 ? BigInt(10) ** BigInt(-scale10) : BigInt(1);

    // Find e so significand normalizes to 1.f x 2^e
    let e = numerator.toString(2).length - denominator.toString(2).length;
    if(e >= 0) {
        while(denominator << BigInt(e + 1) <= numerator) e++;
        while(denominator << BigInt(e) > numerator) e--;
    } else {
        while(numerator << BigInt(-e) < denominator) e--;
        while(numerator << BigInt(-(e + 1)) >= denominator) e++;
    }

    // Special case: +/-Infinity (e' = 1111 1111)
    if(e > 127) {
        return buildResult(signBit, "11111111", "0".repeat(23), signBit === "1" ? "-Infinity" : "+Infinity");
    }

    // Special case: peg exponent to -126, e' = 0000 0000, shift significand
    if(e < -126) {
        const scaledNum = numerator << BigInt(149);
        let quotient = scaledNum / denominator;
        const remainder = scaledNum % denominator;

        const twiceRem = remainder * BigInt(2);
        if(twiceRem > denominator || (twiceRem === denominator && (quotient & BigInt(1)) === BigInt(1))) {
            quotient += BigInt(1);
        }

        if(quotient === BigInt(1) << BigInt(23)) {
            return buildResult(signBit, "00000001", "0".repeat(23), "Normalized");
        }

        const fracBits = quotient.toString(2).padStart(23, "0");
        return buildResult(
            signBit,
            "00000000",
            fracBits,
            quotient === BigInt(0) ? (signBit === "1" ? "-0 (Negative Zero)" : "+0 (Positive Zero)") : "Denormalized",
        );
    }

    // Normalized format (1.f x 2^e): compute e' = e + 127 and extract 23-bit fraction f
    const shift = 23 - e;
    const scaledNum = shift >= 0 ? numerator << BigInt(shift) : numerator;
    const scaledDen = shift < 0 ? denominator << BigInt(-shift) : denominator;

    let quotient = scaledNum / scaledDen;
    const remainder = scaledNum % scaledDen;

    const twiceRem = remainder * BigInt(2);
    if(twiceRem > scaledDen || (twiceRem === scaledDen && (quotient & BigInt(1)) === BigInt(1))) {
        quotient += BigInt(1);
    }

    if(quotient === BigInt(1) << BigInt(24)) {
        quotient >>= BigInt(1);
        e += 1;
        if(e > 127) {
            return buildResult(signBit, "11111111", "0".repeat(23), signBit === "1" ? "-Infinity" : "+Infinity");
        }
    }

    const expBits = (e + 127).toString(2).padStart(8, "0");
    const fracBits = (quotient & ((BigInt(1) << BigInt(23)) - BigInt(1))).toString(2).padStart(23, "0");

    return buildResult(signBit, expBits, fracBits, "Normalized");
}
