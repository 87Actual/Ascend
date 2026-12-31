import { useCallback, useEffect, useRef, useState } from "react";
import {
  createThread,
  decideCardCharge,
  fetchCardCharges,
  fetchClients,
  fetchInvoices,
  fetchReports,
  fetchSavings,
  fetchThreads,
  type Aircraft,
  type CardCharge,
  type Client,
  type Invoice,
  type Me,
  type Permission,
  type Report,
  type SavingsSummary,
  type Thread,
} from "../api/client.js";
import { JetHeroSvg } from "../components/JetHeroSvg.js";
import { ModalDialog } from "../components/ModalDialog.js";
import { EmptyState, ErrorState, LoadingState } from "../components/ScreenState.js";
import { animateGlassReveal, animateMoneyCounter, pulseCardSelection } from "../lib/d3-motion.js";
import { formatIsoDate, formatMoneyCents } from "../lib/format.js";

interface HomeScreenProps {
  personId: string;
  me: Me;
  aircraft: Aircraft[];
  selectedAircraftId: string;
  onSelectAircraft: (aircraftId: string) => void;
  hasPermission: (perm: Permission) => boolean;
  onNavigate: (
    view: "money" | "savings" | "reports" | "messages" | "agreement",
    detailId?: string,
  ) => void;
  onToast: (message: string) => void;
}

interface HomeData {
  clients: Client[];
  invoices: Invoice[];
  charges: CardCharge[];
  savings: SavingsSummary | null;
  reports: Report[];
  threads: Thread[];
}

