import { formatToken, type LoanView } from "@solar/shared";

/** Keeps at least two decimals without hiding small rates or partial payments. */
export function invoiceAmount(value: string | bigint): string {
  return formatToken(value, 7).replace(/(\.\d{2}\d*?)0+$/, "$1");
}

export function shortAddress(address: string): string {
  return address ? `${address.slice(0, 5)}…${address.slice(-4)}` : "";
}

export function loanName(loan: Pick<LoanView, "id" | "display_name">): string {
  return loan.display_name || `Solar kiosk #${loan.id}`;
}

export function loanPlace(loan: Pick<LoanView, "town" | "country">): string {
  return loan.town && loan.country ? `${loan.town}, ${loan.country}` : "Solar charging kiosk";
}

/** A reporting day or week. These are UTC midnights, so the viewer's time zone must not apply. */
export function utcDate(seconds: number, month?: "short" | "long"): string {
  return new Date(seconds * 1000).toLocaleDateString(undefined, {
    ...(month ? { month, day: "numeric", year: "numeric" } : {}),
    timeZone: "UTC",
  });
}

/** Returns a photo URL that is safe inside a CSS `url()`, or null. */
export function safePhotoUrl(raw: string): string | null {
  if (!raw || /[\s"'()\\<>]/.test(raw)) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    return parsed.href;
  } catch {
    return null;
  }
}
