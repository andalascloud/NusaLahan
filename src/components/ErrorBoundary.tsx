import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'Terjadi gangguan tak terduga saat memuat tampilan.',
    };
  }

  componentDidCatch(error: Error): void {
    console.error('ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#F7F8F6] px-6">
          <div className="max-w-md w-full bg-white border border-[#E2E6E1] rounded-xl p-8">
            <h2 className="text-lg font-semibold text-[#0F172A]">Tampilan tidak dapat dimuat</h2>
            <p className="mt-2 text-sm text-[#475569] leading-relaxed">
              Aplikasi mengalami kendala sementara. Muat ulang halaman untuk melanjutkan aktivitas Anda.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-6 px-4 py-2 text-sm font-medium text-white bg-[#3D6B57] hover:bg-[#2F5444] rounded-lg transition-colors"
            >
              Muat Ulang Halaman
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
