import { Component, type ReactNode } from "react";

interface GuardProps {
  /** After a failure, a new value gives the content another try */
  resetKey: string;
  onReset: () => void;
  children: ReactNode;
}

/** One bad record must not take the rest of the app down. */
export class Guard extends Component<GuardProps, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidUpdate(prev: GuardProps) {
    if (this.state.failed && prev.resetKey !== this.props.resetKey) this.setState({ failed: false });
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="p-3 space-y-2 text-xs text-white/85">
        <p>Could not show this.</p>
        <button
          type="button"
          onClick={() => {
            this.setState({ failed: false });
            this.props.onReset();
          }}
          className="px-3 rounded-full border border-white/25 bg-white/10 hover:bg-white/20"
        >
          Show all layers
        </button>
      </div>
    );
  }
}
