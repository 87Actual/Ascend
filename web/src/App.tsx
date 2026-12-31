import { useCallback, useEffect, useRef, useState } from "react";
import { fetchBrand, fetchDesignTokens, type Brand } from "./api/client.js";
import { SampleBanner } from "./components/SampleBanner.js";
import { animateJetEntrance } from "./lib/d3-motion.js";
import { applyDesignTokens, monogramForName, type DesignTokens } from "./lib/tokens.js";

type LoadState =
  | { status: "loading" }
  | { status: "ready"; tokens: DesignTokens; brand: Brand }
  | { status: "error"; message: string };

export function App() {
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const jetRef = useRef<SVGGElement | null>(null);

  const load = useCallback(async () => {
    setState({ status: "loading" });
    try {
      const [tokens, brand] = await Promise.all([fetchDesignTokens(), fetchBrand()]);
      applyDesignTokens({
        ...tokens,
        brand: {
          ...tokens.brand,
          name: brand.name,
          color: brand.color,
        },
      });
      document.title = `${brand.name} — Aircraft owner portal`;
      setState({ status: "ready", tokens, brand });
    } catch (err) {
      setState({
        status: "error",
        message: err instanceof Error ? err.message : "Could not connect to the portal server.",
      });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (state.status === "ready") {
      animateJetEntrance(jetRef.current);
    }
  }, [state]);

  const brandName = state.status === "ready" ? state.brand.name : "Your Company";
  const brandColor = state.status === "ready" ? state.brand.color : "#1746d1";

  return (
    <>
      <SampleBanner />
      <header className="app-header">
        <div className="wrap">
          <div className="brand-mark">
            <span className="brand-monogram" aria-hidden="true">
              {monogramForName(brandName)}
            </span>
            <span>{brandName}</span>
          </div>
          <span className="quiet">Release 1 setup</span>
        </div>
      </header>

      <section className="hero" aria-label="Portal header">
        <div className="wrap">
          <h1>{brandName}</h1>
          <p className="hero-lead">
            Aircraft owner portal foundation is running. Brand name and main color come live from{" "}
            <code>design/tokens.json</code> through the sample-data API.
          </p>
          <svg
            viewBox="0 0 1120 250"
            role="img"
            aria-label="Business jet parked on the ramp"
          >
            <g fill="var(--cloud)">
              <rect x="60" y="52" width="230" height="26" rx="13" />
              <rect x="130" y="34" width="120" height="30" rx="15" />
              <rect x="800" y="26" width="210" height="24" rx="12" />
              <rect x="770" y="42" width="130" height="22" rx="11" />
            </g>
            <rect y="212" width="1120" height="38" fill="var(--ramp)" />
            <ellipse cx="560" cy="222" rx="360" ry="7" fill="#0003" />
            <g ref={jetRef}>
              <path d="M232 118 196 26h52l74 92z" fill="var(--brand)" />
              <path d="M178 26q2-9 14-9h78q10 0 14 9z" fill="#e8edf1" />
              <path
                d="M222 122c60-16 130-20 210-20h330c70 0 118 14 150 38 10 8 8 16-4 20-34 12-90 16-150 16H420c-80 0-150-22-198-46z"
                fill="#ffffff"
              />
              <path
                d="M222 130c50 24 118 46 198 46h338c60 0 116-4 150-16 8-3 11-8 9-13-40 11-100 13-160 13H430c-80 0-150-12-208-30z"
                fill="#cfd8df"
              />
              <path d="M826 110c26 5 48 13 66 25h-54q-14 0-16-12z" fill="#22303c" />
              <g fill="#22303c">
                {[470, 520, 570, 620, 670, 720].map((x) => (
                  <rect key={x} x={x} y="118" width="26" height="18" rx="8" />
                ))}
              </g>
              <rect
                x="768"
                y="112"
                width="30"
                height="54"
                rx="6"
                fill="none"
                stroke="#aab6c0"
                strokeWidth="2"
              />
              <path
                d="M330 92q0-12 14-12h92q20 0 24 16 2 22-24 22h-92q-14 0-14-12z"
                fill="#e8edf1"
              />
              <path d="M446 82q14 4 14 15t-14 19q-8-17 0-34z" fill="#53626e" />
              <path d="m470 164-112 26h76l190-20 26-8z" fill="#e8edf1" />
              <path d="m358 190-12-30h12l22 26z" fill="var(--brand)" />
              <g fill="#53626e">
                <rect x="541" y="174" width="8" height="26" />
                <rect x="812" y="172" width="7" height="28" />
                <circle cx="545" cy="204" r="13" />
                <circle cx="815" cy="206" r="11" />
              </g>
            </g>
          </svg>
        </div>
      </section>

      <main className="wrap">
        {state.status === "error" ? (
          <section className="card" role="alert">
            <span className="status-pill error">Connection problem</span>
            <h2>Could not load brand settings</h2>
            <p className="quiet">{state.message}</p>
            <div className="actions">
              <button type="button" className="primary" onClick={() => void load()}>
                Try again
              </button>
            </div>
          </section>
        ) : (
          <div className="grid">
            <section className="card">
              <span className="status-pill">Live from design/tokens.json</span>
              <h2>Active brand</h2>
              <div className="swatch-row">
                <div className="swatch" aria-hidden="true" />
                <div>
                  <div>
                    <strong>{brandName}</strong>
                  </div>
                  <div className="quiet">Main color: {brandColor}</div>
                </div>
              </div>
              <p className="quiet">
                Change <code>brand.color</code> in <code>design/tokens.json</code> and reload this
                page to see the brand color update right away.
              </p>
              <div className="actions">
                <button type="button" className="primary" onClick={() => void load()}>
                  Reload tokens
                </button>
              </div>
            </section>

            <section className="card">
              <span className="status-pill">Sample API online</span>
              <h2>Step 1 ready</h2>
              <p className="quiet">
                The Rust server is answering the OpenAPI contract from{" "}
                <code>api/sample-data.json</code> with in-memory changes and full access checks.
              </p>
              <p className="quiet">
                Owner, accounting, and manager screens will be added next in steps 2 through 4.
              </p>
            </section>
          </div>
        )}
      </main>
    </>
  );
}
