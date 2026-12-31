import { useCallback, useEffect, useState } from "react";
import {
  createThread,
  fetchDocumentLink,
  fetchReport,
  fetchReports,
  type Aircraft,
  type Me,
  type Report,
} from "../api/client.js";
import { ModalDialog } from "../components/ModalDialog.js";
import { EmptyState, ErrorState, LoadingState } from "../components/ScreenState.js";
import { formatIsoDate } from "../lib/format.js";

interface ReportsScreenProps {
  personId: string;
  me: Me;
  aircraft: Aircraft[];
  selectedReportId: string | null;
  onSelectReport: (reportId: string | null) => void;
  onToast: (message: string) => void;
}

export function ReportsScreen({
  personId,
  me,
  aircraft,
  selectedReportId,
  onSelectReport,
  onToast,
}: ReportsScreenProps) {
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [errorMsg, setErrorMsg] = useState("");
  const [reports, setReports] = useState<Report[]>([]);
  const [activeReport, setActiveReport] = useState<Report | null>(null);

  const [askModalOpen, setAskModalOpen] = useState(false);
  const [questionText, setQuestionText] = useState("");
  const [modalError, setModalError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    setStatus("loading");
    setErrorMsg("");
    try {
      if (selectedReportId) {
        const rep = await fetchReport(personId, selectedReportId);
        setActiveReport(rep);
      } else {
        const list = await fetchReports(personId);
        setReports(list);
        setActiveReport(null);
      }
      setStatus("ready");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not load maintenance reports.");
      setStatus("error");
    }
  }, [personId, selectedReportId]);

  useEffect(() => {
    void load();
  }, [load]);

  const aircraftFor = (aircraftId: string) => aircraft.find((a) => a.id === aircraftId);

  async function handleAskSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!activeReport || !questionText.trim()) return;
    setSubmitting(true);
    setModalError("");
    try {
      await createThread(personId, {
        clientId: activeReport.clientId,
        aircraftId: activeReport.aircraftId,
        title: `Question about ${activeReport.title}`,
        about: { type: "report", id: activeReport.id },
        body: questionText.trim(),
      });
      setAskModalOpen(false);
      setQuestionText("");
      onToast("Sent. The reply will appear in Messages.");
    } catch (err) {
      setModalError(err instanceof Error ? err.message : "Could not send your question.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleOpenSourceFile(documentId: string) {
    try {
      await fetchDocumentLink(personId, documentId);
      onToast("Source file link ready (expires within 5 minutes).");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Could not open source file.");
    }
  }

  if (selectedReportId) {
    const ac = activeReport ? aircraftFor(activeReport.aircraftId) : undefined;
    return (
      <main className="wrap">
        <button type="button" className="txt back-link" onClick={() => onSelectReport(null)}>
          Back to reports
        </button>

        {status === "loading" && <LoadingState label="Loading maintenance report..." />}
        {status === "error" && (
          <ErrorState
            title="Could not load report"
            message={errorMsg}
            onRetry={() => void load()}
          />
        )}

        {status === "ready" && activeReport && (
          <div className="stackv">
            <div className="page-head">
              <span className="eyebrow">Monthly technical briefing</span>
              <h1>{activeReport.title}</h1>
              <p className="quiet">
                {ac ? `${ac.tail}, ${ac.makeModel}. ` : ""}
                Published {formatIsoDate(activeReport.publishedOn, true)}.
              </p>
            </div>

            <p className="report-summary">{activeReport.summary}</p>

            <div className="two">
              <section className="section-block">
                <h2>Completed</h2>
                {activeReport.completed.length === 0 ? (
                  <p className="quiet">Nothing listed for this period.</p>
                ) : (
                  <div className="list">
                    {activeReport.completed.map((item) => (
                      <div key={item}>{item}</div>
                    ))}
                  </div>
                )}
              </section>

              <section className="section-block">
                <h2>Coming up</h2>
                {activeReport.comingUp.length === 0 ? (
                  <p className="quiet">No upcoming items listed.</p>
                ) : (
                  <div className="list">
                    {activeReport.comingUp.map((item) => (
                      <div key={item}>{item}</div>
                    ))}
                  </div>
                )}
              </section>
            </div>

            <div className="acts">
              {!me.isManager && (
                <button
                  type="button"
                  onClick={() => {
                    setModalError("");
                    setQuestionText("");
                    setAskModalOpen(true);
                  }}
                >
                  Ask about this report
                </button>
              )}
              {activeReport.documentId && (
                <button
                  type="button"
                  onClick={() => void handleOpenSourceFile(activeReport.documentId!)}
                >
                  Open source file
                </button>
              )}
            </div>

            <p className="quiet">
              This is a summary for you. The official maintenance records stay in the
              aircraft&apos;s own logs and in CMP.
            </p>
          </div>
        )}

        <ModalDialog
          open={askModalOpen && activeReport !== null}
          title="Ask about this report"
          onClose={() => setAskModalOpen(false)}
        >
          {activeReport && (
            <form className="form" onSubmit={(e) => void handleAskSubmit(e)}>
              <h2>Ask about this report</h2>
              <p className="quiet">
                {activeReport.title}
                {ac ? `, ${ac.tail}` : ""}
              </p>
              <label htmlFor="report-question">
                Your question
                <textarea
                  id="report-question"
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
                <button type="button" onClick={() => setAskModalOpen(false)}>
                  Cancel
                </button>
              </div>
            </form>
          )}
        </ModalDialog>
      </main>
    );
  }

  return (
    <main className="wrap">
      <div className="page-head">
        <span className="eyebrow">Technical briefings</span>
        <h1>Maintenance reports</h1>
      </div>
      {status === "loading" && <LoadingState label="Loading maintenance reports..." />}
      {status === "error" && (
        <ErrorState
          title="Could not load reports"
          message={errorMsg}
          onRetry={() => void load()}
        />
      )}
      {status === "ready" &&
        (reports.length === 0 ? (
          <EmptyState message="No reports yet. Your manager publishes one each month." />
        ) : (
          <div className="list">
            {reports.map((rep) => {
              const ac = aircraftFor(rep.aircraftId);
              return (
                <div key={rep.id} className="row">
                  <div>
                    <strong>{rep.title}</strong>
                    <br />
                    <span className="quiet">
                      {ac ? `${ac.tail}, ` : ""}
                      {formatIsoDate(rep.publishedOn, true)}
                    </span>
                  </div>
                  <button type="button" onClick={() => onSelectReport(rep.id)}>
                    Read
                  </button>
                </div>
              );
            })}
          </div>
        ))}
    </main>
  );
}
