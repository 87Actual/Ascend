import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  formatCardChargeStatus,
  formatInvoiceStatus,
  formatIsoDate,
  formatMinutesAsHours,
  formatMoneyCents,
  formatSavingKind,
} from "../../web/src/lib/format.ts";
import { contrastTextForBrand, isValidHexColor, monogramForName } from "../../web/src/lib/tokens.ts";

test("formatMoneyCents formats whole cents accurately and rejects decimals", () => {
  assert.equal(formatMoneyCents(0), "$0");
  assert.equal(formatMoneyCents(210000), "$2,100");
  assert.equal(formatMoneyCents(1463000), "$14,630");
  assert.equal(formatMoneyCents(168050), "$1,680.50");
  assert.equal(formatMoneyCents(-42000), "-$420");
  assert.throws(() => formatMoneyCents(12.5), RangeError);
});

test("formatMinutesAsHours formats whole minutes accurately and rejects non-integers", () => {
  assert.equal(formatMinutesAsHours(60), "1 hour");
  assert.equal(formatMinutesAsHours(90), "1.5 hours");
  assert.equal(formatMinutesAsHours(120), "2 hours");
  assert.throws(() => formatMinutesAsHours(-10), RangeError);
  assert.throws(() => formatMinutesAsHours(1.5), RangeError);
});

test("formatIsoDate and status label helpers render plain English", () => {
  assert.equal(formatIsoDate("2027-01-14"), "Jan 14");
  assert.equal(formatIsoDate("2027-01-14", true), "Jan 14, 2027");
  assert.equal(formatIsoDate("2026-12-29T18:00:00Z"), "Dec 29");
  assert.equal(formatInvoiceStatus("due"), "Due");
  assert.equal(formatCardChargeStatus("needs_approval"), "Needs approval");
  assert.equal(formatCardChargeStatus("paid"), "Paid by card");
  assert.equal(formatSavingKind("warranty"), "Warranty recovered");
});

test("brand token helpers validate hex, compute readable text contrast, and build monograms", () => {
  assert.equal(isValidHexColor("#1746d1"), true);
  assert.equal(isValidHexColor("blue"), false);
  assert.equal(contrastTextForBrand("#1746d1"), "#ffffff");
  assert.equal(contrastTextForBrand("#f7e018"), "#101418");
  assert.equal(monogramForName("Your Company"), "YC");
  assert.equal(monogramForName("Halyard"), "H");
});

test("design/tokens.json parses cleanly with a valid hex brand color", () => {
  const tokens = JSON.parse(readFileSync("design/tokens.json", "utf8"));
  assert.equal(typeof tokens.brand.name, "string");
  assert.ok(tokens.brand.name.length > 0);
  assert.equal(isValidHexColor(tokens.brand.color), true);
});

test("tokens.css defines luxury contrasting fonts, champagne-gold shimmer, and uniform 8px spacing scale", () => {
  const css = readFileSync("web/src/styles/tokens.css", "utf8");
  assert.match(css, /--font-luxury:.*Cormorant Garamond/);
  assert.match(css, /--font-ui:.*Plus Jakarta Sans/);
  assert.match(css, /@keyframes champagneShimmer/);
  assert.match(css, /\[data-selected="true"\]/);
  assert.match(css, /--space-2:\s*8px;/);
  assert.match(css, /--space-6:\s*24px;/);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
});

test("shareable desktop and mobile prototype preview builds as a self-contained offline artifact with zero third-party calls", () => {
  const html = readFileSync("prototype/shareable-preview.html", "utf8");
  assert.match(html, /id="frame-desktop"/);
  assert.match(html, /id="frame-mobile"/);
  assert.match(html, /Desktop \+ Mobile/);
  assert.match(html, /Obsidian Dark/);
  assert.match(html, /Porcelain Light/);
  assert.match(html, /data:font\/woff2;base64,/);
  assert.doesNotMatch(html, /fonts\.googleapis\.com|fonts\.gstatic\.com/);
  assert.doesNotMatch(html, /localStorage|sessionStorage|indexedDB/);
});
