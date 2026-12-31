import { useCallback, useEffect, useState } from "react";
import {
  createThread,
  fetchThreads,
  sendThreadMessage,
  type Aircraft,
  type Me,
  type Permission,
  type Thread,
} from "../api/client.js";
import { ModalDialog } from "../components/ModalDialog.js";
import { EmptyState, ErrorState, LoadingState } from "../components/ScreenState.js";
import { formatIsoDate } from "../lib/format.js";

interface MessagesScreenProps {
  personId: string;
  me: Me;
  aircraft: Aircraft[];
  selectedThreadId: string | null;
  hasPermission: (perm: Permission) => boolean;
  onSelectThread: (threadId: string | null) => void;
  onToast: (message: string) => void;
}

const REQUEST_TOPICS = ["Maintenance", "Inspection", "Phone call", "Aircraft visit"] as const;

export function MessagesScreen({
  personId,
  me,
  aircraft,
  selectedThreadId,
  hasPermission,
  onSelectThread,
  onToast,
}: MessagesScreenProps) {
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [errorMsg, setErrorMsg] = useState("");
  const [threads, setThreads] = useState<Thread[]>([]);

  const [replyText, setReplyText] = useState("");
  const [replyError, setReplyError] = useState("");
  const [sendingReply, setSendingReply] = useState(false);

  const [reqOpen, setReqOpen] = useState(false);
  const [reqAircraftId, setReqAircraftId] = useState("");
  const [reqTopic, setReqTopic] = useState<string>(REQUEST_TOPICS[0]);
  const [reqDate, setReqDate] = useState("");
  const [reqNotes, setReqNotes] = useState("");
  const [reqError, setReqError] = useState("");
  const [sendingReq, setSendingReq] = useState(false);

  const canMessage = !me.isManager && hasPermission("messages");

  const load = useCallback(async () => {
    setStatus("loading");
    setErrorMsg("");
    try {
      const list = await fetchThreads(personId);
      setThreads(list);
      setStatus("ready");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not load messages.");
      setStatus("error");
    }
  }, [personId]);

  useEffect(() => {
    void load();
  }, [load]);

  const tailFor = (aircraftId: string) =>
    aircraft.find((a) => a.id === aircraftId)?.tail ?? "Aircraft";

  const aboutLabel = (t: Thread): string => {
    switch (t.about.type) {
      case "invoice":
        return "Invoice";
      case "card_charge":
        return "Card charge";
      case "report":
        return "Maintenance report";
      case "scheduling":
        return "Scheduling";
      case "aircraft":
        return "Aircraft";
    }
  };

  const authorLabel = (authorId: string): string => {
    if (authorId === me.personId) return "You";
    if (authorId === "00000002-0000-4000-8000-000000000001") return "Aircraft manager";
    return "Team member";
  };

  const activeThread = selectedThreadId
    ? (threads.find((t) => t.id === selectedThreadId) ?? null)
    : null;

  async function handleReply(e: React.FormEvent) {
    e.preventDefault();
    if (!activeThread || !replyText.trim()) return;
    setSendingReply(true);
    setReplyError("");
    try {
      await sendThreadMessage(personId, activeThread.id, replyText.trim());
      setReplyText("");
      await load();
      onToast("Message sent.");
    } catch (err) {
      setReplyError(err instanceof Error ? err.message : "Could not send message.");
    } finally {
      setSendingReply(false);
    }
  }

  async function handleRequestDate(e: React.FormEvent) {
    e.preventDefault();
    const chosenAircraftId = reqAircraftId || aircraft[0]?.id;
    const accessEntry = me.access.find((a) =>
      chosenAircraftId ? a.aircraftIds.includes(chosenAircraftId) : true,
    );
    if (!chosenAircraftId || !accessEntry || !reqDate) return;

    setSendingReq(true);
    setReqError("");
    try {
      const created = await createThread(personId, {
        clientId: accessEntry.clientId,
        aircraftId: chosenAircraftId,
        title: `${reqTopic} date`,
        about: { type: "scheduling", id: null },
        body: reqNotes.trim() || "Does this date work?",
        requestedDate: reqDate,
      });
      setReqOpen(false);
      setReqDate("");
      setReqNotes("");
      await load();
      onSelectThread(created.id);
      onToast("Date request sent.");
    } catch (err) {
      setReqError(err instanceof Error ? err.message : "Could not send date request.");
    } finally {
      setSendingReq(false);
    }
  }

  if (selectedThreadId && activeThread) {
    return (
      <main className="wrap">
        <button type="button" className="txt back-link" onClick={() => onSelectThread(null)}>
          Back to messages
        </button>

        <div className="page-head">
          <span className="eyebrow">Direct thread</span>
          <h1>{activeThread.title}</h1>
          <p className="quiet">
            About: {aboutLabel(activeThread)}, {tailFor(activeThread.aircraftId)}
          </p>
        </div>

        {activeThread.requestedDate && activeThread.dateStatus && (
          <section
            className={activeThread.dateStatus === "confirmed" ? "ask confirmed" : "ask"}
            aria-label="Date request status"
          >
            <div className="row">
              <div>
                <h3>
                  {activeThread.dateStatus === "confirmed" ? "Confirmed for" : "Requested date:"}{" "}
                  {formatIsoDate(activeThread.requestedDate, true)}
                </h3>
              </div>
              <span className={`tag ${activeThread.dateStatus === "confirmed" ? "ok" : "warn"}`}>
                {activeThread.dateStatus === "confirmed" ? "Confirmed" : "Requested"}
              </span>
            </div>
          </section>
        )}

        <div className="stackv">
          {activeThread.messages.map((m) => {
            const mine = m.authorId === me.personId;
            return (
              <div key={m.id} className={mine ? "msg me" : "msg"}>
                <small>
                  {authorLabel(m.authorId)}, {formatIsoDate(m.sentAt)}
                </small>
                {m.body}
              </div>
            );
          })}
        </div>

        <form className="form" onSubmit={(e) => void handleReply(e)}>
          <label htmlFor="reply-body">
            Your message
            <textarea
              id="reply-body"
              rows={3}
              required
              value={replyText}
              onChange={(e) => setReplyText(e.target.value)}
            />
          </label>
          {replyError && (
            <p className="error-inline" role="alert">
              {replyError}
            </p>
          )}
          <div className="acts">
            <button type="submit" className="primary" disabled={sendingReply}>
              {sendingReply ? "Sending..." : "Send"}
            </button>
          </div>
        </form>
      </main>
    );
  }

  return (
    <main className="wrap">
      <div className="head">
        <div className="page-head">
          <span className="eyebrow">Direct channel</span>
          <h1>Messages</h1>
        </div>
        {canMessage && aircraft.length > 0 && (
          <button
            type="button"
            className="primary"
            onClick={() => {
              setReqAircraftId(aircraft[0]?.id ?? "");
              setReqTopic(REQUEST_TOPICS[0]);
              setReqDate("");
              setReqNotes("");
              setReqError("");
              setReqOpen(true);
            }}
          >
            Request a date
          </button>
        )}
      </div>

      {status === "loading" && <LoadingState label="Loading messages..." />}
      {status === "error" && (
        <ErrorState
          title="Could not load messages"
          message={errorMsg}
          onRetry={() => void load()}
        />
      )}

      {status === "ready" &&
        (threads.length === 0 ? (
          <EmptyState message="No messages yet." />
        ) : (
          <div className="list">
            {threads.map((t) => {
              const lastMsg = t.messages[t.messages.length - 1];
              const preview = lastMsg ? lastMsg.body.slice(0, 80) : "";
              return (
                <div key={t.id} className="row">
                  <div>
                    <strong>{t.title}</strong>{" "}
                    {t.dateStatus && (
                      <span className={`tag ${t.dateStatus === "confirmed" ? "ok" : "warn"}`}>
                        {t.dateStatus === "confirmed" ? "Confirmed" : "Requested"}
                      </span>
                    )}
                    <br />
                    <span className="quiet">
                      About: {aboutLabel(t)}, {tailFor(t.aircraftId)}. {preview}
                    </span>
                  </div>
                  <button type="button" onClick={() => onSelectThread(t.id)}>
                    Open
                  </button>
                </div>
              );
            })}
          </div>
        ))}

      <ModalDialog
        open={reqOpen}
        title="Request a date"
        onClose={() => setReqOpen(false)}
      >
        <form className="form" onSubmit={(e) => void handleRequestDate(e)}>
          <h2>Request a date</h2>
          <label htmlFor="req-aircraft">
            Aircraft
            <select
              id="req-aircraft"
              value={reqAircraftId}
              onChange={(e) => setReqAircraftId(e.target.value)}
            >
              {aircraft.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.tail}
                </option>
              ))}
            </select>
          </label>
          <label htmlFor="req-topic">
            What for?
            <select
              id="req-topic"
              value={reqTopic}
              onChange={(e) => setReqTopic(e.target.value)}
            >
              {REQUEST_TOPICS.map((topic) => (
                <option key={topic} value={topic}>
                  {topic}
                </option>
              ))}
            </select>
          </label>
          <label htmlFor="req-date">
            Preferred date
            <input
              id="req-date"
              type="date"
              required
              value={reqDate}
              onChange={(e) => setReqDate(e.target.value)}
            />
          </label>
          <label htmlFor="req-notes">
            Anything to add?
            <textarea
              id="req-notes"
              rows={2}
              value={reqNotes}
              onChange={(e) => setReqNotes(e.target.value)}
            />
          </label>
          {reqError && (
            <p className="error-inline" role="alert">
              {reqError}
            </p>
          )}
          <div className="acts">
            <button type="submit" className="primary" disabled={sendingReq}>
              {sendingReq ? "Sending..." : "Send request"}
            </button>
            <button type="button" onClick={() => setReqOpen(false)}>
              Cancel
            </button>
          </div>
        </form>
      </ModalDialog>
    </main>
  );
}
