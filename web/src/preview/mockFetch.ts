import type {
  Aircraft,
  Brand,
  CardCharge,
  Client,
  DevPersonSummary,
  Invoice,
  Me,
  Message,
  NewThread,
  Permission,
  Report,
  Saving,
  Thread,
} from "../api/client.js";
import type { DesignTokens } from "../lib/tokens.js";

export interface PreviewSampleData {
  brand: Brand;
  clients: Client[];
  aircraft: Aircraft[];
  invoices: Invoice[];
  cardCharges: CardCharge[];
  savings: Saving[];
  reports: Report[];
  threads: Thread[];
}

const MANAGER_ID = "00000002-0000-4000-8000-000000000001";
const DANA_ID = "00000002-0000-4000-8000-000000000002";

const DEV_PEOPLE: DevPersonSummary[] = [
  {
    personId: DANA_ID,
    name: "Dana Whitlock",
    label: "Dana Whitlock (Owner — both aircraft)",
    isManager: false,
  },
  {
    personId: "00000002-0000-4000-8000-000000000003",
    name: "Marcus Lee",
    label: "Marcus Lee (Co-owner — N045HH only, no pay/approve)",
    isManager: false,
  },
  {
    personId: "00000002-0000-4000-8000-000000000004",
    name: "Priya Nair",
    label: "Priya Nair (Accounting — invoices & pay only)",
    isManager: false,
  },
  {
    personId: MANAGER_ID,
    name: "Jordan Avery",
    label: "Jordan Avery (Aircraft manager)",
    isManager: true,
  },
];

function cloneData<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function jsonResponse(body: unknown, status = 200): Response {
  if (status === 204) {
    return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  }
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

function errorResponse(status: number, code: string, message: string): Response {
  return jsonResponse({ code, message, requestId: "preview-local" }, status);
}

function readHeader(init: RequestInit | undefined, name: string): string | null {
  const headers = init?.headers;
  if (!headers) return null;
  if (headers instanceof Headers) return headers.get(name);
  const target = name.toLowerCase();
  if (Array.isArray(headers)) {
    for (const [k, v] of headers) {
      if (k.toLowerCase() === target) return v;
    }
    return null;
  }
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target) return v;
  }
  return null;
}

function makeUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "00000099-0000-4000-8000-000000000001";
}

/**
 * Installs a self-contained in-memory API handler for the shareable offline prototype preview.
 * Enforces the same person/role/aircraft scoping as the sample Rust server without any network or browser storage.
 */
