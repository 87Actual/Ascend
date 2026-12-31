import { useCallback, useEffect, useState } from "react";
import {
  createThread,
  fetchInvoice,
  startInvoicePayment,
  type Aircraft,
  type Invoice,
  type InvoiceLine,
  type Me,
  type Permission,
  type StartPaymentResponse,
} from "../api/client.js";
import { ModalDialog } from "../components/ModalDialog.js";
import { ErrorState, LoadingState } from "../components/ScreenState.js";
import {
  formatInvoiceStatus,
  formatIsoDate,
  formatMinutesAsHours,
  formatMoneyCents,
} from "../lib/format.js";

interface InvoiceScreenProps {
  personId: string;
  me: Me;
  invoiceId: string;
  aircraft: Aircraft[];
  hasPermission: (perm: Permission) => boolean;
  onBack: () => void;
  onToast: (message: string) => void;
}

export function InvoiceScreen({
  personId,
  me,
  invoiceId,
  aircraft,
  hasPermission,
  onBack,
  onToast,
}: InvoiceScreenProps) {
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [errorMsg, setErrorMsg] = useState("");
  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [questionedLines, setQuestionedLines] = useState<Record<string, boolean>>({});

  const [payModalOpen, setPayModalOpen] = useState(false);
  const [paymentResult, setPaymentResult] = useState<StartPaymentResponse | null>(null);
  const [questionLine, setQuestionLine] = useState<InvoiceLine | null>(null);
  const [questionText, setQuestionText] = useState("");
  const [modalError, setModalError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const canPay = !me.isManager && hasPermission("pay");

  const load = useCallback(async () => {
    setStatus("loading");
    setErrorMsg("");
    try {
      const inv = await fetchInvoice(personId, invoiceId);
      setInvoice(inv);
      setStatus("ready");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not load this invoice.");
      setStatus("error");
    }
  }, [personId, invoiceId]);

  useEffect(() => {
    void load();
  }, [load]);

  const tail = invoice
    ? (aircraft.find((a) => a.id === invoice.aircraftId)?.tail ?? "Aircraft")
    : "";

  async function handleStartPayment() {
    if (!invoice) return;
    setSubmitting(true);
    setModalError("");
    try {
      const resp = await startInvoicePayment(personId, invoice.id);
      setPaymentResult(resp);
      onToast("Checkout session started. Invoice status updates only when the processor confirms.");
    } catch (err) {
      setModalError(err instanceof Error ? err.message : "Could not start payment.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleQuestionSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!invoice || !questionLine || !questionText.trim()) return;
    setSubmitting(true);
    setModalError("");
    try {
      await createThread(personId, {
        clientId: invoice.clientId,
        aircraftId: invoice.aircraftId,
        title: questionLine.description,
        about: { type: "invoice", id: invoice.id },
        body: questionText.trim(),
      });
      setQuestionedLines((prev) => ({ ...prev, [questionLine.id]: true }));
      setQuestionLine(null);
      setQuestionText("");
      onToast("Sent. The reply will appear in Messages.");
    } catch (err) {
      setModalError(err instanceof Error ? err.message : "Could not send your question.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="wrap">
      <div>
        <button type="button" className="txt" onClick={onBack}>
          Back to invoices
        </button>

        {status === "loading" && <LoadingState label="Loading invoice..." />}
        {status === "error" && (
          <ErrorState
            title="Could not load invoice"
            message={errorMsg}
            onRetry={() => void load()}
          />
        )}

        {status === "ready" && invoice && (
          <>
            <div className="head">
              <div>
                <h1>{formatMoneyCents(invoice.totalCents)}</h1>
                <p className="quiet">
                  Invoice {invoice.number} for {tail}.{" "}
                  {invoice.status === "due"
                    ? `Due ${formatIsoDate(invoice.dueOn, true)}.`
                    : `${formatInvoiceStatus(invoice.status)}${invoice.paidOn ? ` ${formatIsoDate(invoice.paidOn, true)}` : ""}.`}
                </p>
              </div>
              {invoice.status === "due" && canPay ? (
                <button
                  type="button"
                  className="primary"
                  onClick={() => {
                    setModalError("");
                    setPaymentResult(null);
                    setPayModalOpen(true);
                  }}
                >
                  Pay {formatMoneyCents(invoice.totalCents)}
                </button>
              ) : (
                <span className={`tag ${invoice.status === "paid" ? "ok" : "warn"}`}>
                  {formatInvoiceStatus(invoice.status)}
                </span>
              )}
            </div>

            <div className="list" style={{ marginTop: "20px" }}>
              {invoice.lines.map((line) => (
                <div key={line.id} className="row">
                  <div>
                    <strong>{line.description}</strong>
                    <br />
                    <span className="quiet">
                      {formatIsoDate(line.workedOn)}. {formatMinutesAsHours(line.minutes)} at{" "}
                      {formatMoneyCents(line.rateCents)} an hour
                    </span>
                  </div>
                  <span className="amt">{formatMoneyCents(line.amountCents)}</span>
                  {!me.isManager &&
                    (questionedLines[line.id] ? (
                      <span className="tag">Question sent</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setModalError("");
                          setQuestionText("");
                          setQuestionLine(line);
                        }}
                      >
                        Question this line
                      </button>
                    ))}
                </div>
              ))}
            </div>

            <p className="quiet" style={{ marginTop: "16px" }}>
              Parts and service bought on your card are not on this invoice.
            </p>
          </>
        )}
      </div>

      <ModalDialog
        open={payModalOpen && invoice !== null}
        title="Pay invoice"
        onClose={() => setPayModalOpen(false)}
      >
        {invoice && (
          <>
            <h2>Pay {formatMoneyCents(invoice.totalCents)}</h2>
            <p>
              In the live product this opens the payment processor&apos;s own secure page. The
              portal never sees a card or bank number, and the invoice turns paid only after the
              processor confirms payment.
            </p>
            {paymentResult && (
              <section className="card">
                <span className="tag ok">Processor checkout ready</span>
                <p className="quiet">
                  Amount locked by server: <strong>{formatMoneyCents(invoice.totalCents)}</strong>
                </p>
                <p className="quiet">Payment reference: {paymentResult.paymentId}</p>
              </section>
            )}
            {modalError && (
              <p className="error-inline" role="alert">
                {modalError}
              </p>
            )}
            <div className="acts">
              {!paymentResult && (
                <button
                  type="button"
                  className="primary"
                  disabled={submitting}
                  onClick={() => void handleStartPayment()}
                >
                  {submitting ? "Starting checkout..." : "Open processor checkout"}
                </button>
              )}
              <button type="button" onClick={() => setPayModalOpen(false)}>
                {paymentResult ? "Close" : "Cancel"}
              </button>
            </div>
          </>
        )}
      </ModalDialog>

      <ModalDialog
        open={questionLine !== null}
        title="Question this line"
        onClose={() => setQuestionLine(null)}
      >
        {questionLine && (
          <form className="form" onSubmit={(e) => void handleQuestionSubmit(e)}>
            <h2>Question this line</h2>
            <p className="quiet">{questionLine.description}</p>
            <label htmlFor="invoice-line-question">
              Your question
              <textarea
                id="invoice-line-question"
                rows={3}
                required
                value={questionText}
                onChange={(e) => setQuestionText(e.target.value)}
              />
            </label>
            {modalError && (
              <p className="error-inline" role="alert">
                {modalError}
              </p>
            )}
            <div className="acts">
              <button type="submit" className="primary" disabled={submitting}>
                {submitting ? "Sending..." : "Send"}
              </button>
              <button type="button" onClick={() => setQuestionLine(null)}>
                Cancel
              </button>
            </div>
          </form>
        )}
      </ModalDialog>
    </main>
  );
}
