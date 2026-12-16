import React from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'An unexpected error occurred.' };
  }

  render() {
    if (this.state.hasError) {
      let friendlyMessage = this.state.message;
      try {
        const parsed = JSON.parse(this.state.message) as { error?: string; operationType?: string; path?: string };
        if (parsed.error) {
          friendlyMessage = `${parsed.error} (${parsed.operationType || 'read'} on ${parsed.path || 'resource'})`;
        }
      } catch {
        // Plain error message
      }

      return (
        <div className="flex min-h-screen items-center justify-center bg-[#F8F9F5] p-6">
          <div className="w-full max-w-lg rounded-2xl border border-black/10 bg-white p-8 shadow-sm">
            <div className="flex items-center gap-3 text-red-600">
              <AlertCircle className="h-6 w-6 shrink-0" />
              <h2 className="font-display text-xl font-bold text-[#172019]">Something went wrong</h2>
            </div>
            <p className="mt-3 text-sm text-neutral-600 break-words">{friendlyMessage}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-6 inline-flex items-center gap-2 rounded-xl bg-[#172019] px-5 py-2.5 text-sm font-semibold text-white hover:bg-black"
            >
              <RefreshCw className="h-4 w-4" />
              Reload Application
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
