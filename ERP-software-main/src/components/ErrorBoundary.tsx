import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected error occurred in the Hotel ERP.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('Hotel ERP ErrorBoundary caught error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#08080A] text-[#F6F2EA] flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-[#121215] border border-[#C8A24A]/40 p-8 space-y-5">
            <div className="flex items-center gap-3 text-[#E6CA7E]">
              <AlertTriangle className="w-6 h-6 shrink-0" />
              <h1 className="font-serif text-2xl">System Recovery Guard</h1>
            </div>
            <p className="text-sm text-[#F6F2EA]/75 leading-relaxed">
              A runtime or cloud permission exception was intercepted cleanly so your local hotel
              data remains protected.
            </p>
            <pre className="p-3 bg-[#08080A] border border-white/10 text-[11px] font-mono text-rose-300 overflow-x-auto max-h-36 whitespace-pre-wrap">
              {this.state.message}
            </pre>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                window.location.reload();
              }}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#C8A24A] text-[#08080A] text-xs font-semibold uppercase tracking-[0.16em]"
            >
              <RotateCcw className="w-4 h-4" />
              Reload Application
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
