import { useCallback, useEffect, useState } from "react";
import {
  decideCardCharge,
  fetchCardCharges,
  fetchDocumentLink,
  fetchInvoices,
  type Aircraft,
  type CardCharge,
  type DocumentLinkResponse,
  type Invoice,
  type Me,
  type Permission,
} from "../api/client.js";
import { ModalDialog } from "../components/ModalDialog.js";
import { EmptyState, ErrorState, LoadingState } from "../components/ScreenState.js";
import {
  formatCardChargeStatus,
  formatInvoiceStatus,
  formatIsoDate,
  formatMoneyCents,
} from "../lib/format.js";

interface MoneyScreenProps {
  personId: string;
  me: Me;
  aircraft: Aircraft[];
  hasPermission: (perm: Permission) => boolean;
  onOpenInvoice: (invoiceId: string) => void;
  onOpenAgreement: () => void;
  onToast: (message: string) => void;
}

type MoneyTab = "invoices" | "charges";

export function MoneyScreen({
  personId,
  me,
  aircraft,
  hasPermission,
  onOpenInvoice,
  onOpenAgreement,
  onToast,
}: MoneyScreenProps) {
  const [tab, setTab] = useState<MoneyTab>("invoices");
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [errorMsg, setErrorMsg] = useState("");
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [charges, setCharges] = useState<CardCharge[]>([]);

  const [receiptModal, setReceiptModal] = useState<{
    charge: CardCharge;
    link: DocumentLinkResponse | null;
    loading: boolean;
    error: string;
  } | null>(null);
  const [decisionModal, setDecisionModal] = useState<{
    charge: CardCharge;
    approve: boolean;
  } | null>(null);
  const [modalError, setModalError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const canPay = !me.isManager && hasPermission("pay");
  const canApprove = !me.isManager && hasPermission("approve");

  const load = useCallback(async () => {
    setStatus("loading");
    setErrorMsg("");
    try {
      const [invList, chgList] = await Promise.all([
        fetchInvoices(personId),
        fetchCardCharges(personId),
      ]);
      setInvoices(invList);
      setCharges(chgList);
      setStatus("ready");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not load invoices and card charges.");
      setStatus("error");
    }
  }, [personId]);

  useEffect(() => {
    void load();
  }, [load]);

  const tailFor = (aircraftId: string) =>
    aircraft.find((a) => a.id === aircraftId)?.tail ?? "Aircraft";

  const dueInvoices = invoices.filter((i) => i.status === "due");
  const dueCents = dueInvoices.reduce((sum, i) => sum + i.totalCents, 0);

  async function handleOpenReceipt(charge: CardCharge) {
    if (!charge.receiptId) return;
    setReceiptModal({ charge, link: null, loading: true, error: "" });
    try {
      const link = await fetchDocumentLink(personId, charge.receiptId);
      setReceiptModal({ charge, link, loading: false, error: "" });
    } catch (err) {
      setReceiptModal({
        charge,
        link: null,
        loading: false,
        error: err instanceof Error ? err.message : "Could not load the receipt link.",
      });
    }
  }

  async function handleConfirmDecision() {
    if (!decisionModal) return;
    setSubmitting(true);
    setModalError("");
    try {
      await decideCardCharge(personId, decisionModal.charge.id, decisionModal.approve);
      const approved = decisionModal.approve;
      setDecisionModal(null);
      await load();
      onToast(
        approved
          ? "Approved. Your manager can now place the order."
          : "Declined. Your manager has been notified.",
      );
    } catch (err) {
      setModalError(err instanceof Error ? err.message : "Could not save your decision.");
    } finally {
      setSubmitting(false);
    }
  }

  function approvalNote(charge: CardCharge): string {
    if (charge.approval === "within_limit") return "Within the agreed limit";
    if (charge.approval === "person") {
      return charge.approvedAt
        ? `Approved on ${formatIsoDate(charge.approvedAt)}`
        : "Approved by owner";
    }
    if (charge.status === "declined") return "Declined";
    return "Above the agreed limit";
  }

  return (
    <main className="wrap">
      <div className="head">
        <div className="page-head">
          <span className="eyebrow">Portal billing ledger</span>
          <h1>{dueInvoices.length > 0 ? `${formatMoneyCents(dueCents)} due` : "Nothing due"}</h1>
          <p className="quiet">
            Management hours only—all invoices are loaded directly into this portal. Parts and
            vendor services settle on your card on file.
          </p>
        </div>
        <button type="button" onClick={onOpenAgreement}>
          View SLA terms
        </button>
      </div>

      <div className="seg" role="group" aria-label="Money views">
        <button
          type="button"
          aria-pressed={tab === "invoices"}
          onClick={() => setTab("invoices")}
        >
          Invoices
        </button>
        <button
          type="button"
          aria-pressed={tab === "charges"}
          onClick={() => setTab("charges")}
        >
          Already on your card
        </button>
      </div>

      {status === "loading" && <LoadingState label="Loading money details..." />}

      {status === "error" && (
        <ErrorState
          title="Could not load money screen"
          message={errorMsg}
          onRetry={() => void load()}
        />
      )}

      {status === "ready" && tab === "invoices" && (
        <section className="stackv">
          {invoices.length === 0 ? (
            <EmptyState message="No invoices yet." />
          ) : (
            <div className="table-shell">
              <table className="stack">
                <thead>
                  <tr>
                    <th>Invoice</th>
                    <th>Aircraft</th>
                    <th>Date</th>
                    <th>Due</th>
                    <th>Status</th>
                    <th className="num">Amount</th>
                    <th>
                      <span className="sr-only">Action</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {invoices.map((inv) => {
                    const statusLabel = formatInvoiceStatus(inv.status);
                    const tone = inv.status === "paid" ? "ok" : inv.status === "due" ? "warn" : "";
                    return (
                      <tr key={inv.id}>
                        <td data-l="">Invoice {inv.number}</td>
                        <td data-l="Aircraft">{tailFor(inv.aircraftId)}</td>
                        <td data-l="Date">{formatIsoDate(inv.issuedOn, true)}</td>
                        <td data-l="Due">{formatIsoDate(inv.dueOn, true)}</td>
                        <td data-l="Status">
                          <span className={`tag ${tone}`}>{statusLabel}</span>
                        </td>
                        <td data-l="Amount" className="num amt">
                          {formatMoneyCents(inv.totalCents)}
                        </td>
                        <td data-l="Action" className="num">
                          <button type="button" onClick={() => onOpenInvoice(inv.id)}>
                            {inv.status === "due" && canPay ? "Review and pay" : "View"}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {status === "ready" && tab === "charges" && (
        <section className="stackv">
          <p>These went on your card under your agreement. They are never added to an invoice.</p>
          {charges.length === 0 ? (
            <EmptyState message="No card charges yet." />
          ) : (
            <div className="list">
              {charges.map((ch) => {
                const statusLabel = formatCardChargeStatus(ch.status);
                const tone =
                  ch.status === "paid" ? "ok" : ch.status === "needs_approval" ? "warn" : "";
                return (
                  <div key={ch.id} className="row">
                    <div>
                      <strong>{ch.description}</strong>{" "}
                      <span className={`tag ${tone}`}>{statusLabel}</span>
                      <br />
                      <span className="quiet">
                        {formatIsoDate(ch.requestedOn, true)}, {tailFor(ch.aircraftId)},{" "}
                        {ch.vendor}. {approvalNote(ch)}
                      </span>
                    </div>
                    <span className="amt">{formatMoneyCents(ch.amountCents)}</span>
                    <div className="acts">
                      {ch.receiptId && (
                        <button type="button" onClick={() => void handleOpenReceipt(ch)}>
                          Receipt
                        </button>
                      )}
                      {ch.status === "needs_approval" && canApprove && (
                        <>
                          <button
                            type="button"
                            className="primary"
                            onClick={() => {
                              setModalError("");
                              setDecisionModal({ charge: ch, approve: true });
                            }}
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setModalError("");
                              setDecisionModal({ charge: ch, approve: false });
                            }}
                          >
                            Decline
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      <ModalDialog
        open={receiptModal !== null}
        title="Receipt"
        onClose={() => setReceiptModal(null)}
      >
        {receiptModal && (
          <>
            <h2>Receipt</h2>
            <dl>
              <dt>Vendor</dt>
              <dd>{receiptModal.charge.vendor}</dd>
              <dt>Item</dt>
              <dd>{receiptModal.charge.description}</dd>
              <dt>Aircraft</dt>
              <dd>{tailFor(receiptModal.charge.aircraftId)}</dd>
              <dt>Date</dt>
              <dd>{formatIsoDate(receiptModal.charge.requestedOn, true)}</dd>
              <dt>Amount</dt>
              <dd>{formatMoneyCents(receiptModal.charge.amountCents)}</dd>
              <dt>Approval</dt>
              <dd>{approvalNote(receiptModal.charge)}</dd>
            </dl>
            {receiptModal.loading && <p className="quiet">Generating private receipt link...</p>}
            {receiptModal.error && (
              <p className="error-inline" role="alert">
                {receiptModal.error}
              </p>
            )}
            {receiptModal.link && (
              <p className="quiet">
                Private document link ready (expires within 5 minutes). Real file storage is wired
                in step 9.
              </p>
            )}
            <div className="acts">
              <button type="button" onClick={() => setReceiptModal(null)}>
                Close
              </button>
            </div>
          </>
        )}
      </ModalDialog>

      <ModalDialog
        open={decisionModal !== null}
        title={decisionModal?.approve ? "Approve charge" : "Decline charge"}
        onClose={() => setDecisionModal(null)}
      >
        {decisionModal && (
          <>
            <h2>
              {decisionModal.approve ? "Approve" : "Decline"}{" "}
              {formatMoneyCents(decisionModal.charge.amountCents)}?
            </h2>
            <p>
              {decisionModal.charge.description} from {decisionModal.charge.vendor}, for{" "}
              {tailFor(decisionModal.charge.aircraftId)}.
            </p>
            {modalError && (
              <p className="error-inline" role="alert">
                {modalError}
              </p>
            )}
            <div className="acts">
              <button
                type="button"
                className="primary"
                disabled={submitting}
                onClick={() => void handleConfirmDecision()}
              >
                {submitting
                  ? "Saving..."
                  : decisionModal.approve
                    ? "Yes, approve"
                    : "Yes, decline"}
              </button>
              <button type="button" onClick={() => setDecisionModal(null)}>
                Cancel
              </button>
            </div>
          </>
        )}
      </ModalDialog>
    </main>
  );
}
