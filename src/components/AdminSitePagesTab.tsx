import { useEffect, useRef, useState } from 'react';
import {
  Bold,
  Check,
  Heading2,
  Heading3,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  Quote,
  RotateCcw,
} from 'lucide-react';
import type { SitePage, SitePageSlug } from '../types/domain';
import { getDefaultSitePage } from '../data/defaultSitePages';
import { SafeFormattedText } from '../lib/safeMarkdown';

interface AdminSitePagesTabProps {
  pages: SitePage[];
  onSavePage: (params: {
    slug: SitePageSlug;
    title: string;
    subtitle: string;
    content: string;
  }) => Promise<SitePage>;
}

const PAGE_TABS: { slug: SitePageSlug; label: string }[] = [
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
    month: 'short',
    year: 'numeric',
  });
}

export function AdminSitePagesTab({ pages, onSavePage }: AdminSitePagesTabProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [selectedSlug, setSelectedSlug] = useState<SitePageSlug>('about');
  const [mobilePane, setMobilePane] = useState<'edit' | 'preview'>('edit');

  const activeSource = pages.find((p) => p.slug === selectedSlug) ?? getDefaultSitePage(selectedSlug);

  const [title, setTitle] = useState(activeSource.title);
  const [subtitle, setSubtitle] = useState(activeSource.subtitle);
  const [content, setContent] = useState(activeSource.content);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const src = pages.find((p) => p.slug === selectedSlug) ?? getDefaultSitePage(selectedSlug);
    setTitle(src.title);
    setSubtitle(src.subtitle);
    setContent(src.content);
    setError('');
  }, [selectedSlug, pages]);

  const isDirty =
    title !== activeSource.title ||
    subtitle !== activeSource.subtitle ||
    content !== activeSource.content;

  const insertFormatting = (prefix: string, suffix = '', placeholder = '') => {
    const el = textareaRef.current;
    if (!el) {
      setContent((prev) => `${prev}${prev.endsWith('\n') || !prev ? '' : '\n'}${prefix}${placeholder}${suffix}`);
      return;
    }
    const start = el.selectionStart ?? content.length;
    const end = el.selectionEnd ?? content.length;
    const selected = content.slice(start, end) || placeholder;
    const next = content.slice(0, start) + prefix + selected + suffix + content.slice(end);
    setContent(next);
    requestAnimationFrame(() => {
      el.focus();
      const cursorStart = start + prefix.length;
      const cursorEnd = cursorStart + selected.length;
      el.setSelectionRange(cursorStart, cursorEnd);
    });
  };

  const insertLinePrefix = (linePrefix: string, placeholder: string) => {
    const el = textareaRef.current;
    if (!el) {
      setContent((prev) => `${prev}${prev.endsWith('\n') || !prev ? '' : '\n'}${linePrefix}${placeholder}`);
      return;
    }
    const start = el.selectionStart ?? content.length;
    const end = el.selectionEnd ?? content.length;
    const before = content.slice(0, start);
    const needsLeadingNewline = before.length > 0 && !before.endsWith('\n');
    const selected = content.slice(start, end) || placeholder;
    const inserted = `${needsLeadingNewline ? '\n' : ''}${linePrefix}${selected}`;
    const next = content.slice(0, start) + inserted + content.slice(end);
    setContent(next);
    requestAnimationFrame(() => {
      el.focus();
      const cursorPos = start + (needsLeadingNewline ? 1 : 0) + linePrefix.length;
      el.setSelectionRange(cursorPos, cursorPos + selected.length);
    });
  };

  const handleSave = async () => {
    if (!title.trim()) {
      setError('Judul halaman wajib diisi.');
      return;
    }
    if (!content.trim()) {
      setError('Isi halaman tidak boleh kosong.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSavePage({
        slug: selectedSlug,
        title: title.trim(),
        subtitle: subtitle.trim(),
        content: content.trim(),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan perubahan halaman.');
    } finally {
      setSaving(false);
    }
  };

  const handleResetToDefault = () => {
    const def = getDefaultSitePage(selectedSlug);
    setTitle(def.title);
    setSubtitle(def.subtitle);
    setContent(def.content);
    setError('');
  };

  return (
    <div className="space-y-5">
      {/* Page Selector & Action Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F0F3F0] rounded-lg w-fit">
          {PAGE_TABS.map((tab) => (
            <button
              key={tab.slug}
              type="button"
              onClick={() => setSelectedSlug(tab.slug)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                selectedSlug === tab.slug
                  ? 'bg-white text-[#0F172A] shadow-xs'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-[#64748B] mr-1">
            Diperbarui{' '}
            <span className="font-mono tabular-nums text-[#475569]">
              {formatUpdatedDate(activeSource.updatedAt)}
            </span>
          </span>
          <button
            type="button"
            onClick={handleResetToDefault}
            className="px-3 py-2 text-xs font-medium text-[#475569] bg-white border border-[#E2E6E1] hover:border-[#3D6B57] hover:text-[#0F172A] rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset ke Bawaan
          </button>
          <button
            type="button"
            disabled={saving || !isDirty}
            onClick={() => void handleSave()}
            className="px-4 py-2 text-xs font-medium text-white bg-[#3D6B57] hover:bg-[#2F5444] disabled:opacity-50 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Check className="w-3.5 h-3.5" />
            {saving ? 'Menyimpan...' : 'Simpan Perubahan'}
          </button>
        </div>
      </div>

      {error && (
        <div className="px-4 py-2.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
          {error}
        </div>
      )}

      {/* Title & Subtitle */}
      <div className="bg-white border border-[#E2E6E1] rounded-xl p-5 grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-[#475569]">Judul Halaman</label>
          <input
            type="text"
            value={title}
            maxLength={120}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Judul halaman"
            className="w-full px-3 py-2 text-sm border border-[#E2E6E1] rounded-lg focus:outline-none focus:border-[#3D6B57]"
          />
        </div>
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-[#475569]">Ringkasan Singkat</label>
          <input
            type="text"
            value={subtitle}
            maxLength={280}
            onChange={(e) => setSubtitle(e.target.value)}
            placeholder="Kalimat pengantar di bawah judul"
            className="w-full px-3 py-2 text-sm border border-[#E2E6E1] rounded-lg focus:outline-none focus:border-[#3D6B57]"
          />
        </div>
      </div>

      {/* Mobile Pane Toggle */}
      <div className="flex lg:hidden items-center gap-1 p-1 bg-[#F0F3F0] rounded-lg w-fit">
        <button
          type="button"
          onClick={() => setMobilePane('edit')}
          className={`px-3 py-1.5 text-xs font-medium rounded-md ${
            mobilePane === 'edit' ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#475569]'
          }`}
        >
          Editor Teks
        </button>
        <button
          type="button"
          onClick={() => setMobilePane('preview')}
          className={`px-3 py-1.5 text-xs font-medium rounded-md ${
            mobilePane === 'preview' ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#475569]'
          }`}
        >
          Pratinjau Langsung
        </button>
      </div>

      {/* Split-Pane Formatted Editor + Live Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
        <div
          className={`bg-white border border-[#E2E6E1] rounded-xl flex flex-col overflow-hidden ${
            mobilePane === 'preview' ? 'hidden lg:flex' : 'flex'
          }`}
        >
          <div className="px-3 py-2 border-b border-[#E2E6E1] bg-[#F7F8F6] flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => insertLinePrefix('## ', 'Judul Bagian')}
              title="Judul Bagian (##)"
              className="p-1.5 rounded-md text-[#475569] hover:bg-white hover:text-[#0F172A] transition-colors"
            >
              <Heading2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => insertLinePrefix('### ', 'Subjudul')}
              title="Subjudul (###)"
              className="p-1.5 rounded-md text-[#475569] hover:bg-white hover:text-[#0F172A] transition-colors"
            >
              <Heading3 className="w-4 h-4" />
            </button>
            <span className="w-px h-4 bg-[#E2E6E1] mx-1" aria-hidden="true" />
            <button
              type="button"
              onClick={() => insertFormatting('**', '**', 'teks tebal')}
              title="Tebal (**teks**)"
              className="p-1.5 rounded-md text-[#475569] hover:bg-white hover:text-[#0F172A] transition-colors"
            >
              <Bold className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => insertFormatting('*', '*', 'teks miring')}
              title="Miring (*teks*)"
              className="p-1.5 rounded-md text-[#475569] hover:bg-white hover:text-[#0F172A] transition-colors"
            >
              <Italic className="w-4 h-4" />
            </button>
            <span className="w-px h-4 bg-[#E2E6E1] mx-1" aria-hidden="true" />
            <button
              type="button"
              onClick={() => insertLinePrefix('- ', 'Poin daftar')}
              title="Daftar Poin (-)"
              className="p-1.5 rounded-md text-[#475569] hover:bg-white hover:text-[#0F172A] transition-colors"
            >
              <List className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => insertLinePrefix('1. ', 'Langkah pertama')}
              title="Daftar Bernomor (1.)"
              className="p-1.5 rounded-md text-[#475569] hover:bg-white hover:text-[#0F172A] transition-colors"
            >
              <ListOrdered className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => insertLinePrefix('> ', 'Kutipan penting')}
              title="Kutipan (>)"
              className="p-1.5 rounded-md text-[#475569] hover:bg-white hover:text-[#0F172A] transition-colors"
            >
              <Quote className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => insertLinePrefix('---\n', '')}
              title="Garis Pemisah (---)"
              className="p-1.5 rounded-md text-[#475569] hover:bg-white hover:text-[#0F172A] transition-colors"
            >
              <Minus className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => insertFormatting('[', '](https://contoh.id)', 'nama tautan')}
              title="Sisipkan Tautan"
              className="p-1.5 rounded-md text-[#475569] hover:bg-white hover:text-[#0F172A] transition-colors"
            >
              <Link2 className="w-4 h-4" />
            </button>
            <span className="ml-auto text-[11px] font-mono tabular-nums text-[#64748B] px-1">
              {content.length.toLocaleString('id-ID')} karakter
            </span>
          </div>

          <textarea
            ref={textareaRef}
            value={content}
            maxLength={25000}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Tulis isi halaman dengan format judul (##), poin (-), tebal (**teks**), miring (*teks*), atau tautan..."
            className="w-full min-h-[460px] flex-1 p-4 text-sm font-mono leading-relaxed text-[#0F172A] bg-white focus:outline-none resize-y"
          />
        </div>

        <div
          className={`bg-white border border-[#E2E6E1] rounded-xl flex flex-col overflow-hidden ${
            mobilePane === 'edit' ? 'hidden lg:flex' : 'flex'
          }`}
        >
          <div className="px-4 py-2.5 border-b border-[#E2E6E1] bg-[#F7F8F6] flex items-center justify-between">
            <span className="text-xs font-medium text-[#475569]">Pratinjau Langsung</span>
            <span className="text-[11px] text-[#64748B]">Tampilan publik</span>
          </div>
          <div className="p-6 overflow-y-auto min-h-[460px] max-h-[640px] flex-1 space-y-5">
            <div className="border-b border-[#E2E6E1] pb-4 space-y-1.5">
              <h2
                className="text-2xl font-bold tracking-tight text-[#0F172A]"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                {title || 'Judul Halaman'}
              </h2>
              {subtitle && <p className="text-sm text-[#475569] leading-relaxed">{subtitle}</p>}
            </div>
            <SafeFormattedText content={content || '*Isi halaman belum diisi.*'} />
          </div>
        </div>
      </div>
    </div>
  );
}
