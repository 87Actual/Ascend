import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  fetchAircraft,
  fetchBrand,
  fetchDesignTokens,
  fetchDevPeople,
  fetchMe,
  resetDevSampleData,
  type Aircraft,
  type Brand,
  type DevPersonSummary,
  type Me,
  type Permission,
} from "./api/client.js";
import { SampleBanner } from "./components/SampleBanner.js";
import { ErrorState, LoadingState } from "./components/ScreenState.js";
import { applyDesignTokens, monogramForName } from "./lib/tokens.js";
import { AgreementScreen } from "./screens/AgreementScreen.js";
import { HomeScreen } from "./screens/HomeScreen.js";
import { InvoiceScreen } from "./screens/InvoiceScreen.js";
import { MessagesScreen } from "./screens/MessagesScreen.js";
import { MoneyScreen } from "./screens/MoneyScreen.js";
import { ReportsScreen } from "./screens/ReportsScreen.js";
import { SavingsScreen } from "./screens/SavingsScreen.js";

type ViewName = "home" | "money" | "savings" | "reports" | "messages" | "agreement";

const DEFAULT_DANA_ID = "00000002-0000-4000-8000-000000000002";

export function App() {
  const [brand, setBrand] = useState<Brand>({ name: "Your Company", color: "#1746d1" });
  const [devPeople, setDevPeople] = useState<DevPersonSummary[]>([]);
  const [personId, setPersonId] = useState<string>(DEFAULT_DANA_ID);

  const [sessionStatus, setSessionStatus] = useState<"loading" | "ready" | "error">("loading");
  const [sessionError, setSessionError] = useState("");
  const [me, setMe] = useState<Me | null>(null);
  const [aircraft, setAircraft] = useState<Aircraft[]>([]);
  const [selectedAircraftId, setSelectedAircraftId] = useState<string>("");

  const [view, setView] = useState<ViewName>("home");
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<string | null>(null);
  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);

  const [toast, setToast] = useState<string>("");
  const toastTimer = useRef<number | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current !== null) {
      window.clearTimeout(toastTimer.current);
    }
    toastTimer.current = window.setTimeout(() => setToast(""), 4200);
  }, []);

  // Load live design/tokens.json + dev person switcher list on boot
  useEffect(() => {
    let active = true;
    async function init() {
      try {
        const [tokens, liveBrand] = await Promise.all([
          fetchDesignTokens(),
          fetchBrand(DEFAULT_DANA_ID),
        ]);
        if (!active) return;
        applyDesignTokens({
          ...tokens,
          brand: { ...tokens.brand, name: liveBrand.name, color: liveBrand.color },
        });
        setBrand(liveBrand);
        document.title = `${liveBrand.name} — Aircraft owner portal`;
      } catch {
        // Fallback defaults remain applied
      }
      if (process.env.DEV_PERSON_SWITCH === "true") {
        try {
          const people = await fetchDevPeople();
          if (active && people.length > 0) {
            setDevPeople(people);
          }
        } catch {
          // Ignore if dev endpoint is disabled
        }
      }
    }
    void init();
    return () => {
      active = false;
    };
  }, []);

  const loadSession = useCallback(async (pid: string) => {
    setSessionStatus("loading");
    setSessionError("");
    try {
      const [meData, aircraftList, liveBrand] = await Promise.all([
        fetchMe(pid),
        fetchAircraft(pid),
        fetchBrand(pid),
      ]);
      setMe(meData);
      setAircraft(aircraftList);
      setBrand(liveBrand);
      setSelectedAircraftId((prev) =>
        aircraftList.some((a) => a.id === prev) ? prev : (aircraftList[0]?.id ?? ""),
      );
      setSessionStatus("ready");
    } catch (err) {
      setSessionError(err instanceof Error ? err.message : "Could not load your account.");
      setSessionStatus("error");
    }
  }, []);

  useEffect(() => {
    void loadSession(personId);
  }, [personId, loadSession]);

  const hasPermission = useCallback(
    (perm: Permission): boolean => {
      if (!me) return false;
      if (me.isManager) return true;
      return me.access.some((a) => a.active && a.permissions.includes(perm));
    },
    [me],
  );

  const navItems = useMemo<Array<{ id: Exclude<ViewName, "agreement">; label: string }>>(() => {
    if (!me) return [];
    const isAccountingOnly =
      !me.isManager && me.access.length > 0 && me.access.every((a) => a.role === "accounting");
    const items: Array<{ id: Exclude<ViewName, "agreement">; label: string }> = [];
    if (!isAccountingOnly) items.push({ id: "home", label: "Home" });
    if (hasPermission("invoices")) items.push({ id: "money", label: "Money" });
    if (hasPermission("savings")) items.push({ id: "savings", label: "Savings" });
    if (hasPermission("reports")) items.push({ id: "reports", label: "Reports" });
    items.push({ id: "messages", label: "Messages" });
    return items;
  }, [me, hasPermission]);

  // Ensure current view is always valid for the signed-in person
  useEffect(() => {
    if (view === "agreement") return;
    if (navItems.length > 0 && !navItems.some((item) => item.id === view)) {
      setView(navItems[0]!.id);
      setSelectedInvoiceId(null);
      setSelectedReportId(null);
      setSelectedThreadId(null);
    }
  }, [navItems, view]);

  const navigate = useCallback((nextView: ViewName, detailId?: string) => {
    setView(nextView);
    setSelectedInvoiceId(nextView === "money" && detailId ? detailId : null);
    setSelectedReportId(nextView === "reports" && detailId ? detailId : null);
    setSelectedThreadId(nextView === "messages" && detailId ? detailId : null);
    window.scrollTo(0, 0);
  }, []);

  const handleSelectPerson = useCallback((nextId: string) => {
    setPersonId(nextId);
    setSelectedInvoiceId(null);
    setSelectedReportId(null);
    setSelectedThreadId(null);
    setView("home");
    setToast("");
  }, []);

  const handleResetSampleData = useCallback(async () => {
    try {
      await resetDevSampleData();
      setPersonId(DEFAULT_DANA_ID);
      setSelectedInvoiceId(null);
      setSelectedReportId(null);
      setSelectedThreadId(null);
      setView("home");
      await loadSession(DEFAULT_DANA_ID);
      showToast("Sample data restored.");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not reset sample data.");
    }
  }, [loadSession, showToast]);

  return (
    <>
      <SampleBanner
        people={devPeople}
        selectedPersonId={personId}
        onSelectPerson={handleSelectPerson}
        onResetSampleData={() => void handleResetSampleData()}
      />

      <header className="app-header">
        <div className="wrap">
          <div className="brand-mark">
            <span className="brand-monogram" aria-hidden="true">
              {monogramForName(brand.name)}
            </span>
            <span>{brand.name}</span>
          </div>

          {navItems.length > 0 && (
            <nav className="main-nav" aria-label="Main">
              {navItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-current={view === item.id ? "page" : undefined}
                  onClick={() => navigate(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </nav>
          )}

          {sessionStatus === "ready" && me && (
            <button
              type="button"
              className="agreement-pill"
              aria-current={view === "agreement" ? "page" : undefined}
              onClick={() => navigate("agreement")}
            >
              Agreement
            </button>
          )}
        </div>
      </header>

      {sessionStatus === "loading" && (
        <main className="wrap">
          <LoadingState label="Loading your portal..." />
        </main>
      )}

      {sessionStatus === "error" && (
        <main className="wrap">
          <ErrorState
            title="Could not open portal"
            message={sessionError}
            onRetry={() => void loadSession(personId)}
          />
        </main>
      )}

      {sessionStatus === "ready" && me && (
        <>
          {view === "home" && (
            <HomeScreen
              personId={personId}
              me={me}
              aircraft={aircraft}
              selectedAircraftId={selectedAircraftId}
              onSelectAircraft={setSelectedAircraftId}
              hasPermission={hasPermission}
              onNavigate={(target, detailId) => navigate(target, detailId)}
              onToast={showToast}
            />
          )}

          {view === "money" &&
            (selectedInvoiceId ? (
              <InvoiceScreen
                personId={personId}
                me={me}
                invoiceId={selectedInvoiceId}
                aircraft={aircraft}
                hasPermission={hasPermission}
                onBack={() => setSelectedInvoiceId(null)}
                onToast={showToast}
              />
            ) : (
              <MoneyScreen
                personId={personId}
                me={me}
                aircraft={aircraft}
                hasPermission={hasPermission}
                onOpenInvoice={(id) => {
                  setSelectedInvoiceId(id);
                  window.scrollTo(0, 0);
                }}
                onOpenAgreement={() => navigate("agreement")}
                onToast={showToast}
              />
            ))}

          {view === "savings" && <SavingsScreen personId={personId} aircraft={aircraft} />}

          {view === "reports" && (
            <ReportsScreen
              personId={personId}
              me={me}
              aircraft={aircraft}
              selectedReportId={selectedReportId}
              onSelectReport={(id) => {
                setSelectedReportId(id);
                window.scrollTo(0, 0);
              }}
              onToast={showToast}
            />
          )}

          {view === "messages" && (
            <MessagesScreen
              personId={personId}
              me={me}
              aircraft={aircraft}
              selectedThreadId={selectedThreadId}
              hasPermission={hasPermission}
              onSelectThread={(id) => {
                setSelectedThreadId(id);
                window.scrollTo(0, 0);
              }}
              onToast={showToast}
            />
          )}

          {view === "agreement" && (
            <AgreementScreen
              personId={personId}
              me={me}
              brand={brand}
              aircraft={aircraft}
              onToast={showToast}
            />
          )}
        </>
      )}

      {toast && (
        <div className="toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </>
  );
}
