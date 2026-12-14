import React from 'react';
import { RotateCcw, AlertTriangle } from 'lucide-react';
import { getFriendlyErrorMessage } from '../lib/firebase';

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
      message: getFriendlyErrorMessage(error),
    };
  }

  componentDidCatch(error: Error): void {
    console.error('Erreur interceptée par ErrorBoundary:', error);
  }

  render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div className="min-h-dvh bg-[var(--ios-bg)] text-[var(--ios-label)] flex items-center justify-center p-4 safe-top safe-bottom">
          <div className="ios-card w-full max-w-md p-6 text-center space-y-4">
            <div className="w-12 h-12 rounded-[14px] bg-[var(--ios-danger)]/12 text-[var(--ios-danger)] flex items-center justify-center mx-auto">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h1 className="font-display text-xl font-bold">
              Oups, un problème est survenu
            </h1>
            <p className="text-sm text-[var(--ios-label-secondary)] leading-relaxed">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="w-full min-h-[48px] px-5 rounded-[16px] bg-[var(--ios-accent)] text-white font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              Recharger l&apos;application
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
