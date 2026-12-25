import { useEffect } from 'react';
import { ArrowLeft } from 'lucide-react';
import type { SitePage, SitePageSlug } from '../types/domain';
import { getDefaultSitePage } from '../data/defaultSitePages';
import { SafeFormattedText } from '../lib/safeMarkdown';

interface InfoPageViewProps {
  slug: SitePageSlug;
  pages: SitePage[];
  onSelectPage: (slug: SitePageSlug) => void;
  onBackToMap: () => void;
}

const PAGE_LABELS: { slug: SitePageSlug; label: string }[] = [
  { slug: 'about', label: 'Tentang Kami' },
  { slug: 'terms', label: 'Syarat & Ketentuan' },
  { slug: 'privacy', label: 'Kebijakan Privasi' },
];

function formatUpdatedDate(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

export function InfoPageView({ slug, pages, onSelectPage, onBackToMap }: InfoPageViewProps) {
  const page = pages.find((p) => p.slug === slug) ?? getDefaultSitePage(slug);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [slug]);

  return (
    <div className="max-w-4xl mx-auto px-4 lg:px-8 py-8 lg:py-12 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#E2E6E1] pb-5">
        <button
          type="button"
          onClick={onBackToMap}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#475569] hover:text-[#0F172A] transition-colors w-fit"
        >
          <ArrowLeft className="w-4 h-4" />
          Kembali ke Peta Kavling
        </button>

        <nav
          aria-label="Navigasi halaman informasi"
          className="flex flex-wrap items-center gap-4 text-xs font-medium"
        >
          {PAGE_LABELS.map((item) => {
            const active = item.slug === slug;
            return (
              <button
                key={item.slug}
                type="button"
                onClick={() => onSelectPage(item.slug)}
                className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'text-[#0F172A] border-[#3D6B57]'
                    : 'text-[#64748B] border-transparent hover:text-[#0F172A]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>
      </div>

      <article className="bg-white border border-[#E2E6E1] rounded-xl px-6 sm:px-10 py-8 sm:py-10 space-y-6">
        <header className="border-b border-[#E2E6E1] pb-6 space-y-2.5">
          <h1
            className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0F172A]"
            style={{ fontFamily: 'var(--font-display)', textWrap: 'balance' }}
          >
            {page.title}
          </h1>
          {page.subtitle && (
            <p className="text-sm sm:text-[15px] text-[#475569] leading-relaxed max-w-2xl">
              {page.subtitle}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#64748B] pt-1">
            <span>
              Terakhir diperbarui{' '}
              <span className="font-mono tabular-nums text-[#475569]">
                {formatUpdatedDate(page.updatedAt)}
              </span>
            </span>
            {page.updatedBy && (
              <>
                <span aria-hidden="true">·</span>
                <span>Oleh {page.updatedBy}</span>
              </>
            )}
          </div>
        </header>

        <div className="max-w-[70ch]">
          <SafeFormattedText content={page.content} />
        </div>
      </article>
    </div>
  );
}
