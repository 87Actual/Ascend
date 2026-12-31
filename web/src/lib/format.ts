/**
 * Formatting helpers strictly operating on whole cents (money), whole minutes (time), and YYYY-MM-DD dates.
 */

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function formatMoneyCents(cents: number): string {
  if (!Number.isInteger(cents)) {
    throw new RangeError("Money must be provided in whole cents.");
  }
  const negative = cents < 0;
  const abs = Math.abs(cents);
  const dollars = Math.floor(abs / 100);
  const remainder = abs % 100;
  const whole = dollars.toLocaleString("en-US");
  const suffix = remainder === 0 ? "" : `.${String(remainder).padStart(2, "0")}`;
  return `${negative ? "-$" : "$"}${whole}${suffix}`;
}

export function formatMinutesAsHours(minutes: number): string {
  if (!Number.isInteger(minutes) || minutes < 0) {
    throw new RangeError("Time must be provided in non-negative whole minutes.");
  }
  const hours = minutes / 60;
  const rounded = Math.round(hours * 100) / 100;
  return `${rounded} ${rounded === 1 ? "hour" : "hours"}`;
}

export function formatIsoDate(isoDateOrTimestamp: string, includeYear = false): string {
  const datePart = isoDateOrTimestamp.slice(0, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(datePart);
  if (!match) {
    return isoDateOrTimestamp;
  }
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  const day = Number(match[3]);
  const monthName = MONTHS[monthIdx];
  if (!monthName) {
    return isoDateOrTimestamp;
  }
  return includeYear ? `${monthName} ${day}, ${year}` : `${monthName} ${day}`;
}

export function formatInvoiceStatus(status: "due" | "processing" | "paid" | "void"): string {
  switch (status) {
    case "due":
      return "Due";
    case "processing":
      return "Processing";
    case "paid":
      return "Paid";
    case "void":
      return "Void";
  }
}

export function formatCardChargeStatus(
  status: "needs_approval" | "approved" | "declined" | "paid",
): string {
  switch (status) {
    case "needs_approval":
      return "Needs approval";
    case "approved":
      return "Approved";
    case "declined":
      return "Declined";
    case "paid":
      return "Paid by card";
  }
}

export function formatSavingKind(kind: "warranty" | "parts" | "service" | "estimate"): string {
  switch (kind) {
    case "warranty":
      return "Warranty recovered";
    case "parts":
      return "Parts";
    case "service":
      return "Service";
    case "estimate":
      return "Estimate";
  }
}