export function HomeScreen({
  personId,
  me,
  aircraft,
  selectedAircraftId,
  onSelectAircraft,
  hasPermission,
  onNavigate,
  onToast,
}: HomeScreenProps) {
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [errorMsg, setErrorMsg] = useState("");
  const [data, setData] = useState<HomeData>({
    clients: [],
    invoices: [],
    charges: [],
    savings: null,
    reports: [],
    threads: [],
  });

  const [decisionModal, setDecisionModal] = useState<{
    charge: CardCharge;
    approve: boolean;
  } | null>(null);
  const [askChargeModal, setAskChargeModal] = useState<CardCharge | null>(null);
  const [questionText, setQuestionText] = useState("");
  const [modalError, setModalError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [selectedCard, setSelectedCard] = useState<string>("due");

  const selectCard = useCallback((id: string, el: HTMLElement | null) => {
    setSelectedCard(id);
    pulseCardSelection(el);
  }, []);

  const mainRef = useRef<HTMLElement | null>(null);
  const dueCounterRef = useRef<HTMLDivElement | null>(null);
  const savingsCounterRef = useRef<HTMLDivElement | null>(null);

  const canInvoices = hasPermission("invoices");
  const canPay = hasPermission("pay");
  const canApprove = hasPermission("approve");
  const canSavings = hasPermission("savings");
  const canReports = hasPermission("reports");

  const load = useCallback(async () => {
    setStatus("loading");
    setErrorMsg("");
    try {
      const [clients, invoices, charges, savings, reports, threads] = await Promise.all([
        fetchClients(personId),
        canInvoices ? fetchInvoices(personId) : Promise.resolve([]),
        canInvoices || canApprove ? fetchCardCharges(personId) : Promise.resolve([]),
        canSavings ? fetchSavings(personId, 2026) : Promise.resolve(null),
        canReports ? fetchReports(personId) : Promise.resolve([]),
        fetchThreads(personId),
      ]);
      setData({ clients, invoices, charges, savings, reports, threads });
      setStatus("ready");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not load your overview.");
      setStatus("error");
    }
  }, [personId, canInvoices, canApprove, canSavings, canReports]);

  useEffect(() => {
    void load();
  }, [load]);

  const activeAircraft =
    aircraft.find((a) => a.id === selectedAircraftId) ?? aircraft[0] ?? null;

  const dueInvoices = data.invoices.filter((i) => i.status === "due");
  const totalDueCents = dueInvoices.reduce((sum, i) => sum + i.totalCents, 0);
  const provenCents = data.savings?.provenCents ?? 0;

  useEffect(() => {
    if (status !== "ready") return;
    animateGlassReveal(mainRef.current);
    if (canInvoices) {
      animateMoneyCounter(dueCounterRef.current, totalDueCents);
    }
    if (canSavings && data.savings) {
      animateMoneyCounter(savingsCounterRef.current, provenCents);
    }
  }, [status, canInvoices, canSavings, totalDueCents, provenCents, data.savings]);

  const tailFor = (aircraftId: string) =>
    aircraft.find((a) => a.id === aircraftId)?.tail ?? "Aircraft";

  if (!activeAircraft) {
    return (
      <main className="wrap">
        <h1>No aircraft yet</h1>
        <EmptyState message="Your aircraft manager has not given you access to an aircraft." />
      </main>
    );
  }

  const earliestDue = [...dueInvoices].sort((a, b) => a.dueOn.localeCompare(b.dueOn))[0];
  const pendingCharges =
    !me.isManager && canApprove
      ? data.charges.filter((c) => c.status === "needs_approval")
      : [];
  const latestReport = data.reports.find((r) => r.aircraftId === activeAircraft.id) ?? null;
  const agreement = data.clients[0]?.agreement ?? null;

  const inService = activeAircraft.status === "in_service";
  const statusPhrase = inService ? "is in service" : "is in the shop";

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

  async function handleSendChargeQuestion(e: React.FormEvent) {
    e.preventDefault();
    if (!askChargeModal || !questionText.trim()) return;
    setSubmitting(true);
    setModalError("");
    try {
      await createThread(personId, {
        clientId: askChargeModal.clientId,
        aircraftId: askChargeModal.aircraftId,
        title: askChargeModal.description,
        about: { type: "card_charge", id: askChargeModal.id },
        body: questionText.trim(),
      });
      setAskChargeModal(null);
      setQuestionText("");
      await load();
      onToast("Sent. The reply will appear in Messages.");
    } catch (err) {
      setModalError(err instanceof Error ? err.message : "Could not send your question.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <section className="hero" aria-label="Aircraft status">
        <div className="wrap">
          <div className="hero-top">
            <div>
              <div className="hero-status-pill">
                <span className={inService ? "hero-status-dot" : "hero-status-dot shop"} aria-hidden="true" />
                {inService ? "In service · Dispatch ready" : "In maintenance · Scheduled RTS"}
              </div>
              <h1>
                {activeAircraft.tail} {statusPhrase}
              </h1>
              <p className="hero-lead">
                {activeAircraft.makeModel}.{" "}
                {activeAircraft.statusNote ? `${activeAircraft.statusNote}. ` : ""}
                {activeAircraft.nextDue ? `${activeAircraft.nextDue}.` : ""}
              </p>
            </div>

            {aircraft.length > 1 && (
              <div className="pick" role="group" aria-label="Choose aircraft">
                {aircraft.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    aria-pressed={a.id === activeAircraft.id}
                    onClick={() => onSelectAircraft(a.id)}
                  >
                    {a.tail}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="hero-specs">
            <div>
              <span className="hero-spec-label">Airframe</span>
              <span className="hero-spec-val">{activeAircraft.makeModel}</span>
            </div>
            <div>
              <span className="hero-spec-label">Serial</span>
              <span className="hero-spec-val">{activeAircraft.serial}</span>
            </div>
            {agreement && (
              <div>
                <span className="hero-spec-label">SLA terms</span>
                <span className="hero-spec-val">
                  {formatMoneyCents(agreement.rateCents)}/hr ·{" "}
                  {formatMoneyCents(agreement.cardLimitCents)} card limit
                </span>
              </div>
            )}
            <div>
              <span className="hero-spec-label">Updated</span>
              <span className="hero-spec-val">{formatIsoDate(activeAircraft.updatedAt, true)}</span>
            </div>
          </div>

          <JetHeroSvg triggerKey={activeAircraft.id} inService={inService} />
        </div>
      </section>

      <main ref={mainRef} className="wrap">
        {me.isManager && (
          <section className="card glass-reveal">
            <span className="tag">Step 2 preview</span>
            <p className="quiet">
              Manager screens (Today, Clients, Add a client, and Brand) are coming in step 4. You
              are viewing the shared records in read-only owner layout, and approvals and payments
              remain blocked for managers by the server.
            </p>
          </section>
        )}

        {status === "loading" && <LoadingState label="Loading your aircraft overview..." />}

        {status === "error" && (
          <ErrorState
            title="Could not load overview"
            message={errorMsg}
            onRetry={() => void load()}
          />
        )}

        {status === "ready" && (
          <>
            {pendingCharges.map((charge) => (
              <section key={charge.id} className="ask glass-reveal" aria-label="Approval needed">
                <div className="row">
                  <div>
                    <span className="eyebrow">Card authorization requested</span>
                    <h2>Approve {formatMoneyCents(charge.amountCents)} on your card?</h2>
                    <p>
                      {charge.description} for {tailFor(charge.aircraftId)}, from {charge.vendor}.{" "}
                      {charge.reason}
                    </p>
                  </div>
                  <div className="acts">
                    <button
                      type="button"
                      className="primary"
                      onClick={() => {
                        setModalError("");
                        setDecisionModal({ charge, approve: true });
                      }}
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setModalError("");
                        setDecisionModal({ charge, approve: false });
                      }}
                    >
                      Decline
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setModalError("");
                        setQuestionText("");
                        setAskChargeModal(charge);
                      }}
                    >
                      Ask a question
                    </button>
                  </div>
                </div>
              </section>
            ))}

            <div className="quad">
              {canInvoices && (
                <section
                  className="card card-selectable glass-reveal"
                  data-selected={selectedCard === "due"}
                  onClick={(e) => selectCard("due", e.currentTarget)}
                >
                  <span className="eyebrow">Management billing</span>
                  <h3>Amount due</h3>
                  <div ref={dueCounterRef} className="big">
                    {formatMoneyCents(totalDueCents)}
                  </div>
                  <p className="quiet">
                    {dueInvoices.length > 0 && earliestDue
                      ? `${dueInvoices.length} ${dueInvoices.length === 1 ? "invoice" : "invoices"}, first due ${formatIsoDate(earliestDue.dueOn)}`
                      : "You are all paid up"}
                  </p>
                  <button
                    type="button"
                    className={dueInvoices.length > 0 && canPay && !me.isManager ? "primary" : ""}
                    onClick={(e) => {
                      e.stopPropagation();
                      onNavigate("money");
                    }}
                  >
                    {dueInvoices.length > 0 && canPay && !me.isManager
                      ? "Review and pay"
                      : "View invoices"}
                  </button>
                </section>
              )}

              {canSavings && data.savings && (
                <section
                  className="card card-selectable glass-reveal"
                  data-selected={selectedCard === "savings"}
                  onClick={(e) => selectCard("savings", e.currentTarget)}
                >
                  <span className="eyebrow">Documented value</span>
                  <h3>Proven savings in {data.savings.year}</h3>
                  <div ref={savingsCounterRef} className="big">
                    {formatMoneyCents(data.savings.provenCents)}
                  </div>
                  <p className="quiet">
                    {formatMoneyCents(data.savings.afterFeesCents)} after management fees
                  </p>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onNavigate("savings");
                    }}
                  >
                    See the proof
                  </button>
                </section>
              )}

              {canReports && (
                <section
                  className="card card-selectable glass-reveal"
                  data-selected={selectedCard === "report"}
                  onClick={(e) => selectCard("report", e.currentTarget)}
                >
                  <span className="eyebrow">Technical brief</span>
                  <h3>Latest report</h3>
                  {latestReport ? (
                    <>
                      <div className="strong-text">{latestReport.title}</div>
                      <p className="quiet">
                        {tailFor(latestReport.aircraftId)},{" "}
                        {formatIsoDate(latestReport.publishedOn)}
                      </p>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onNavigate("reports", latestReport.id);
                        }}
                      >
                        Read the summary
                      </button>
                    </>
                  ) : (
                    <p className="quiet">Your first report will appear here.</p>
                  )}
                </section>
              )}

              <section
                className="card card-selectable glass-reveal"
                data-selected={selectedCard === "messages" || (!canInvoices && selectedCard === "due")}
                onClick={(e) => selectCard("messages", e.currentTarget)}
              >
                <span className="eyebrow">Direct channel</span>
                <h3>Messages</h3>
                <div className="big">{data.threads.length}</div>
                <p className="quiet">
                  {data.threads.length === 1 ? "conversation" : "conversations"}
                </p>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onNavigate("messages");
                  }}
                >
                  Open messages
                </button>
              </section>
            </div>

            {agreement && (
              <section
                className="card card-selectable glass-reveal"
                data-selected={selectedCard === "sla"}
                onClick={(e) => selectCard("sla", e.currentTarget)}
              >
                <div className="row row-full">
                  <div>
                    <span className="eyebrow">Active SLA</span>
                    <h3>
                      {formatMoneyCents(agreement.rateCents)}/hr oversight ·{" "}
                      {formatMoneyCents(agreement.cardLimitCents)} card authorization limit
                    </h3>
                    <p className="quiet">
                      All management invoices load into this portal; parts and vendor work settle on
                      your card on file.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onNavigate("agreement");
                    }}
                  >
                    View SLA contract
                  </button>
                </div>
              </section>
            )}

            <p className="quiet">
              Status entered by your aircraft manager. In the live product, flight hours would come
              from Jet Insight and maintenance items from CMP. Neither is connected here.
            </p>
          </>
        )}
      </main>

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
              {tailFor(decisionModal.charge.aircraftId)}.{" "}
              {decisionModal.approve
                ? "It goes on the card kept on file under your SLA. Your name and the time are recorded."
                : "Your manager will not place this charge. Your name and the time are recorded."}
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

      <ModalDialog
        open={askChargeModal !== null}
        title="Ask about this charge"
        onClose={() => setAskChargeModal(null)}
      >
        {askChargeModal && (
          <form className="form" onSubmit={(e) => void handleSendChargeQuestion(e)}>
            <h2>Ask about this charge</h2>
            <p className="quiet">
              {askChargeModal.description}, {formatMoneyCents(askChargeModal.amountCents)}
            </p>
            <label htmlFor="home-charge-question">
              Your question
              <textarea
                id="home-charge-question"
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
              <button type="button" onClick={() => setAskChargeModal(null)}>
                Cancel
              </button>
            </div>
          </form>
        )}
      </ModalDialog>
    </>
  );
}
