export function LoadingState({ label }: { label: string }) {
  return (
    <section className="card" aria-busy="true" aria-live="polite">
      <p className="quiet">{label}</p>
    </section>
  );
}

export function ErrorState({
  title,
  message,
  onRetry,
}: {
  title: string;
  message: string;
  onRetry: () => void;
}) {
  return (
    <section className="card" role="alert">
      <span className="tag warn">Problem loading data</span>
      <h2>{title}</h2>
      <p className="quiet">{message}</p>
      <div className="acts">
        <button type="button" className="primary" onClick={onRetry}>
          Try again
        </button>
      </div>
    </section>
  );
}

export function EmptyState({ message }: { message: string }) {
  return (
    <section className="card">
      <p className="quiet">{message}</p>
    </section>
  );
}
