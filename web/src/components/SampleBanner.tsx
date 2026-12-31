import type { DevPersonSummary } from "../api/client.js";

const DEV_SWITCH_ENABLED = process.env.DEV_PERSON_SWITCH === "true";

interface SampleBannerProps {
  people: DevPersonSummary[];
  selectedPersonId: string;
  onSelectPerson: (personId: string) => void;
  onResetSampleData?: () => void;
}

export function SampleBanner({
  people,
  selectedPersonId,
  onSelectPerson,
  onResetSampleData,
}: SampleBannerProps) {
  return (
    <div className="sample-banner" role="region" aria-label="Sample data controls">
      <div className="wrap">
        {DEV_SWITCH_ENABLED && people.length > 0 ? (
          <>
            <label className="dev-switch" htmlFor="dev-person-select">
              <span>View as</span>
              <select
                id="dev-person-select"
                value={selectedPersonId}
                onChange={(e) => onSelectPerson(e.target.value)}
              >
                {people.map((p) => (
                  <option key={p.personId} value={p.personId}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
            {onResetSampleData && (
              <button type="button" className="dev-reset" onClick={onResetSampleData}>
                Reset sample data
              </button>
            )}
          </>
        ) : (
          <span className="sample-badge">
            <span className="sample-dot" aria-hidden="true" />
            Sample data
          </span>
        )}
        <span className="sample-note">
          Sample data. Changes stay in memory and nothing is sent or charged.
        </span>
      </div>
    </div>
  );
}
