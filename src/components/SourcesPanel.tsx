import { ExternalLink, Globe, MapPin } from 'lucide-react';
import type { GroundingSource } from '../types';

interface SourcesPanelProps {
  sources: GroundingSource[];
}

export function SourcesPanel({ sources }: SourcesPanelProps) {
  const mapsSources = sources.filter((s) => s.kind === 'maps');
  const searchSources = sources.filter((s) => s.kind === 'search');

  if (sources.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-10 text-center text-sm text-slate-500">
        No grounded citations yet. Sweep a Lusaka zone or verify contacts to view live Google Maps and Google Search source links.
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      {/* Google Maps Grounding Citations */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <MapPin className="w-4 h-4 text-emerald-800" />
            <span>Google Maps Places</span>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-500">{mapsSources.length}</span>
        </div>

        {mapsSources.length === 0 ? (
          <div className="p-6 text-xs text-slate-500">No Google Maps place links recorded yet.</div>
        ) : (
          <ul className="divide-y divide-slate-100 max-h-[520px] overflow-y-auto thin-scroll">
            {mapsSources.map((src) => (
              <li key={src.url} className="px-4 py-3 hover:bg-slate-50 transition-colors">
                <a
                  href={src.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sm font-medium text-emerald-900 hover:underline inline-flex items-center gap-1.5"
                >
                  <span>{src.title}</span>
                  <ExternalLink className="w-3 h-3 shrink-0 opacity-60" />
                </a>
                {src.zone && (
                  <p className="text-[11px] text-slate-400 mt-0.5">{src.zone}</p>
                )}
                {src.reviewSnippet && (
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed italic">
                    &ldquo;{src.reviewSnippet}&rdquo;
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Google Search Grounding Citations */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Globe className="w-4 h-4 text-slate-600" />
            <span>Google Search Verification Links</span>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-500">{searchSources.length}</span>
        </div>

        {searchSources.length === 0 ? (
          <div className="p-6 text-xs text-slate-500">
            Click &ldquo;Verify Contacts&rdquo; to run live Google Search checks for official emails, WhatsApp numbers, and websites.
          </div>
        ) : (
          <ul className="divide-y divide-slate-100 max-h-[520px] overflow-y-auto thin-scroll">
            {searchSources.map((src) => (
              <li key={src.url} className="px-4 py-3 hover:bg-slate-50 transition-colors">
                <a
                  href={src.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sm font-medium text-emerald-900 hover:underline inline-flex items-center gap-1.5 break-all"
                >
                  <span>{src.title}</span>
                  <ExternalLink className="w-3 h-3 shrink-0 opacity-60" />
                </a>
                <p className="text-[11px] text-slate-400 mt-0.5 truncate">{src.url}</p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
