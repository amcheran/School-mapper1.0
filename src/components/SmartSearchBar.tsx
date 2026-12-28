import { useRef, useState } from 'react';
import { Image as ImageIcon, Mic, Search, X, Sparkles, Loader2 } from 'lucide-react';

export interface MediaAttachment {
  name: string;
  mimeType: string;
  data: string; // base64 string without data URL prefix
  kind: 'image' | 'audio';
}

interface SmartSearchBarProps {
  queryText: string;
  onQueryTextChange: (val: string) => void;
  levelFilter: string;
  onLevelFilterChange: (val: string) => void;
  tierFilter: string;
  onTierFilterChange: (val: string) => void;
  contactFilter: string;
  onContactFilterChange: (val: string) => void;
  attachment: MediaAttachment | null;
  onAttachmentChange: (att: MediaAttachment | null) => void;
  onRunSemanticMatch: () => void;
  onClearSemanticMatch: () => void;
  semanticActive: boolean;
  semanticLoading: boolean;
  disabled: boolean;
  resultCount: number;
  totalCount: number;
}

export function SmartSearchBar({
  queryText,
  onQueryTextChange,
  levelFilter,
  onLevelFilterChange,
  tierFilter,
  onTierFilterChange,
  contactFilter,
  onContactFilterChange,
  attachment,
  onAttachmentChange,
  onRunSemanticMatch,
  onClearSemanticMatch,
  semanticActive,
  semanticLoading,
  disabled,
  resultCount,
  totalCount,
}: SmartSearchBarProps) {
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const handleFileSelected = (file: File | undefined, kind: 'image' | 'audio') => {
    setUploadError(null);
    if (!file) return;
    const maxBytes = 8 * 1024 * 1024; // 8MB cap
    if (file.size > maxBytes) {
      setUploadError('Please choose a file smaller than 8 MB.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      onAttachmentChange({
        name: file.name,
        mimeType: file.type || (kind === 'image' ? 'image/jpeg' : 'audio/mpeg'),
        data: base64,
        kind,
      });
    };
    reader.onerror = () => {
      setUploadError('Could not read the selected file.');
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-col lg:flex-row gap-2.5 items-stretch lg:items-center">
        {/* Main search / semantic query input */}
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={queryText}
            onChange={(e) => onQueryTextChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (queryText.trim() || attachment) && !disabled && !semanticLoading) {
                onRunSemanticMatch();
              }
            }}
            placeholder="Filter or describe ideal school (e.g., British curriculum near Ibex Hill with WhatsApp)..."
            className="w-full h-10 pl-9 pr-9 text-sm bg-white border border-slate-200 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-900/15 focus:border-emerald-800 transition-colors"
          />
          {queryText && (
            <button
              type="button"
              onClick={() => {
                onQueryTextChange('');
                if (semanticActive && !attachment) onClearSemanticMatch();
              }}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-0.5"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Multimodal attachment buttons */}
        <div className="flex items-center gap-2 shrink-0">
          <input
            ref={imageInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => {
              handleFileSelected(e.target.files?.[0], 'image');
              e.target.value = '';
            }}
          />
          <input
            ref={audioInputRef}
            type="file"
            accept="audio/mpeg,audio/wav,audio/ogg,audio/mp4,audio/webm"
            className="hidden"
            onChange={(e) => {
              handleFileSelected(e.target.files?.[0], 'audio');
              e.target.value = '';
            }}
          />

          <button
            type="button"
            disabled={disabled || semanticLoading}
            onClick={() => imageInputRef.current?.click()}
            title="Match schools using an uploaded image (flyer, brochure, signboard)"
            className="h-10 px-3 inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ImageIcon className="w-3.5 h-3.5 text-slate-500" />
            <span>Image</span>
          </button>

          <button
            type="button"
            disabled={disabled || semanticLoading}
            onClick={() => audioInputRef.current?.click()}
            title="Match schools using an uploaded voice note or audio clip"
            className="h-10 px-3 inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Mic className="w-3.5 h-3.5 text-slate-500" />
            <span>Audio</span>
          </button>

          <button
            type="button"
            disabled={disabled || semanticLoading || (!queryText.trim() && !attachment)}
            onClick={onRunSemanticMatch}
            className="h-10 px-4 inline-flex items-center gap-1.5 text-xs font-semibold text-white bg-emerald-900 rounded-md hover:bg-emerald-950 disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {semanticLoading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            <span>Smart Match</span>
          </button>
        </div>
      </div>

      {/* Attachment indicator & error message */}
      {(attachment || uploadError) && (
        <div className="flex flex-wrap items-center gap-3 text-xs">
          {attachment && (
            <div className="inline-flex items-center gap-2 text-slate-700 bg-slate-100 border border-slate-200 rounded px-2.5 py-1">
              {attachment.kind === 'image' ? (
                <ImageIcon className="w-3.5 h-3.5 text-emerald-800" />
              ) : (
                <Mic className="w-3.5 h-3.5 text-emerald-800" />
              )}
              <span className="truncate max-w-[240px]">{attachment.name}</span>
              <button
                type="button"
                onClick={() => onAttachmentChange(null)}
                className="text-slate-400 hover:text-slate-800"
                aria-label="Remove attachment"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          {uploadError && <span className="text-red-700 font-medium">{uploadError}</span>}
        </div>
      )}

      {/* Structured filters + active match state */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={levelFilter}
            onChange={(e) => onLevelFilterChange(e.target.value)}
            aria-label="Filter by school level"
            className="h-8 px-2.5 text-xs bg-white border border-slate-200 rounded-md text-slate-700 focus:outline-none focus:border-emerald-800 cursor-pointer"
          >
            <option value="all">All Levels</option>
            <option value="pre">Pre-School</option>
            <option value="primary">Primary</option>
            <option value="secondary">Secondary</option>
            <option value="combined">Combined</option>
          </select>

          <select
            value={tierFilter}
            onChange={(e) => onTierFilterChange(e.target.value)}
            aria-label="Filter by size tier"
            className="h-8 px-2.5 text-xs bg-white border border-slate-200 rounded-md text-slate-700 focus:outline-none focus:border-emerald-800 cursor-pointer"
          >
            <option value="all">All Size Tiers</option>
            <option value="large">Large International</option>
            <option value="mid">Mid-Sized</option>
            <option value="small">Small Independent</option>
          </select>

          <select
            value={contactFilter}
            onChange={(e) => onContactFilterChange(e.target.value)}
            aria-label="Filter by contact completeness"
            className="h-8 px-2.5 text-xs bg-white border border-slate-200 rounded-md text-slate-700 focus:outline-none focus:border-emerald-800 cursor-pointer"
          >
            <option value="all">All Contacts</option>
            <option value="mobile">Mobile / WhatsApp (+260 9/7)</option>
            <option value="email">Verified Email Only</option>
            <option value="missing-email">Missing Email (needs verify)</option>
            <option value="website">Has Website / Facebook</option>
          </select>

          {semanticActive && (
            <button
              type="button"
              onClick={onClearSemanticMatch}
              className="h-8 px-2.5 text-xs font-medium text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-md hover:bg-emerald-100 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Sorted by semantic similarity</span>
              <X className="w-3 h-3" />
            </button>
          )}
        </div>

        <p className="text-xs text-slate-500 tabular-nums whitespace-nowrap">
          Showing <span className="font-semibold text-slate-800">{resultCount}</span> of{' '}
          <span className="font-semibold text-slate-800">{totalCount}</span> schools
        </p>
      </div>
    </div>
  );
}
