import type { components } from "./schema.js";
import type { DesignTokens } from "../lib/tokens.js";

export type Brand = components["schemas"]["Brand"];
export type ApiErrorShape = components["schemas"]["Error"];

export class PortalApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId: string;

  constructor(status: number, body: Partial<ApiErrorShape>) {
    super(body.message ?? "Something went wrong. Please try again.");
    this.name = "PortalApiError";
    this.status = status;
    this.code = body.code ?? "server_error";
    this.requestId = body.requestId ?? "";
  }
}

export async function fetchDesignTokens(): Promise<DesignTokens> {
  const res = await fetch("/design/tokens.json", { cache: "no-store" });
  if (!res.ok) {
    throw new PortalApiError(res.status, {
      code: "server_error",
      message: "Could not load design tokens.",
    });
  }
  return (await res.json()) as DesignTokens;
}

export async function fetchBrand(): Promise<Brand> {
  const res = await fetch("/api/v1/brand", { cache: "no-store" });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as Partial<ApiErrorShape>;
    throw new PortalApiError(res.status, body);
  }
  return (await res.json()) as Brand;
}
