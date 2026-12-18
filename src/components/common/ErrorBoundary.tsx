import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public override state: ErrorBoundaryState = { hasError: false };

  public static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  public override componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Error details intentionally withheld from UI output.
  }

  private readonly handleReset = (): void => {
    this.setState({ hasError: false });
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  public override render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 p-6">
        <div
          role="alert"
          className="max-w-md w-full rounded-xl border border-rose-200 dark:border-rose-900 bg-white dark:bg-slate-900 p-6 shadow-sm"
        >
          <h1 className="text-lg font-semibold text-rose-900 dark:text-rose-200">
            Something went wrong
          </h1>
          <p className="mt-2 text-sm text-slate-700 dark:text-slate-300">
            The planner hit an unexpected interface error. Reload the page to restore the last valid
            festival schedule.
          </p>
          <button
            type="button"
            onClick={this.handleReset}
            className="mt-4 inline-flex items-center rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
          >
            Reload planner
          </button>
        </div>
      </div>
    );
  }
}
