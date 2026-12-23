import React from 'react';
import { signOut } from 'firebase/auth';
import { AlertTriangle, LogOut, RefreshCw } from 'lucide-react';
import { auth } from '../lib/firebase';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  firestorePath?: string | null;
  activeEmail?: string | null;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
      firestorePath: null,
      activeEmail: null,
    };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let errorMessage = error?.message || 'An unexpected error occurred.';
    let firestorePath: string | null = null;
    let activeEmail: string | null = auth.currentUser?.email || null;

    if (errorMessage.trim().startsWith('{')) {
      try {
        const parsed = JSON.parse(errorMessage) as {
          error?: string;
          path?: string | null;
          operationType?: string;
          authInfo?: { email?: string | null };
        };
        if (parsed.error) {
          errorMessage = parsed.operationType
            ? `${parsed.operationType.toUpperCase()} failed: ${parsed.error}`
            : parsed.error;
        }
        if (parsed.path) firestorePath = parsed.path;
        if (parsed.authInfo?.email) activeEmail = parsed.authInfo.email;
      } catch {
        // Keep original message
      }
    }

    return {
      hasError: true,
      errorMessage,
      firestorePath,
      activeEmail,
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('[ErrorBoundary]', error, info.componentStack);
  }

  private handleContinue = () => {
    this.setState({
      hasError: false,
      errorMessage: '',
      firestorePath: null,
    });
  };

  private handleReload = () => {
    window.location.reload();
  };

  private handleSignOutAndReload = async () => {
    try {
      await signOut(auth);
    } catch {
      // Ignore sign-out failure and reload cleanly
    }
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-dvh w-full bg-white dark:bg-[#212121] text-[#0d0d0d] dark:text-[#ececec] flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-2xl bg-[#f9f9f9] dark:bg-[#2f2f2f] border border-rose-500/30 p-6 space-y-4 shadow-xl">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5 text-rose-500" />
            </div>
            <div>
              <h1 className="font-display text-base font-semibold">
                Session or Data Error
              </h1>
              <p className="text-xs text-[#6e6e80] dark:text-[#9b9b9b]">
                {this.state.activeEmail
                  ? `Signed in as ${this.state.activeEmail}`
                  : 'AI Memory Pass encountered a runtime error'}
              </p>
            </div>
          </div>

          <div className="rounded-xl bg-black/[0.04] dark:bg-[#212121] border border-black/[0.08] dark:border-white/[0.08] p-3 text-xs font-mono break-words space-y-1">
            <p className="text-rose-600 dark:text-rose-300">{this.state.errorMessage}</p>
            {this.state.firestorePath && (
              <p className="text-[#6e6e80] dark:text-[#9b9b9b]">
                Path: {this.state.firestorePath}
              </p>
            )}
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <button
              type="button"
              onClick={this.handleContinue}
              className="flex-1 min-h-[42px] px-3 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer hover:opacity-90"
            >
              <span>Try Continue</span>
            </button>
            <button
              type="button"
              onClick={this.handleReload}
              className="flex-1 min-h-[42px] px-3 py-2 rounded-xl bg-[#0d0d0d] dark:bg-white text-white dark:text-[#0d0d0d] text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer hover:opacity-90"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Reload App</span>
            </button>
            <button
              type="button"
              onClick={() => void this.handleSignOutAndReload()}
              className="flex-1 min-h-[42px] px-3 py-2 rounded-xl bg-black/[0.06] dark:bg-[#212121] border border-black/[0.08] dark:border-white/[0.1] text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer hover:opacity-90"
            >
              <LogOut className="w-3.5 h-3.5 text-amber-500" />
              <span>Switch Account</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
}
