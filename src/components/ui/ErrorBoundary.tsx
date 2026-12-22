import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { formatFriendlyError } from '../../utils/firestoreErrors';

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('Application ErrorBoundary caught error:', error, info);
  }

  handleReload = () => {
    this.setState({ hasError: false, error: null });
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      const friendly = formatFriendlyError(
        this.state.error,
        'Terjadi kendala saat memproses permintaan.'
      );
      return (
        <div className="min-h-screen bg-gradient-to-br from-[#EAF5FB] via-[#F2F9F6] to-[#E6F4F1] flex items-center justify-center p-6">
          <div className="w-full max-w-md rounded-3xl bg-white p-8 shadow-xl border border-slate-200/80 text-center space-y-4">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-red-50 text-red-600 border border-red-100">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <h2 className="text-lg font-bold text-slate-900">Terjadi Kendala Sistem</h2>
            <p className="text-xs text-slate-600 leading-relaxed">{friendly}</p>
            <button
              type="button"
              onClick={this.handleReload}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-mayapada-btn px-5 py-2.5 text-xs font-semibold text-white shadow-sm"
            >
              <RotateCcw className="h-4 w-4" />
              <span>Muat Ulang Aplikasi</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
