import { useCallback, useEffect, useRef, useState } from "react";
import {
  fetchDocumentLink,
  fetchSavings,
  type Aircraft,
  type DocumentLinkResponse,
  type Saving,
  type SavingsSummary,
} from "../api/client.js";
import { ModalDialog } from "../components/ModalDialog.js";
import { SavingsChart } from "../components/SavingsChart.js";
import { EmptyState, ErrorState, LoadingState } from "../components/ScreenState.js";
import { animateGlassReveal } from "../lib/d3-motion.js";
import { formatIsoDate, formatMoneyCents, formatSavingKind } from "../lib/format.js";

interface SavingsScreenProps {
  personId: string;
  aircraft: Aircraft[];
}

export function SavingsScreen({ personId, aircraft }: SavingsScreenProps) {
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [errorMsg, setErrorMsg] = useState("");
  const [summary, setSummary] = useState<SavingsSummary | null>(null);
  const [proofModal, setProofModal] = useState<{
    saving: Saving;
    link: DocumentLinkResponse | null;
    loading: boolean;
    error: string;
  } | null>(null);

  const mainRef = useRef<HTMLElement | null>(null);

  const load = useCallback(async () => {
    setStatus("loading");
    setErrorMsg("");
    try {
      const data = await fetchSavings(personId, 2026);
      setSummary(data);
      setStatus("ready");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not load savings.");
      setStatus("error");
    }
  }, [personId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (status === "ready") {
      animateGlassReveal(mainRef.current);
    }
  }, [status]);

  const tailFor = (aircraftId: string) =>
    aircraft.find((a) => a.id === aircraftId)?.tail ?? "Aircraft";

  const scopeTails = aircraft.map((a) => a.tail).join(" and ") || "no aircraft";

  async function handleOpenProof(item: Saving) {
    if (!item.proofId) return;
    setProofModal({ saving: item, link: null, loading: true, error: "" });
    try {
      const link = await fetchDocumentLink(personId, item.proofId);
      setProofModal({ saving: item, link, loading: false, error: "" });
    } catch (err) {
      setProofModal({
        saving: item,
        link: null,
        loading: false,
        error: err instanceof Error ? err.message : "Could not load proof document.",
      });
    }
  }

  const provenItems = summary ? summary.items.filter((i) => i.kind !== "estimate") : [];
  const estimateItems = summary ? summary.items.filter((i) => i.kind === "estimate") : [];

  return (
    <main ref={mainRef} className="wrap">
      {status === "loading" && <LoadingState label="Loading savings..." />}
      {status === "error" && (
        <ErrorState
          title="Could not load savings"
          message={errorMsg}
          onRetry={() => void load()}
        />
      )}

      {status === "ready" && summary && (
        <>
          <div className="page-head">
            <span className="eyebrow">Audited procurement &amp; warranty recovery</span>
            <h1>{formatMoneyCents(summary.provenCents)} in proven savings</h1>
            <p className="quiet">
              {summary.year}, for {scopeTails}. Open any line to inspect the comparison quote and
              source proof.
            </p>
          </div>

          <div className="two">
            <SavingsChart
              provenCents={summary.provenCents}
              feesCents={summary.feesCents}
              afterFeesCents={summary.afterFeesCents}
              year={summary.year}
            />

            <section className="stackv glass-reveal">
              {provenItems.length === 0 ? (
                <EmptyState message="No savings recorded yet." />
              ) : (
                <div className="list">
                  {provenItems.map((item) => (
                    <details key={item.id}>
                      <summary>
                        <span>
                          <strong>{item.description}</strong>
                          <br />
                          <span className="quiet">
                            {formatSavingKind(item.kind)}, {tailFor(item.aircraftId)}
                          </span>
                        </span>
                        <span className="amt">{formatMoneyCents(item.savedCents)}</span>
                      </summary>
                      <dl className="details-dl">
                        <dt>Compared with</dt>
                        <dd>
                          {formatMoneyCents(item.baselineCents)}. {item.baselineSource}
                        </dd>
                        <dt>You paid</dt>
                        <dd>{formatMoneyCents(item.paidCents)}</dd>
                        <dt>Date</dt>
                        <dd>{formatIsoDate(item.savedOn, true)}</dd>
                        <dt>Proof</dt>
                        <dd>
                          {item.proofId ? (
                            <button type="button" onClick={() => void handleOpenProof(item)}>
                              Open proof
                            </button>
                          ) : (
                            "No proof file"
                          )}
                        </dd>
                      </dl>
                    </details>
                  ))}
                </div>
              )}

              {estimateItems.length > 0 && (
                <div className="section-block">
                  <h3>Estimated, not counted above</h3>
                  <div className="list">
                    {estimateItems.map((item) => (
                      <details key={item.id}>
                        <summary>
                          <span>
                            <strong>{item.description}</strong>
                            <br />
                            <span className="quiet">
                              {formatSavingKind(item.kind)}, {tailFor(item.aircraftId)}
                            </span>
                          </span>
                          <span className="amt">about {formatMoneyCents(item.savedCents)}</span>
                        </summary>
                        <dl className="details-dl">
                          <dt>Compared with</dt>
                          <dd>
                            {formatMoneyCents(item.baselineCents)}. {item.baselineSource}
                          </dd>
                          <dt>You paid</dt>
                          <dd>{formatMoneyCents(item.paidCents)}</dd>
                          <dt>Proof</dt>
                          <dd>Reasoning note, not counted in the proven total</dd>
                        </dl>
                      </details>
                    ))}
                  </div>
                </div>
              )}
            </section>
          </div>
        </>
      )}

      <ModalDialog
        open={proofModal !== null}
        title="Savings proof"
        onClose={() => setProofModal(null)}
      >
        {proofModal && (
          <>
            <h2>Savings proof</h2>
            <dl>
              <dt>Item</dt>
              <dd>{proofModal.saving.description}</dd>
              <dt>Aircraft</dt>
              <dd>{tailFor(proofModal.saving.aircraftId)}</dd>
              <dt>Compared with</dt>
              <dd>
                {formatMoneyCents(proofModal.saving.baselineCents)} ({proofModal.saving.baselineSource})
              </dd>
              <dt>You paid</dt>
              <dd>{formatMoneyCents(proofModal.saving.paidCents)}</dd>
              <dt>Saved</dt>
              <dd>{formatMoneyCents(proofModal.saving.savedCents)}</dd>
            </dl>
            {proofModal.loading && <p className="quiet">Generating private proof link...</p>}
            {proofModal.error && (
              <p className="error-inline" role="alert">
                {proofModal.error}
              </p>
            )}
            {proofModal.link && (
              <p className="quiet">
                Private proof link ready (expires within 5 minutes). Real file storage is wired in
                step 9.
              </p>
            )}
            <div className="acts">
              <button type="button" onClick={() => setProofModal(null)}>
                Close
              </button>
            </div>
          </>
        )}
      </ModalDialog>
    </main>
  );
}
