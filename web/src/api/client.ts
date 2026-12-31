import type { components } from "./schema.js";
import type { DesignTokens } from "../lib/tokens.js";

export type Brand = components["schemas"]["Brand"];
export type ApiErrorShape = components["schemas"]["Error"];
export type Me = components["schemas"]["Me"];
export type Client = components["schemas"]["Client"];
export type Agreement = components["schemas"]["Agreement"];
export type Permission = components["schemas"]["Permission"];
export type Aircraft = components["schemas"]["Aircraft"];
export type Invoice = components["schemas"]["Invoice"];
export type InvoiceLine = components["schemas"]["InvoiceLine"];
export type CardCharge = components["schemas"]["CardCharge"];
export type Saving = components["schemas"]["Saving"];
export type SavingsSummary = components["schemas"]["SavingsSummary"];
export type Report = components["schemas"]["Report"];
export type Thread = components["schemas"]["Thread"];
export type Message = components["schemas"]["Message"];
export type NewThread = components["schemas"]["NewThread"];

export interface DevPersonSummary {
  personId: string;
  name: string;
  label: string;
  isManager: boolean;
}

export interface StartPaymentResponse {
  paymentId: string;
  checkoutUrl: string;
}

export interface DocumentLinkResponse {
  url: string;
  expiresAt: string;
}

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

function newIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  // Fallback RFC 4122 v4 UUID using crypto.getRandomValues
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

async function apiRequest<T>(
  path: string,
  options: {
    method?: "GET" | "POST" | "PUT" | "PATCH";
    personId?: string | null;
    body?: unknown;
    idempotent?: boolean;
  } = {},
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.personId) {
    headers["X-Dev-Person-Id"] = options.personId;
  }
  if (options.idempotent) {
    headers["Idempotency-Key"] = newIdempotencyKey();
  }
  let body: string | undefined;
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(options.body);
  }

  const init: RequestInit = {
    method: options.method ?? "GET",
    headers,
    cache: "no-store",
  };
  if (body !== undefined) {
    init.body = body;
  }
  const res = await fetch(path, init);

  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as Partial<ApiErrorShape>;
    throw new PortalApiError(res.status, errBody);
  }
  if (res.status === 204) {
    return undefined as T;
  }
  return (await res.json()) as T;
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

export function fetchBrand(personId?: string | null): Promise<Brand> {
  return apiRequest<Brand>("/api/v1/brand", { personId: personId ?? null });
}

export function fetchDevPeople(): Promise<DevPersonSummary[]> {
  return apiRequest<DevPersonSummary[]>("/api/v1/dev/people");
}

export function resetDevSampleData(): Promise<{ reset: boolean }> {
  return apiRequest<{ reset: boolean }>("/api/v1/dev/reset", { method: "POST" });
}

export function fetchMe(personId: string): Promise<Me> {
  return apiRequest<Me>("/api/v1/me", { personId });
}

export function fetchClients(personId: string): Promise<Client[]> {
  return apiRequest<Client[]>("/api/v1/clients", { personId });
}

export function acceptAgreement(personId: string, agreementId: string): Promise<void> {
  return apiRequest<void>(`/api/v1/agreements/${encodeURIComponent(agreementId)}/accept`, {
    method: "POST",
    personId,
  });
}

export function fetchAircraft(personId: string): Promise<Aircraft[]> {
  return apiRequest<Aircraft[]>("/api/v1/aircraft", { personId });
}

export function fetchInvoices(personId: string): Promise<Invoice[]> {
  return apiRequest<Invoice[]>("/api/v1/invoices", { personId });
}

export function fetchInvoice(personId: string, invoiceId: string): Promise<Invoice> {
  return apiRequest<Invoice>(`/api/v1/invoices/${encodeURIComponent(invoiceId)}`, { personId });
}

export function startInvoicePayment(
  personId: string,
  invoiceId: string,
): Promise<StartPaymentResponse> {
  return apiRequest<StartPaymentResponse>(
    `/api/v1/invoices/${encodeURIComponent(invoiceId)}/payments`,
    { method: "POST", personId, idempotent: true },
  );
}

export function fetchCardCharges(personId: string): Promise<CardCharge[]> {
  return apiRequest<CardCharge[]>("/api/v1/card-charges", { personId });
}

export function decideCardCharge(
  personId: string,
  chargeId: string,
  approve: boolean,
): Promise<CardCharge> {
  return apiRequest<CardCharge>(
    `/api/v1/card-charges/${encodeURIComponent(chargeId)}/decision`,
    { method: "POST", personId, body: { approve } },
  );
}

export function fetchSavings(personId: string, year: number): Promise<SavingsSummary> {
  return apiRequest<SavingsSummary>(`/api/v1/savings?year=${year}`, { personId });
}

export function fetchReports(personId: string): Promise<Report[]> {
  return apiRequest<Report[]>("/api/v1/reports", { personId });
}

export function fetchReport(personId: string, reportId: string): Promise<Report> {
  return apiRequest<Report>(`/api/v1/reports/${encodeURIComponent(reportId)}`, { personId });
}

export function fetchThreads(personId: string): Promise<Thread[]> {
  return apiRequest<Thread[]>("/api/v1/threads", { personId });
}

export function createThread(personId: string, payload: NewThread): Promise<Thread> {
  return apiRequest<Thread>("/api/v1/threads", {
    method: "POST",
    personId,
    body: payload,
    idempotent: true,
  });
}

export function sendThreadMessage(
  personId: string,
  threadId: string,
  body: string,
): Promise<Message> {
  return apiRequest<Message>(`/api/v1/threads/${encodeURIComponent(threadId)}/messages`, {
    method: "POST",
    personId,
    body: { body },
    idempotent: true,
  });
}

export function fetchDocumentLink(
  personId: string,
  documentId: string,
): Promise<DocumentLinkResponse> {
  return apiRequest<DocumentLinkResponse>(
    `/api/v1/documents/${encodeURIComponent(documentId)}/link`,
    { personId },
  );
}
