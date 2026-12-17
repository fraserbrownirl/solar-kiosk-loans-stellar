export const TOKEN_DECIMALS = 7;
export const TOKEN_SCALE = 10_000_000n;

export function parseToken(value: string): bigint {
  const normalized = value.trim();
  if (!/^\d+(\.\d{0,7})?$/.test(normalized)) {
    throw new Error("Enter a non-negative amount with at most 7 decimal places");
  }
  const [whole = "0", fraction = ""] = normalized.split(".");
  return BigInt(whole) * TOKEN_SCALE + BigInt(fraction.padEnd(7, "0") || "0");
}

export function formatToken(
  baseUnits: string | bigint,
  decimals = 2,
): string {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 7) {
    throw new Error("Display decimals must be between 0 and 7");
  }
  const value = BigInt(baseUnits);
  const negative = value < 0;
  const absolute = negative ? -value : value;
  const whole = absolute / TOKEN_SCALE;
  const fraction = (absolute % TOKEN_SCALE)
    .toString()
    .padStart(7, "0")
    .slice(0, decimals);
  return `${negative ? "-" : ""}${whole.toLocaleString("en-US")}${decimals ? `.${fraction}` : ""}`;
}

export function formatKwh(wh: string | bigint, decimals = 1): string {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 3) {
    throw new Error("Energy display decimals must be between 0 and 3");
  }
  const value = BigInt(wh);
  const negative = value < 0;
  const absolute = negative ? -value : value;
  const factor = 10n ** BigInt(decimals);
  const scaled = (absolute * factor) / 1000n;
  const whole = scaled / factor;
  const fraction = decimals
    ? `.${(scaled % factor).toString().padStart(decimals, "0")}`
    : "";
  return `${negative ? "-" : ""}${whole.toLocaleString("en-US")}${fraction}`;
}

export function tokenInputValue(baseUnits: string | bigint): string {
  const value = BigInt(baseUnits);
  const whole = value / TOKEN_SCALE;
  const fraction = (value % TOKEN_SCALE).toString().padStart(7, "0").replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole.toString();
}

export function percentage(numerator: string | bigint, denominator: string | bigint): number {
  const divisor = BigInt(denominator);
  if (divisor === 0n) return 0;
  return Number((BigInt(numerator) * 10_000n) / divisor) / 100;
}
