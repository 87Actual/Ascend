import { useCallback, useEffect, useState } from "react";
import {
  acceptAgreement,
  fetchClients,
  type Aircraft,
  type Brand,
  type Client,
  type Me,
} from "../api/client.js";
import { ModalDialog } from "../components/ModalDialog.js";
import { EmptyState, ErrorState, LoadingState } from "../components/ScreenState.js";
import { pulseCardSelection } from "../lib/d3-motion.js";
import { formatIsoDate, formatMoneyCents } from "../lib/format.js";

interface AgreementScreenProps {
  personId: string;
  me: Me;
  brand: Brand;
  aircraft: Aircraft[];
  onToast: (message: string) => void;
}

export function AgreementScreen({
  personId,
  me,
  brand,
  aircraft,
  onToast,
}: AgreementScreenProps) {
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [errorMsg, setErrorMsg] = useState("");
  const [clients, setClients] = useState<Client[]>([]);
  const [acceptOpen, setAcceptOpen] = useState(false);
  const [acceptError, setAcceptError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [selectedMetric, setSelectedMetric] = useState<string>("rate");

  const selectMetric = useCallback((id: string, el: HTMLElement | null) => {
    setSelectedMetric(id);
    pulseCardSelection(el);
  }, []);

  const load = useCallback(async () => {
    setStatus("loading");
    setErrorMsg("");
    try {
      const list = await fetchClients(personId);
      setClients(list);
      setStatus("ready");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not load your agreement.");
      setStatus("error");
    }
  }, [personId]);

  useEffect(() => {
    void load();
  }, [load]);

  const client = clients[0] ?? null;
  const agreement = client?.agreement ?? null;
  const isOwner =
    !me.isManager && me.access.some((a) => a.active && a.role === "owner" && a.clientId === client?.id);

  async function handleAccept() {
    if (!agreement) return;
    setSubmitting(true);
    setAcceptError("");
    try {
      await acceptAgreement(personId, agreement.id);
      setAcceptOpen(false);
      await load();
      onToast("Agreement accepted and recorded.");
    } catch (err) {
      setAcceptError(err instanceof Error ? err.message : "Could not record acceptance.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="wrap">
      <div className="head">
        <div className="page-head">
          <span className="eyebrow">Service level agreement</span>
          <h1>Aircraft management &amp; technical oversight SLA</h1>
          <p className="quiet">
            Governing commercial terms between {brand.name} and{" "}
            {client ? client.name : "your aircraft entity"}.
          </p>
        </div>
        {agreement && (
          <span className={`tag ${agreement.acceptedAt ? "ok" : "warn"}`}>
            {agreement.acceptedAt
              ? `Executed ${formatIsoDate(agreement.acceptedAt, true)}`
              : "Awaiting owner signature"}
          </span>
        )}
      </div>

      {status === "loading" && <LoadingState label="Loading service level agreement..." />}
      {status === "error" && (
        <ErrorState
          title="Could not load agreement"
          message={errorMsg}
          onRetry={() => void load()}
        />
      )}

      {status === "ready" && (!client || !agreement) && (
        <EmptyState message="No active agreement is on file yet." />
      )}

      {status === "ready" && client && agreement && (
        <div className="stackv">
          {!agreement.acceptedAt && isOwner && (
            <section className="ask" aria-label="Agreement signature required">
              <div className="row">
                <div>
                  <h2>Review and accept your SLA terms</h2>
                  <p>
                    No management invoice can be issued and no card pre-authorization limit takes
                    effect until the owner accepts these terms.
                  </p>
                </div>
                <div className="acts">
                  <button
                    type="button"
                    className="primary"
                    onClick={() => {
                      setAcceptError("");
                      setAcceptOpen(true);
                    }}
                  >
                    Accept agreement
                  </button>
                </div>
              </div>
            </section>
          )}

          {/* Commercial summary strip */}
          <div className="sla-strip">
            <section
              className="card glass-card card-selectable"
              data-selected={selectedMetric === "rate"}
              onClick={(e) => selectMetric("rate", e.currentTarget)}
            >
              <span className="eyebrow">Hourly management rate</span>
              <div className="big">{formatMoneyCents(agreement.rateCents)}</div>
              <p className="quiet">Per hour, billed in whole-minute increments</p>
            </section>
            <section
              className="card glass-card card-selectable"
              data-selected={selectedMetric === "limit"}
              onClick={(e) => selectMetric("limit", e.currentTarget)}
            >
              <span className="eyebrow">Card authorization limit</span>
              <div className="big">{formatMoneyCents(agreement.cardLimitCents)}</div>
              <p className="quiet">Per vendor charge without separate approval</p>
            </section>
            <section
              className="card glass-card card-selectable"
              data-selected={selectedMetric === "portal"}
              onClick={(e) => selectMetric("portal", e.currentTarget)}
            >
              <span className="eyebrow">Portal invoicing</span>
              <div className="big">100% portal</div>
              <p className="quiet">All invoices &amp; receipts loaded here</p>
            </section>
            <section
              className="card glass-card card-selectable"
              data-selected={selectedMetric === "effective"}
              onClick={(e) => selectMetric("effective", e.currentTarget)}
            >
              <span className="eyebrow">Effective date</span>
              <div className="big">{formatIsoDate(agreement.effectiveFrom, true)}</div>
              <p className="quiet">Billing email: {client.billingEmail}</p>
            </section>
          </div>

          {/* Formal SLA contract document */}
          <article className="contract-sheet glass-card" aria-label="Service level agreement contract">
            <header className="contract-header">
              <div>
                <span className="eyebrow">Executed Master Technical Oversight Contract</span>
                <h2>Schedule A — Commercial Terms &amp; Service Levels</h2>
              </div>
              <div className="contract-meta">
                <div>
                  <span className="quiet">Agreement ID</span>
                  <div className="mono">{agreement.id.slice(0, 8).toUpperCase()}</div>
                </div>
                <div>
                  <span className="quiet">Client Entity</span>
                  <div className="strong-text">{client.name}</div>
                </div>
                <div>
                  <span className="quiet">Manager</span>
                  <div className="strong-text">{brand.name}</div>
                </div>
              </div>
            </header>

            <section className="contract-clause">
              <h3>1. Covered Aircraft</h3>
              <p>
                This Agreement applies to technical maintenance oversight, FAA Part 145 MRO
                coordination, warranty prosecution, and parts procurement management for the
                following aircraft assigned to <strong>{client.name}</strong>:
              </p>
              <div className="fleet-chips">
                {aircraft.map((ac) => (
                  <div key={ac.id} className="fleet-chip">
                    <span className="strong-text">{ac.tail}</span>
                    <span className="quiet">
                      {ac.makeModel} · S/N {ac.serial}
                    </span>
                  </div>
                ))}
              </div>
            </section>

            <section className="contract-clause">
              <h3>2. Hourly Management Fee &amp; Portal Invoicing</h3>
              <p>
                Client agrees to compensate <strong>{brand.name}</strong> strictly on a time-and-oversight
                basis at the agreed hourly rate of{" "}
                <strong>{formatMoneyCents(agreement.rateCents)} per hour</strong>, tracked in whole
                minutes and covering technical oversight, MRO workscope audits, OEM/Part 145 parts
                sourcing, warranty claim management, and on-site inspection supervision.
              </p>
              <p>
                <strong>All invoices are loaded directly into this portal.</strong> Every invoice
                contains line-by-line dates, descriptions, elapsed time, and the locked contractual
                rate. Once issued, billed hours are permanently locked; any disputed line may be
                questioned directly inside the portal. Client pays invoices exclusively through the
                portal&apos;s hosted payment processor page—never via emailed wire changes.
              </p>
            </section>

            <section className="contract-clause">
              <h3>3. Parts, Vendor Charges &amp; Card on File Responsibility</h3>
              <p>
                <strong>
                  Client is solely responsible for all third-party aircraft parts, MRO labor,
                  avionics exchanges, tooling, and FBO/vendor charges.
                </strong>{" "}
                Such pass-through expenses are never marked up by {brand.name} and never combined
                onto a management-fee invoice. All approved vendor charges are settled directly
                using the <strong>Client&apos;s payment card provided and kept on file</strong>{" "}
                with authorized aviation vendors and payment processors. For security, this portal
                never collects, stores, logs, or displays any card or bank account number.
              </p>
              <ul className="sla-list">
                <li>
                  <strong>Pre-authorized spend limit:</strong> Single parts or service charges up to{" "}
                  <strong>{formatMoneyCents(agreement.cardLimitCents)}</strong> at{" "}
                  {agreement.vendors} are authorized under this SLA without delay.
                </li>
                <li>
                  <strong>Above-limit sign-off:</strong> Any charge exceeding{" "}
                  <strong>{formatMoneyCents(agreement.cardLimitCents)}</strong> requires recorded
                  digital approval in the portal from an authorized Client signer prior to purchase.
                  {brand.name} can never approve a charge on Client&apos;s behalf.
                </li>
                <li>
                  <strong>Receipt verification:</strong> Every card charge is paired with its vendor
                  receipt in the portal&apos;s <em>Already on your card</em> ledger and month-end
                  accounting package.
                </li>
              </ul>
            </section>

            <section className="contract-clause">
              <h3>4. Service Level Commitments (SLA)</h3>
              <dl className="sla-grid">
                <dt>AOG response acknowledgment</dt>
                <dd>Within 30 minutes, 24/7/365, with immediate MRO &amp; OEM parts dispatch</dd>
                <dt>Competitive RFQ benchmarking</dt>
                <dd>Minimum two written FAA 8130-3 / Part 145 quotes on major parts &amp; phase checks</dd>
                <dt>Monthly technical oversight report</dt>
                <dd>Published to the portal by the last business day of each calendar month</dd>
                <dt>Warranty &amp; MSP/JSSI recovery</dt>
                <dd>100% of recovered manufacturer credits pass directly to Client with proof filed</dd>
              </dl>
            </section>

            <section className="contract-clause">
              <h3>5. Official Airworthiness Records &amp; Data Ownership</h3>
              <p>
                Reports and status summaries in this portal are executive briefings for Client
                visibility. Official FAA airworthiness determinations, return-to-service sign-offs,
                and maintenance logs remain in the aircraft&apos;s permanent logbooks and CMP.
                Client retains full ownership of all portal records and may export them in open
                formats at any time.
              </p>
            </section>

            <footer className="contract-signature">
              <div>
                <span className="eyebrow">Client Acceptance</span>
                <div className="strong-text">
                  {agreement.acceptedAt
                    ? `Accepted digitally on ${formatIsoDate(agreement.acceptedAt, true)}`
                    : "Pending owner digital acceptance"}
                </div>
                <p className="quiet">
                  Effective {formatIsoDate(agreement.effectiveFrom, true)} · Governing rate{" "}
                  {formatMoneyCents(agreement.rateCents)}/hr · Card limit{" "}
                  {formatMoneyCents(agreement.cardLimitCents)}
                </p>
              </div>
              {agreement.acceptedAt ? (
                <span className="tag ok">Binding &amp; active</span>
              ) : (
                isOwner && (
                  <button
                    type="button"
                    className="primary"
                    onClick={() => {
                      setAcceptError("");
                      setAcceptOpen(true);
                    }}
                  >
                    Accept agreement
                  </button>
                )
              )}
            </footer>
          </article>
        </div>
      )}

      <ModalDialog
        open={acceptOpen && agreement !== null}
        title="Accept service level agreement"
        onClose={() => setAcceptOpen(false)}
      >
        {agreement && (
          <>
            <h2>Accept these SLA terms?</h2>
            <p>
              You agree to the hourly management rate of{" "}
              <strong>{formatMoneyCents(agreement.rateCents)}/hour</strong> (invoiced through this
              portal) and direct responsibility for parts and vendor charges on your card on file up
              to <strong>{formatMoneyCents(agreement.cardLimitCents)}</strong> per charge without
              separate approval. Your identity and timestamp are permanently recorded.
            </p>
            {acceptError && (
              <p className="error-inline" role="alert">
                {acceptError}
              </p>
            )}
            <div className="acts">
              <button
                type="button"
                className="primary"
                disabled={submitting}
                onClick={() => void handleAccept()}
              >
                {submitting ? "Recording..." : "Yes, accept agreement"}
              </button>
              <button type="button" onClick={() => setAcceptOpen(false)}>
                Cancel
              </button>
            </div>
          </>
        )}
      </ModalDialog>
    </main>
  );
}
