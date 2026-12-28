import { useMemo, useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import type { SchoolRecord } from '../types';
import {
  buildCombinedOutput,
  buildCsvContent,
  buildMarkdownTable,
  downloadTextFile,
} from '../utils/formatters';

interface OutputExportPanelProps {
  schools: SchoolRecord[];
  filteredSchools: SchoolRecord[];
}

type ExportTab = 'combined' | 'markdown' | 'csv';

export function OutputExportPanel({ schools, filteredSchools }: OutputExportPanelProps) {
  const [activeTab, setActiveTab] = useState<ExportTab>('combined');
  const [scope, setScope] = useState<'all' | 'filtered'>('all');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const activeSchools = scope === 'filtered' ? filteredSchools : schools;

  const markdownText = useMemo(() => buildMarkdownTable(activeSchools), [activeSchools]);
  const csvText = useMemo(() => buildCsvContent(activeSchools), [activeSchools]);
  const combinedText = useMemo(() => buildCombinedOutput(activeSchools), [activeSchools]);

  const displayedContent =
    activeTab === 'combined'
      ? combinedText
      : activeTab === 'markdown'
        ? markdownText
        : `\`\`\`csv\n${csvText}\n\`\`\``;

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      // Clipboard fallback omitted if blocked in iframe
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-md border border-slate-200/60">
            <button
              type="button"
              onClick={() => setActiveTab('combined')}
              className={`px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'combined'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Table + CSV Block
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('markdown')}
              className={`px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'markdown'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Markdown Table
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('csv')}
              className={`px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'csv'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              CSV Code Block
            </button>
          </div>

          {filteredSchools.length !== schools.length && (
            <div className="inline-flex items-center gap-2 text-xs text-slate-600">
              <button
                type="button"
                onClick={() => setScope('all')}
                className={`underline-offset-2 cursor-pointer ${
                  scope === 'all' ? 'font-semibold text-slate-900 underline' : 'hover:text-slate-900'
                }`}
              >
                All ({schools.length})
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => setScope('filtered')}
                className={`underline-offset-2 cursor-pointer ${
                  scope === 'filtered' ? 'font-semibold text-slate-900 underline' : 'hover:text-slate-900'
                }`}
              >
                Filtered ({filteredSchools.length})
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={activeSchools.length === 0}
            onClick={() =>
              handleCopy(
                'active',
                activeTab === 'csv' ? csvText : activeTab === 'markdown' ? markdownText : combinedText
              )
            }
            className="h-8 px-3 inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copiedKey === 'active' ? (
              <Check className="w-3.5 h-3.5 text-emerald-700" />
            ) : (
              <Copy className="w-3.5 h-3.5 text-slate-500" />
            )}
            <span>{copiedKey === 'active' ? 'Copied' : 'Copy View'}</span>
          </button>

          <button
            type="button"
            disabled={activeSchools.length === 0}
            onClick={() =>
              downloadTextFile('lusaka-private-schools.md', combinedText, 'text/markdown;charset=utf-8')
            }
            className="h-8 px-3 inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-slate-500" />
            <span>Download .md</span>
          </button>

          <button
            type="button"
            disabled={activeSchools.length === 0}
            onClick={() =>
              downloadTextFile('lusaka-private-schools.csv', csvText, 'text/csv;charset=utf-8')
            }
            className="h-8 px-3 inline-flex items-center gap-1.5 text-xs font-semibold text-white bg-emerald-900 rounded-md hover:bg-emerald-950 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download .csv</span>
          </button>
        </div>
      </div>

      {activeSchools.length === 0 ? (
        <div className="p-10 text-center text-sm text-slate-500">
          Extract a Lusaka District zone to generate the Markdown table and matching CSV code block.
        </div>
      ) : (
        <pre className="p-4 text-[12px] leading-relaxed font-mono text-slate-800 bg-slate-50/70 overflow-x-auto max-h-[540px] thin-scroll whitespace-pre">
          {displayedContent}
        </pre>
      )}
    </div>
  );
}
