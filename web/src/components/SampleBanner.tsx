export function SampleBanner() {
  return (
    <div className="sample-banner" role="region" aria-label="Sample data notice">
      <div className="wrap">
        <span className="sample-badge">
          <span className="sample-dot" aria-hidden="true" />
          Sample data
        </span>
        <span className="sample-note">
          Made-up records only. Changes stay in memory and nothing is sent or charged.
        </span>
      </div>
    </div>
  );
}
