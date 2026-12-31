export interface DesignTokens {
  brand: {
    name: string;
    color: string;
    logo: string | null;
    textOnBrand?: string;
  };
  color?: Record<string, [string, string]>;
  shape?: {
    button?: string;
    card?: string;
    dialog?: string;
  };
  layout?: {
    contentWidth?: string;
  };
}

export function isValidHexColor(value: string): boolean {
  return /^#[0-9a-f]{6}$/i.test(value);
}

/**
 * Computes WCAG relative luminance and picks white or #101418 for strong text contrast on a brand color.
 */
export function contrastTextForBrand(hex: string): "#ffffff" | "#101418" {
  if (!isValidHexColor(hex)) {
    return "#ffffff";
  }
  const channels = [1, 3, 5].map((idx) => {
    const v = Number.parseInt(hex.slice(idx, idx + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * (channels[0] ?? 0) + 0.7152 * (channels[1] ?? 0) + 0.0722 * (channels[2] ?? 0);
  return luminance > 0.18 ? "#101418" : "#ffffff";
}

export function monogramForName(name: string): string {
  const letters = name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word[0] ?? "")
    .join("")
    .slice(0, 2)
    .toUpperCase();
  return letters || "OP";
}

export function applyDesignTokens(tokens: DesignTokens, root: HTMLElement = document.documentElement): void {
  const color = isValidHexColor(tokens.brand.color) ? tokens.brand.color.toLowerCase() : "#1746d1";
  const onBrand = contrastTextForBrand(color);

  root.style.setProperty("--brand", color);
  root.style.setProperty("--on-brand", onBrand);
  if (onBrand === "#101418") {
    root.style.setProperty("--link", "var(--ink)");
  } else {
    root.style.removeProperty("--link");
  }

  const pairs: Array<[keyof NonNullable<DesignTokens["color"]>, string, string]> = [
    ["background", "--bg-light", "--bg-dark"],
    ["text", "--ink-light", "--ink-dark"],
    ["quietText", "--quiet-light", "--quiet-dark"],
    ["line", "--line-light", "--line-dark"],
    ["softPanel", "--soft-light", "--soft-dark"],
    ["sky", "--sky-light", "--sky-dark"],
    ["good", "--good-light", "--good-dark"],
    ["goodPanel", "--good-bg-light", "--good-bg-dark"],
    ["attention", "--attention-light", "--attention-dark"],
    ["attentionPanel", "--attention-bg-light", "--attention-bg-dark"],
  ];

  if (tokens.color) {
    for (const [key, lightVar, darkVar] of pairs) {
      const pair = tokens.color[key];
      if (pair && pair.length === 2) {
        root.style.setProperty(lightVar, pair[0]);
        root.style.setProperty(darkVar, pair[1]);
      }
    }
  }

  if (tokens.shape?.button) root.style.setProperty("--radius-button", tokens.shape.button);
  if (tokens.shape?.card) root.style.setProperty("--radius-card", tokens.shape.card);
  if (tokens.shape?.dialog) root.style.setProperty("--radius-dialog", tokens.shape.dialog);
  if (tokens.layout?.contentWidth) root.style.setProperty("--content-width", tokens.layout.contentWidth);
}
