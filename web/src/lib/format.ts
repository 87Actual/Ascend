/**
 * Formatting helpers strictly operating on whole cents (money) and whole minutes (time).
 */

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