export function installPreviewFetch(
  initialData: PreviewSampleData,
  tokens: DesignTokens,
): void {
  let state = cloneData(initialData);
  const originalFetch = window.fetch.bind(window);

  function buildMe(personId: string): Me | null {
    if (personId === MANAGER_ID) {
      return {
        personId: MANAGER_ID,
        name: "Jordan Avery",
        isManager: true,
        access: [],
      };
    }
    for (const client of state.clients) {
      const person = client.people.find((p) => p.personId === personId);
      if (person) {
        return {
          personId: person.personId,
          name: person.name,
          isManager: false,
          access: [
            {
              clientId: client.id,
              role: person.role,
              active: person.active,
              aircraftIds: [...person.aircraftIds],
              permissions: [...person.permissions],
            },
          ],
        };
      }
    }
    return null;
  }

  function hasPerm(me: Me, perm: Permission, aircraftId?: string): boolean {
    if (me.isManager) return true;
    return me.access.some(
      (a) =>
        a.active &&
        a.permissions.includes(perm) &&
        (!aircraftId || a.aircraftIds.includes(aircraftId)),
    );
  }

  function canSeeAircraft(me: Me, aircraftId: string): boolean {
    if (me.isManager) return true;
    return me.access.some((a) => a.active && a.aircraftIds.includes(aircraftId));
  }

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const rawUrl =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;

    const url = new URL(rawUrl, "https://preview.local");
    const path = url.pathname;
    const method = (init?.method ?? "GET").toUpperCase();

    if (path === "/design/tokens.json" && method === "GET") {
      return jsonResponse(tokens);
    }

    if (!path.startsWith("/api/v1/")) {
      return originalFetch(input, init);
    }

    if (path === "/api/v1/brand" && method === "GET") {
      return jsonResponse(state.brand);
    }

    if (path === "/api/v1/dev/people" && method === "GET") {
      return jsonResponse(DEV_PEOPLE);
    }

    if (path === "/api/v1/dev/reset" && method === "POST") {
      state = cloneData(initialData);
      return jsonResponse({ reset: true });
    }

    const personId = readHeader(init, "X-Dev-Person-Id") ?? DANA_ID;
    const me = buildMe(personId);
    if (!me) {
      return errorResponse(401, "not_signed_in", "Sign in to continue.");
    }

    if (path === "/api/v1/me" && method === "GET") {
      return jsonResponse(me);
    }

    if (path === "/api/v1/clients" && method === "GET") {
      if (me.isManager) return jsonResponse(state.clients);
      const clientIds = new Set(me.access.filter((a) => a.active).map((a) => a.clientId));
      return jsonResponse(state.clients.filter((c) => clientIds.has(c.id)));
    }

    if (path === "/api/v1/aircraft" && method === "GET") {
      return jsonResponse(state.aircraft.filter((a) => canSeeAircraft(me, a.id)));
    }

    if (path === "/api/v1/invoices" && method === "GET") {
      if (!hasPerm(me, "invoices")) {
        return errorResponse(403, "not_allowed", "You do not have access to invoices.");
      }
      return jsonResponse(
        state.invoices.filter((inv) => hasPerm(me, "invoices", inv.aircraftId)),
      );
    }

    const invMatch = /^\/api\/v1\/invoices\/([^/]+)$/.exec(path);
    if (invMatch && method === "GET") {
      const invId = decodeURIComponent(invMatch[1] ?? "");
      const inv = state.invoices.find((i) => i.id === invId);
      if (!inv || !hasPerm(me, "invoices", inv.aircraftId)) {
        return errorResponse(404, "not_found", "Invoice not found.");
      }
      return jsonResponse(inv);
    }

    const payMatch = /^\/api\/v1\/invoices\/([^/]+)\/payments$/.exec(path);
    if (payMatch && method === "POST") {
      const invId = decodeURIComponent(payMatch[1] ?? "");
      const inv = state.invoices.find((i) => i.id === invId);
      if (!inv || !canSeeAircraft(me, inv.aircraftId)) {
        return errorResponse(404, "not_found", "Invoice not found.");
      }
      if (me.isManager || !hasPerm(me, "pay", inv.aircraftId)) {
        return errorResponse(403, "not_allowed", "You cannot pay invoices on this account.");
      }
      return jsonResponse({
        paymentId: makeUuid(),
        checkoutUrl: "https://checkout.processor.example/session-preview",
      });
    }

    if (path === "/api/v1/card-charges" && method === "GET") {
      const list = state.cardCharges.filter(
        (c) =>
          hasPerm(me, "invoices", c.aircraftId) || hasPerm(me, "approve", c.aircraftId),
      );
      return jsonResponse(list);
    }

    const decisionMatch = /^\/api\/v1\/card-charges\/([^/]+)\/decision$/.exec(path);
    if (decisionMatch && method === "POST") {
      const chargeId = decodeURIComponent(decisionMatch[1] ?? "");
      const charge = state.cardCharges.find((c) => c.id === chargeId);
      if (!charge || !canSeeAircraft(me, charge.aircraftId)) {
        return errorResponse(404, "not_found", "Charge not found.");
      }
      if (me.isManager || !hasPerm(me, "approve", charge.aircraftId)) {
        return errorResponse(403, "not_allowed", "Only an authorized owner can approve charges.");
      }
      const payload = JSON.parse(String(init?.body ?? "{}")) as { approve?: boolean };
      const approve = Boolean(payload.approve);
      charge.status = approve ? "approved" : "declined";
      charge.approval = approve ? "person" : null;
      charge.approvedBy = approve ? me.personId : null;
      charge.approvedAt = approve ? new Date().toISOString() : null;
      return jsonResponse(charge);
    }

    const acceptMatch = /^\/api\/v1\/agreements\/([^/]+)\/accept$/.exec(path);
    if (acceptMatch && method === "POST") {
      const agId = decodeURIComponent(acceptMatch[1] ?? "");
      const client = state.clients.find((c) => c.agreement?.id === agId);
      if (!client || !client.agreement) {
        return errorResponse(404, "not_found", "Agreement not found.");
      }
      if (me.isManager || !me.access.some((a) => a.clientId === client.id && a.role === "owner")) {
        return errorResponse(403, "not_allowed", "Only the owner can accept the agreement.");
      }
      client.agreement.acceptedAt = new Date().toISOString();
      return jsonResponse(null, 204);
    }

    if (path === "/api/v1/savings" && method === "GET") {
      if (!hasPerm(me, "savings")) {
        return errorResponse(403, "not_allowed", "You do not have access to savings.");
      }
      const year = Number(url.searchParams.get("year") ?? "2026");
      const items = state.savings.filter(
        (s) => hasPerm(me, "savings", s.aircraftId) && s.savedOn.startsWith(String(year)),
      );
      const provenCents = items
        .filter((s) => s.kind !== "estimate")
        .reduce((sum, s) => sum + s.savedCents, 0);
      const feesCents = state.invoices
        .filter(
          (inv) =>
            hasPerm(me, "savings", inv.aircraftId) && inv.issuedOn.startsWith(String(year)),
        )
        .reduce((sum, inv) => sum + inv.totalCents, 0);
      return jsonResponse({
        year,
        provenCents,
        feesCents,
        afterFeesCents: provenCents - feesCents,
        items,
      });
    }

    if (path === "/api/v1/reports" && method === "GET") {
      if (!hasPerm(me, "reports")) {
        return errorResponse(403, "not_allowed", "You do not have access to reports.");
      }
      return jsonResponse(
        state.reports.filter((r) => hasPerm(me, "reports", r.aircraftId)),
      );
    }

    const repMatch = /^\/api\/v1\/reports\/([^/]+)$/.exec(path);
    if (repMatch && method === "GET") {
      const repId = decodeURIComponent(repMatch[1] ?? "");
      const rep = state.reports.find((r) => r.id === repId);
      if (!rep || !hasPerm(me, "reports", rep.aircraftId)) {
        return errorResponse(404, "not_found", "Report not found.");
      }
      return jsonResponse(rep);
    }

    if (path === "/api/v1/threads" && method === "GET") {
      return jsonResponse(state.threads.filter((t) => canSeeAircraft(me, t.aircraftId)));
    }

    if (path === "/api/v1/threads" && method === "POST") {
      const payload = JSON.parse(String(init?.body ?? "{}")) as NewThread;
      if (!canSeeAircraft(me, payload.aircraftId)) {
        return errorResponse(404, "not_found", "Aircraft not found.");
      }
      const created: Thread = {
        id: makeUuid(),
        clientId: payload.clientId,
        aircraftId: payload.aircraftId,
        title: payload.title,
        about: payload.about,
        requestedDate: payload.requestedDate ?? null,
        dateStatus: payload.requestedDate ? "requested" : null,
        messages: [
          {
            id: makeUuid(),
            authorId: me.personId,
            sentAt: new Date().toISOString(),
            body: payload.body,
          },
        ],
      };
      state.threads.unshift(created);
      return jsonResponse(created, 201);
    }

    const msgMatch = /^\/api\/v1\/threads\/([^/]+)\/messages$/.exec(path);
    if (msgMatch && method === "POST") {
      const threadId = decodeURIComponent(msgMatch[1] ?? "");
      const thread = state.threads.find((t) => t.id === threadId);
      if (!thread || !canSeeAircraft(me, thread.aircraftId)) {
        return errorResponse(404, "not_found", "Conversation not found.");
      }
      const payload = JSON.parse(String(init?.body ?? "{}")) as { body?: string };
      const msg: Message = {
        id: makeUuid(),
        authorId: me.personId,
        sentAt: new Date().toISOString(),
        body: String(payload.body ?? "").trim(),
      };
      thread.messages.push(msg);
      return jsonResponse(msg, 201);
    }

    const docMatch = /^\/api\/v1\/documents\/([^/]+)\/link$/.exec(path);
    if (docMatch && method === "GET") {
      const docId = decodeURIComponent(docMatch[1] ?? "");
      return jsonResponse({
        url: `#preview-document-${docId}`,
        expiresAt: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
      });
    }

    return errorResponse(404, "not_found", "Resource not found.");
  };
}
