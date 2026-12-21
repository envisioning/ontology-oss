export function LoadError() {
  return (
    <div role="alert" className="space-y-2 text-xs text-white/85">
      <p>Could not load the ontology.</p>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="px-3 rounded-full border border-white/25 bg-white/10 hover:bg-white/20"
      >
        Reload
      </button>
    </div>
  );
}
