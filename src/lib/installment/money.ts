/**
 * Exact integer paisa arithmetic module (1 PKR = 100 paisa).
 * All monetary math uses BigInt to guarantee zero floating-point rounding drift.
 */

const DECIMAL_RE = /^-?\d+(?:\.\d{1,2})?$/;

/**
 * Parse a PKR monetary value (string or number) into exact integer paisa.
 * Rejects values with more than 2 decimal places or non-finite inputs.
 */
export function toPaisa(value: string | number | bigint): bigint {
  if (typeof value === "bigint") {
    return value;
  }

  const normalized =
    typeof value === "number"
      ? (() => {
          if (!Number.isFinite(value)) {
            throw new Error(`Invalid non-finite monetary amount: ${value}`);
          }
          // Format cleanly avoiding scientific notation for normal ERP magnitudes
          const s = value.toString();
          if (s.includes("e") || s.includes("E")) {
            return value.toFixed(2);
          }
          return s;
        })()
      : value.trim().replaceAll(",", "");

  if (!DECIMAL_RE.test(normalized)) {
    throw new Error(
      `Invalid PKR amount "${value}". Must be a valid number with at most 2 decimal places.`
    );
  }

  const isNegative = normalized.startsWith("-");
  const unsigned = isNegative ? normalized.slice(1) : normalized;
  const [wholePart = "0", fracPart = ""] = unsigned.split(".");
  const paddedFrac = fracPart.padEnd(2, "0");
  const paisa = BigInt(wholePart) * 100n + BigInt(paddedFrac);
  return isNegative ? -paisa : paisa;
}

/**
 * Parse a percentage (e.g. 20, "20.5", "12.25") into exact basis points (1% = 100 bps).
 */
export function toBasisPoints(pct: string | number): bigint {
  const normalized =
    typeof pct === "number"
      ? (() => {
          if (!Number.isFinite(pct)) {
            throw new Error(`Invalid percentage: ${pct}`);
          }
          return pct.toString();
        })()
      : pct.trim();

  if (!DECIMAL_RE.test(normalized)) {
    throw new Error(
      `Invalid percentage "${pct}". Must have at most 2 decimal places.`
    );
  }

  const isNegative = normalized.startsWith("-");
  const unsigned = isNegative ? normalized.slice(1) : normalized;
  const [wholePart = "0", fracPart = ""] = unsigned.split(".");
  const bps = BigInt(wholePart) * 100n + BigInt(fracPart.padEnd(2, "0"));
  return isNegative ? -bps : bps;
}

/**
 * Convert integer paisa to a fixed 2-decimal string (e.g. 123456n -> "1234.56").
 */
export function formatPaisaDecimal(paisa: bigint): string {
  const isNegative = paisa < 0n;
  const abs = isNegative ? -paisa : paisa;
  const whole = abs / 100n;
  const frac = (abs % 100n).toString().padStart(2, "0");
  return `${isNegative ? "-" : ""}${whole.toString()}.${frac}`;
}

/**
 * Format basis points back to 2-decimal percentage string (e.g. 2000n -> "20.00").
 */
export function formatBpsDecimal(bps: bigint): string {
  return formatPaisaDecimal(bps);
}

/**
 * Convert integer paisa to a JavaScript number (for chart/input display only — never for math).
 */
export function fromPaisa(paisa: bigint): number {
  return Number(formatPaisaDecimal(paisa));
}

/**
 * Format PKR value for UI / PDF display with thousands separators and exact 2 decimals.
 * Example: 12500050n -> "PKR 125,000.50"
 */
export function formatPKR(
  value: string | number | bigint,
  options?: { includeSymbol?: boolean }
): string {
  const includeSymbol = options?.includeSymbol ?? true;
  const paisa = toPaisa(value);
  const isNegative = paisa < 0n;
  const abs = isNegative ? -paisa : paisa;
  const wholeStr = (abs / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const fracStr = (abs % 100n).toString().padStart(2, "0");
  const formatted = `${isNegative ? "-" : ""}${wholeStr}.${fracStr}`;
  return includeSymbol ? `PKR ${formatted}` : formatted;
}

/**
 * Exact integer division with half-up rounding (matches PostgreSQL round() for positive values).
 */
export function roundDivHalfUp(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) {
    throw new Error("Denominator must be positive");
  }
  const isNegative = numerator < 0n;
  const absNum = isNegative ? -numerator : numerator;
  const quotient = absNum / denominator;
  const remainder = absNum % denominator;
  const rounded = remainder * 2n >= denominator ? quotient + 1n : quotient;
  return isNegative ? -rounded : rounded;
}
