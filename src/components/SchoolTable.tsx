import { Check, ExternalLink, Loader2, Trash2, SearchCheck } from 'lucide-react';
import type { SchoolRecord } from '../types';
import {
  ensureExternalHref,
  formatPhoneForTel,
  formatWhatsAppLink,
  hasMobileOrWhatsApp,
} from '../utils/formatters';

interface SchoolTableProps {
  schools: SchoolRecord[];
  selectedSchoolId: string | null;
  onSelectSchool: (id: string) => void;
  onRemoveSchool: (id: string) => void;
  onVerifySingle: (school: SchoolRecord) => void;
  verifyingIds: Set<string>;
  scoresById: Record<string, number> | null;
}

export function SchoolTable({
  schools,
  selectedSchoolId,
  onSelectSchool,
  onRemoveSchool,
  onVerifySingle,
  verifyingIds,
  scoresById,
}: SchoolTableProps) {
  const showSimilarity = scoresById !== null;

  return (
    <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
      <div className="overflow-x-auto thin-scroll">
        <table className="w-full text-left border-collapse min-w-[1040px]">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
              {showSimilarity && (
                <th className="py-2.5 px-3 w-[74px] text-right whitespace-nowrap">Match</th>
              )}
              <th className="py-2.5 px-3.5 min-w-[210px] whitespace-nowrap">School Name</th>
              <th className="py-2.5 px-3 whitespace-nowrap">Level</th>
              <th className="py-2.5 px-3 whitespace-nowrap">Size Tier</th>
              <th className="py-2.5 px-3 whitespace-nowrap">Suburb / Area</th>
              <th className="py-2.5 px-3 min-w-[180px] whitespace-nowrap">Street / Directions</th>
              <th className="py-2.5 px-3 min-w-[155px] whitespace-nowrap">Phone / WhatsApp</th>
              <th className="py-2.5 px-3 min-w-[175px] whitespace-nowrap">Email Address</th>
              <th className="py-2.5 px-3 min-w-[155px] whitespace-nowrap">Website / Facebook</th>
              <th className="py-2.5 px-3 w-[90px] text-right whitespace-nowrap">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-[13px]">
            {schools.map((school) => {
              const isSelected = school.id === selectedSchoolId;
              const isVerifying = verifyingIds.has(school.id);
              const telHref = formatPhoneForTel(school.phone);
              const waHref = formatWhatsAppLink(school.phone);
              const isMobile = hasMobileOrWhatsApp(school.phone);
              const webHref = ensureExternalHref(school.website);
              const score = scoresById?.[school.id];

              return (
                <tr
                  key={school.id}
                  onClick={() => onSelectSchool(school.id)}
                  className={`transition-colors cursor-pointer align-top ${
                    isSelected ? 'bg-emerald-50/60' : 'hover:bg-slate-50/80'
                  }`}
                >
                  {showSimilarity && (
                    <td className="py-2.5 px-3 text-right font-mono text-xs tabular-nums text-emerald-900 font-medium whitespace-nowrap">
                      {typeof score === 'number' ? `${(score * 100).toFixed(1)}%` : '—'}
                    </td>
                  )}

                  <td className="py-2.5 px-3.5">
                    <div className="font-medium text-slate-900 leading-snug">{school.name}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5 flex items-center gap-1.5">
                      <span>{school.zone}</span>
                      {school.verifiedSearch && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-emerald-800 inline-flex items-center gap-0.5">
                            <Check className="w-3 h-3" />
                            Search checked
                          </span>
                        </>
                      )}
                    </div>
                  </td>

                  <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">{school.level}</td>

                  <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">{school.sizeTier}</td>

                  <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">{school.suburb}</td>

                  <td className="py-2.5 px-3 text-slate-600 leading-snug max-w-[230px]">
                    {school.streetDirections}
                  </td>

                  <td className="py-2.5 px-3 font-mono text-xs tabular-nums whitespace-nowrap">
                    {school.phone === '—' ? (
                      <span className="text-slate-300 font-sans">—</span>
                    ) : (
                      <div className="space-y-0.5">
                        {telHref ? (
                          <a
                            href={`tel:${telHref}`}
                            onClick={(e) => e.stopPropagation()}
                            className={`hover:underline block ${
                              isMobile ? 'text-slate-900 font-medium' : 'text-slate-600'
                            }`}
                          >
                            {school.phone}
                          </a>
                        ) : (
                          <span className="text-slate-700 block">{school.phone}</span>
                        )}
                        {waHref && (
                          <a
                            href={waHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="font-sans text-[11px] text-emerald-800 hover:underline inline-block"
                          >
                            WhatsApp
                          </a>
                        )}
                      </div>
                    )}
                  </td>

                  <td className="py-2.5 px-3 text-xs max-w-[220px] truncate">
                    {school.email === '—' ? (
                      <span className="text-slate-300">—</span>
                    ) : (
                      <a
                        href={`mailto:${school.email}`}
                        onClick={(e) => e.stopPropagation()}
                        title={school.email}
                        className="text-emerald-900 hover:underline font-mono text-[11px]"
                      >
                        {school.email}
                      </a>
                    )}
                  </td>

                  <td className="py-2.5 px-3 text-xs max-w-[190px] truncate">
                    {school.website === '—' ? (
                      <span className="text-slate-300">—</span>
                    ) : webHref ? (
                      <a
                        href={webHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        title={school.website}
                        className="text-emerald-900 hover:underline inline-flex items-center gap-1 max-w-full"
                      >
                        <span className="truncate">{school.website.replace(/^https?:\/\/(www\.)?/i, '')}</span>
                        <ExternalLink className="w-3 h-3 shrink-0 opacity-60" />
                      </a>
                    ) : (
                      <span className="text-slate-600">{school.website}</span>
                    )}
                  </td>

                  <td
                    className="py-2.5 px-3 text-right whitespace-nowrap"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        disabled={isVerifying}
                        onClick={() => onVerifySingle(school)}
                        title="Verify phone, email, and website via Google Search"
                        className="p-1.5 text-slate-500 hover:text-emerald-900 hover:bg-emerald-50 rounded transition-colors disabled:opacity-50 cursor-pointer"
                      >
                        {isVerifying ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <SearchCheck className="w-3.5 h-3.5" />
                        )}
                      </button>

                      {school.mapsUrl && (
                        <a
                          href={school.mapsUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="Open in Google Maps"
                          className="p-1.5 text-slate-500 hover:text-emerald-900 hover:bg-emerald-50 rounded transition-colors"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}

                      <button
                        type="button"
                        onClick={() => onRemoveSchool(school.id)}
                        title="Remove row from directory"
                        className="p-1.5 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
