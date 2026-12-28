import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import {
  AlertCircle,
  Check,
  Download,
  Loader2,
  MapPin,
  Plus,
  RotateCcw,
  SearchCheck,
  X,
} from 'lucide-react';
import type {
  GroundingSource,
  LusakaZone,
  SchoolRecord,
  SemanticMatchResult,
  SweepLogEntry,
} from './types';
import { LUSAKA_CENTER, LUSAKA_ZONES } from './zones';
import {
  buildCsvContent,
  downloadTextFile,
  hasMobileOrWhatsApp,
  isSameSchool,
  makeSchoolId,
  normalizeCell,
} from './utils/formatters';
import { LusakaMap, type PlacesLookupResult } from './components/LusakaMap';
import { SmartSearchBar, type MediaAttachment } from './components/SmartSearchBar';
import { SchoolTable } from './components/SchoolTable';
import { OutputExportPanel } from './components/OutputExportPanel';
import { SourcesPanel } from './components/SourcesPanel';

const STORAGE_KEY = 'lusaka_private_schools_v1';
const MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;

type ViewSection = 'directory' | 'map' | 'export' | 'sources';

interface PersistedState {
  schools: SchoolRecord[];
  sources: GroundingSource[];
  sweptZoneIds: string[];
  sweepLog: SweepLogEntry[];
}

function loadPersisted(): PersistedState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { schools: [], sources: [], sweptZoneIds: [], sweepLog: [] };
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    return {
      schools: Array.isArray(parsed.schools) ? parsed.schools : [],
      sources: Array.isArray(parsed.sources) ? parsed.sources : [],
      sweptZoneIds: Array.isArray(parsed.sweptZoneIds) ? parsed.sweptZoneIds : [],
      sweepLog: Array.isArray(parsed.sweepLog) ? parsed.sweepLog : [],
    };
  } catch {
    return { schools: [], sources: [], sweptZoneIds: [], sweepLog: [] };
  }
}

function isExcludedName(name: string): boolean {
  return /\b(grz|government|public school|basic school|community school|university|polytechnic|teachers?\s+college|nursing\s+college|technical\s+college|business\s+college|computer\s+institute|vocational|trades\s+training|skills\s+centre|skills\s+center)\b/i.test(
    name
  );
}

export default function App() {
  const initial = useMemo(() => loadPersisted(), []);

  const [schools, setSchools] = useState<SchoolRecord[]>(initial.schools);
  const [sources, setSources] = useState<GroundingSource[]>(initial.sources);
  const [sweptZoneIds, setSweptZoneIds] = useState<string[]>(initial.sweptZoneIds);
  const [sweepLog, setSweepLog] = useState<SweepLogEntry[]>(initial.sweepLog);

  const [activeView, setActiveView] = useState<ViewSection>('directory');
  const [selectedSchoolId, setSelectedSchoolId] = useState<string | null>(null);
  const [focusZone, setFocusZone] = useState<LusakaZone | null>(LUSAKA_ZONES[0]);

  const [extractingZoneId, setExtractingZoneId] = useState<string | null>(null);
  const [verifyingBatch, setVerifyingBatch] = useState(false);
  const [verifyProgress, setVerifyProgress] = useState<{ done: number; total: number } | null>(null);
  const [verifyingIds, setVerifyingIds] = useState<Set<string>>(new Set());

  const [customZoneOpen, setCustomZoneOpen] = useState(false);
  const [customZoneInput, setCustomZoneInput] = useState('');

  const [queryText, setQueryText] = useState('');
  const [levelFilter, setLevelFilter] = useState('all');
  const [tierFilter, setTierFilter] = useState('all');
  const [contactFilter, setContactFilter] = useState('all');
  const [attachment, setAttachment] = useState<MediaAttachment | null>(null);
  const [semanticLoading, setSemanticLoading] = useState(false);
  const [semanticMatches, setSemanticMatches] = useState<SemanticMatchResult[] | null>(null);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [quotaExceeded, setQuotaExceeded] = useState(false);

  // Ref for Places API (New) Text Search helper registered by LusakaMap
  const placesLookupRef = useRef<
    | ((
        query: string,
        center: { lat: number; lng: number },
        radiusMeters: number
      ) => Promise<PlacesLookupResult[]>)
    | null
  >(null);

  const handlePlacesReady = useCallback(
    (
      lookupFn: (
        query: string,
        center: { lat: number; lng: number },
        radiusMeters: number
      ) => Promise<PlacesLookupResult[]>
    ) => {
      placesLookupRef.current = lookupFn;
    },
    []
  );

  // Top-level listener for Google Maps demo quota exhaustion
  useEffect(() => {
    const onQuotaExceeded = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  // Persist session to localStorage
  useEffect(() => {
    try {
      const payload: PersistedState = { schools, sources, sweptZoneIds, sweepLog };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors
    }
  }, [schools, sources, sweptZoneIds, sweepLog]);

  const mergeSources = useCallback((incoming: GroundingSource[]) => {
    if (incoming.length === 0) return;
    setSources((prev) => {
      const seen = new Set(prev.map((s) => s.url));
      const added = incoming.filter((s) => s.url && !seen.has(s.url));
      return added.length > 0 ? [...added, ...prev] : prev;
    });
  }, []);

  const handleExtractZone = useCallback(
    async (zone: LusakaZone) => {
      setErrorMsg(null);
      setNoticeMsg(null);
      setExtractingZoneId(zone.id);
      setFocusZone(zone);

      try {
        const excludeNames = schools.map((s) => s.name);

        // Run Google Places API (New) Text Search (1 call) + Server Gemini Google Maps Grounding in parallel
        const placesPromise = placesLookupRef.current
          ? placesLookupRef.current(
              `private primary secondary school in ${zone.suburbs} Lusaka Zambia`,
              { lat: zone.lat, lng: zone.lng },
              zone.radiusMeters
            )
          : Promise.resolve<PlacesLookupResult[]>([]);

        const apiPromise = fetch('/api/extract-zone', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            zoneName: zone.name,
            zoneFocus: `${zone.name} (${zone.suburbs})`,
            lat: zone.lat,
            lng: zone.lng,
            excludeNames,
            maxResults: 20,
          }),
        }).then(async (res) => {
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || `Extraction failed (${res.status}).`);
          return data as {
            schools: SchoolRecord[];
            skippedDuplicates: number;
            sources: GroundingSource[];
          };
        });

        const [placesResults, apiResult] = await Promise.all([placesPromise, apiPromise]);

        // Enrich grounded school records with exact Places lat/lng, placeId, mapsUrl, phone, and website
        const usedPlaceIndices = new Set<number>();
        const enrichedSchools: SchoolRecord[] = apiResult.schools.map((school) => {
          const matchIdx = placesResults.findIndex((p) => isSameSchool(p.name, school.name));
          if (matchIdx === -1) return school;
          usedPlaceIndices.add(matchIdx);
          const p = placesResults[matchIdx];

          // Prefer mobile/WhatsApp if already found, else take Places phone if present
          const mergedPhone =
            hasMobileOrWhatsApp(school.phone)
              ? school.phone
              : school.phone !== '—'
                ? school.phone
                : normalizeCell(p.phone);

          return {
            ...school,
            lat: p.lat,
            lng: p.lng,
            placeId: p.placeId,
            mapsUrl: school.mapsUrl || p.mapsUrl,
            phone: mergedPhone,
            website: school.website !== '—' ? school.website : normalizeCell(p.website),
            streetDirections:
              school.streetDirections !== '—'
                ? school.streetDirections
                : normalizeCell(p.formattedAddress),
            verifiedPlaces: true,
            sourceKind: 'hybrid',
          };
        });

        // Also register clickable Places URLs in grounding sources
        const placesSources: GroundingSource[] = placesResults
          .filter((p) => p.mapsUrl)
          .map((p) => ({
            title: p.name,
            url: p.mapsUrl!,
            kind: 'maps' as const,
            zone: zone.name,
          }));

        // Avoid adding duplicates that match existing schools
        const newUnique = enrichedSchools.filter(
          (s) => !isExcludedName(s.name) && !schools.some((existing) => isSameSchool(existing.name, s.name))
        );

        setSchools((prev) => [...prev, ...newUnique]);
        mergeSources([...apiResult.sources, ...placesSources]);
        setSweptZoneIds((prev) => (prev.includes(zone.id) ? prev : [...prev, zone.id]));
        setSweepLog((prev) => [
          {
            id: `${zone.id}-${Date.now()}`,
            zoneName: zone.name,
            timestamp: new Date().toISOString(),
            addedCount: newUnique.length,
            skippedDuplicates: apiResult.skippedDuplicates,
            sourcesCount: apiResult.sources.length + placesSources.length,
            method: placesResults.length > 0 ? 'hybrid' : 'maps-grounding',
          },
          ...prev,
        ]);

        // Clear stale semantic sort after adding new records
        setSemanticMatches(null);

        const mappedCount = newUnique.filter((s) => typeof s.lat === 'number').length;
        setNoticeMsg(
          `Added ${newUnique.length} private schools from ${zone.name} (${mappedCount} pinned on map${
            apiResult.skippedDuplicates > 0 ? `, ${apiResult.skippedDuplicates} duplicates skipped` : ''
          }).`
        );

        if (newUnique[0] && typeof newUnique[0].lat === 'number') {
          setSelectedSchoolId(newUnique[0].id);
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to extract schools for this zone.');
      } finally {
        setExtractingZoneId(null);
      }
    },
    [schools, mergeSources]
  );

  const handleCustomZoneSubmit = () => {
    const trimmed = customZoneInput.trim();
    if (!trimmed) return;
    const customZone: LusakaZone = {
      id: `custom-${makeSchoolId(trimmed)}`,
      name: trimmed,
      shortLabel: trimmed,
      suburbs: trimmed,
      lat: LUSAKA_CENTER.lat,
      lng: LUSAKA_CENTER.lng,
      radiusMeters: 6500,
    };
    setCustomZoneOpen(false);
    setCustomZoneInput('');
    void handleExtractZone(customZone);
  };

  const nextUnsweptZone = useMemo(
    () => LUSAKA_ZONES.find((z) => !sweptZoneIds.includes(z.id)) ?? null,
    [sweptZoneIds]
  );

  const verifySchoolBatch = useCallback(
    async (targets: SchoolRecord[]) => {
      if (targets.length === 0) return;
      setErrorMsg(null);
      setNoticeMsg(null);
      setVerifyingBatch(true);
      setVerifyProgress({ done: 0, total: targets.length });

      let updatedCount = 0;
      let removedExcluded = 0;
      let processed = 0;

      try {
        for (let i = 0; i < targets.length; i += 8) {
          const chunk = targets.slice(i, i + 8);
          setVerifyingIds((prev) => {
            const next = new Set(prev);
            chunk.forEach((s) => next.add(s.id));
            return next;
          });

          const res = await fetch('/api/verify-contacts', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              schools: chunk.map((s) => ({
                id: s.id,
                name: s.name,
                suburb: s.suburb,
                phone: s.phone,
                email: s.email,
                website: s.website,
              })),
            }),
          });

          const data = await res.json();
          if (!res.ok) {
            throw new Error(data.error || `Contact verification failed (${res.status}).`);
          }

          const updates = (data.updates ?? []) as Array<{
            id: string;
            phone: string;
            email: string;
            website: string;
            level: string;
            sizeTier: string;
            isExcluded: boolean;
          }>;

          const updateById = new Map(updates.map((u) => [u.id, u]));

          setSchools((prev) =>
            prev
              .filter((s) => {
                const u = updateById.get(s.id);
                if (u?.isExcluded) {
                  removedExcluded++;
                  return false;
                }
                return true;
              })
              .map((s) => {
                const u = updateById.get(s.id);
                if (!u) return s;

                const newPhone =
                  hasMobileOrWhatsApp(u.phone)
                    ? u.phone
                    : s.phone !== '—'
                      ? s.phone
                      : u.phone;
                const newEmail = u.email !== '—' ? u.email : s.email;
                const newWeb = u.website !== '—' ? u.website : s.website;
                const newLevel = u.level !== '—' ? u.level : s.level;
                const newTier = u.sizeTier !== '—' ? u.sizeTier : s.sizeTier;

                if (
                  newPhone !== s.phone ||
                  newEmail !== s.email ||
                  newWeb !== s.website
                ) {
                  updatedCount++;
                }

                return {
                  ...s,
                  phone: newPhone,
                  email: newEmail,
                  website: newWeb,
                  level: newLevel,
                  sizeTier: newTier,
                  verifiedSearch: true,
                };
              })
          );

          mergeSources((data.sources ?? []) as GroundingSource[]);

          processed += chunk.length;
          setVerifyProgress({ done: processed, total: targets.length });

          setVerifyingIds((prev) => {
            const next = new Set(prev);
            chunk.forEach((s) => next.delete(s.id));
            return next;
          });
        }

        setNoticeMsg(
          `Verified ${processed} schools via Google Search: ${updatedCount} contact records updated${
            removedExcluded > 0 ? `, ${removedExcluded} non-private institutions excluded` : ''
          }.`
        );
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to verify contacts right now.');
      } finally {
        setVerifyingBatch(false);
        setVerifyProgress(null);
        setVerifyingIds(new Set());
      }
    },
    [mergeSources]
  );

  const handleRunSemanticMatch = useCallback(async () => {
    if (schools.length === 0 || (!queryText.trim() && !attachment)) return;
    setErrorMsg(null);
    setSemanticLoading(true);
    try {
      const res = await fetch('/api/embed/rank', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          schools,
          queryText: queryText.trim(),
          media: attachment
            ? { data: attachment.data, mimeType: attachment.mimeType }
            : undefined,
          topK: schools.length,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Semantic search failed (${res.status}).`);
      setSemanticMatches((data.matches ?? []) as SemanticMatchResult[]);
      setNoticeMsg('Ranked schools by multimodal semantic similarity.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Semantic match request failed.');
    } finally {
      setSemanticLoading(false);
    }
  }, [schools, queryText, attachment]);

  const scoresById = useMemo(() => {
    if (!semanticMatches) return null;
    const rec: Record<string, number> = {};
    for (const m of semanticMatches) {
      rec[m.id] = m.score;
    }
    return rec;
  }, [semanticMatches]);

  const filteredSchools = useMemo(() => {
    const q = queryText.trim().toLowerCase();

    const filtered = schools.filter((s) => {
      if (levelFilter !== 'all' && !s.level.toLowerCase().includes(levelFilter)) {
        return false;
      }
      if (tierFilter !== 'all' && !s.sizeTier.toLowerCase().includes(tierFilter)) {
        return false;
      }
      if (contactFilter === 'mobile' && !hasMobileOrWhatsApp(s.phone)) return false;
      if (contactFilter === 'email' && s.email === '—') return false;
      if (contactFilter === 'missing-email' && s.email !== '—') return false;
      if (contactFilter === 'website' && s.website === '—') return false;

      // Apply keyword filter only when semantic ranking is not active
      if (!semanticMatches && q) {
        const hay = `${s.name} ${s.level} ${s.sizeTier} ${s.suburb} ${s.streetDirections} ${s.phone} ${s.email} ${s.website} ${s.zone}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (scoresById) {
      return [...filtered].sort((a, b) => (scoresById[b.id] ?? 0) - (scoresById[a.id] ?? 0));
    }
    return filtered;
  }, [schools, queryText, levelFilter, tierFilter, contactFilter, semanticMatches, scoresById]);

  const handleRemoveSchool = (id: string) => {
    setSchools((prev) => prev.filter((s) => s.id !== id));
    if (selectedSchoolId === id) setSelectedSchoolId(null);
  };

  const handleResetAll = () => {
    setSchools([]);
    setSources([]);
    setSweptZoneIds([]);
    setSweepLog([]);
    setSelectedSchoolId(null);
    setSemanticMatches(null);
    setQueryText('');
    setAttachment(null);
    setConfirmReset(false);
    setNoticeMsg(null);
    setErrorMsg(null);
    localStorage.removeItem(STORAGE_KEY);
  };

  const stats = useMemo(() => {
    const mobileCount = schools.filter((s) => hasMobileOrWhatsApp(s.phone)).length;
    const emailCount = schools.filter((s) => s.email !== '—').length;
    const pinnedCount = schools.filter((s) => typeof s.lat === 'number' && typeof s.lng === 'number').length;
    return {
      total: schools.length,
      mobileCount,
      emailCount,
      pinnedCount,
    };
  }, [schools]);

  const unverifiedCount = useMemo(
    () => schools.filter((s) => !s.verifiedSearch).length,
    [schools]
  );

  const mainApp = (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Demo Key Quota Banner (Section 8 Case A) */}
      {quotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      {/* Strict 3-Zone Top Bar Contract */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-[1440px] mx-auto px-4 md:px-6 h-14 flex items-center justify-between gap-8">
          {/* Zone 1: Single-element brand wordmark */}
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveView('directory');
            }}
            className="font-display text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            Lusaka Schools
          </a>

          {/* Zone 2: 4 clean single-line text nav links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            {(
              [
                ['directory', 'Directory'],
                ['map', 'Map'],
                ['export', 'Export'],
                ['sources', 'Sources'],
              ] as Array<[ViewSection, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setActiveView(key)}
                className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeView === key
                    ? 'border-emerald-900 text-slate-900'
                    : 'border-transparent hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              disabled={schools.length === 0}
              onClick={() =>
                downloadTextFile(
                  'lusaka-private-schools.csv',
                  buildCsvContent(schools),
                  'text/csv;charset=utf-8'
                )
              }
              className="h-9 px-4 inline-flex items-center gap-1.5 text-xs font-semibold text-white bg-emerald-900 rounded-md hover:bg-emerald-950 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main id="top" className="flex-1 max-w-[1440px] w-full mx-auto px-4 md:px-6 py-6 space-y-6">
        {/* Heading + Zone Sweep Controls */}
        <section className="space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
            <div className="space-y-1 max-w-2xl">
              <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-slate-900 text-balance">
                Lusaka District Private Schools Directory
              </h1>
              <p className="text-sm text-slate-600 leading-relaxed">
                Sweep Lusaka suburbs using Google Maps and Google Search grounding. Excludes GRZ, government, community schools, universities, colleges, and vocational institutes. Unverified contacts remain <span className="font-mono text-slate-800">—</span>.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={Boolean(extractingZoneId) || !nextUnsweptZone}
                onClick={() => nextUnsweptZone && void handleExtractZone(nextUnsweptZone)}
                className="h-9 px-4 inline-flex items-center gap-1.5 text-xs font-semibold text-white bg-emerald-900 rounded-md hover:bg-emerald-950 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {extractingZoneId ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <MapPin className="w-3.5 h-3.5" />
                )}
                <span>
                  {extractingZoneId
                    ? 'Extracting zone...'
                    : nextUnsweptZone
                      ? `Sweep Next: ${nextUnsweptZone.shortLabel}`
                      : 'All Preset Zones Swept'}
                </span>
              </button>

              <button
                type="button"
                disabled={verifyingBatch || schools.length === 0}
                onClick={() => {
                  const targets =
                    unverifiedCount > 0 ? schools.filter((s) => !s.verifiedSearch) : schools;
                  void verifySchoolBatch(targets);
                }}
                className="h-9 px-3.5 inline-flex items-center gap-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {verifyingBatch ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-800" />
                ) : (
                  <SearchCheck className="w-3.5 h-3.5 text-slate-600" />
                )}
                <span>
                  {verifyingBatch && verifyProgress
                    ? `Verifying ${verifyProgress.done}/${verifyProgress.total}...`
                    : unverifiedCount > 0
                      ? `Verify Contacts (${unverifiedCount})`
                      : 'Re-verify Contacts'}
                </span>
              </button>

              {schools.length > 0 && !confirmReset && (
                <button
                  type="button"
                  onClick={() => setConfirmReset(true)}
                  className="h-9 px-3 inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-red-700 hover:bg-red-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset</span>
                </button>
              )}

              {confirmReset && (
                <div className="inline-flex items-center gap-1.5 text-xs">
                  <span className="text-slate-600">Clear all?</span>
                  <button
                    type="button"
                    onClick={handleResetAll}
                    className="h-8 px-2.5 bg-red-700 text-white rounded hover:bg-red-800 font-medium cursor-pointer"
                  >
                    Yes
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmReset(false)}
                    className="h-8 px-2.5 border border-slate-200 bg-white rounded hover:bg-slate-50 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Preset Lusaka District Zone Selector Strip */}
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            {LUSAKA_ZONES.map((zone) => {
              const swept = sweptZoneIds.includes(zone.id);
              const isBusy = extractingZoneId === zone.id;
              return (
                <button
                  key={zone.id}
                  type="button"
                  disabled={Boolean(extractingZoneId)}
                  onClick={() => void handleExtractZone(zone)}
                  title={`Extract up to 20 private schools in ${zone.name}`}
                  className={`h-8 px-3 inline-flex items-center gap-1.5 text-xs rounded-md border transition-colors whitespace-nowrap shrink-0 disabled:opacity-55 cursor-pointer ${
                    swept
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-950 font-medium hover:bg-emerald-100'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50 hover:text-slate-900'
                  }`}
                >
                  {isBusy ? (
                    <Loader2 className="w-3 h-3 animate-spin text-emerald-800" />
                  ) : swept ? (
                    <Check className="w-3 h-3 text-emerald-800" />
                  ) : null}
                  <span>{zone.shortLabel}</span>
                </button>
              );
            })}

            {!customZoneOpen ? (
              <button
                type="button"
                disabled={Boolean(extractingZoneId)}
                onClick={() => setCustomZoneOpen(true)}
                className="h-8 px-3 inline-flex items-center gap-1 text-xs rounded-md border border-dashed border-slate-300 text-slate-600 hover:border-slate-400 hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                <span>Custom Area</span>
              </button>
            ) : (
              <div className="inline-flex items-center gap-1.5">
                <input
                  type="text"
                  autoFocus
                  value={customZoneInput}
                  onChange={(e) => setCustomZoneInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleCustomZoneSubmit();
                    if (e.key === 'Escape') setCustomZoneOpen(false);
                  }}
                  placeholder="e.g. Chalala, Salama Park"
                  className="h-8 px-2.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:border-emerald-800 w-48"
                />
                <button
                  type="button"
                  onClick={handleCustomZoneSubmit}
                  disabled={!customZoneInput.trim()}
                  className="h-8 px-2.5 text-xs font-medium bg-emerald-900 text-white rounded-md hover:bg-emerald-950 disabled:opacity-45 cursor-pointer"
                >
                  Sweep
                </button>
                <button
                  type="button"
                  onClick={() => setCustomZoneOpen(false)}
                  className="h-8 w-8 inline-flex items-center justify-center text-slate-500 hover:text-slate-900 cursor-pointer"
                  aria-label="Cancel custom zone"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        </section>

        {/* Feedback Alerts */}
        {(errorMsg || noticeMsg) && (
          <div className="space-y-2">
            {errorMsg && (
              <div className="flex items-start justify-between gap-3 px-4 py-2.5 bg-red-50 border border-red-200 rounded-md text-xs text-red-900">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-700" />
                  <span>{errorMsg}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setErrorMsg(null)}
                  className="text-red-500 hover:text-red-800 shrink-0 cursor-pointer"
                  aria-label="Dismiss error"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
            {noticeMsg && !errorMsg && (
              <div className="flex items-center justify-between gap-3 px-4 py-2.5 bg-emerald-50 border border-emerald-200 rounded-md text-xs text-emerald-950">
                <span>{noticeMsg}</span>
                <button
                  type="button"
                  onClick={() => setNoticeMsg(null)}
                  className="text-emerald-700 hover:text-emerald-950 shrink-0 cursor-pointer"
                  aria-label="Dismiss notice"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        )}

        {/* Mobile View Tabs */}
        <div className="flex md:hidden items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200/70">
          {(
            [
              ['directory', 'Directory'],
              ['map', 'Map'],
              ['export', 'Export'],
              ['sources', 'Sources'],
            ] as Array<[ViewSection, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setActiveView(key)}
              className={`flex-1 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
                activeView === key ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Full-Width 4-Column Summary Strip (Tabular Numerals) */}
        <section className="grid grid-cols-2 md:grid-cols-4 gap-px bg-slate-200 border border-slate-200 rounded-lg overflow-hidden">
          <div className="bg-white px-4 py-3">
            <p className="text-xs text-slate-500">Extracted Schools</p>
            <p className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-0.5">
              {stats.total}
            </p>
          </div>
          <div className="bg-white px-4 py-3">
            <p className="text-xs text-slate-500">Mobile / WhatsApp (+260 9/7)</p>
            <p className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-0.5">
              {stats.mobileCount}
            </p>
          </div>
          <div className="bg-white px-4 py-3">
            <p className="text-xs text-slate-500">Verified Emails</p>
            <p className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-0.5">
              {stats.emailCount}
            </p>
          </div>
          <div className="bg-white px-4 py-3">
            <p className="text-xs text-slate-500">Pinned on Map</p>
            <p className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-0.5">
              {stats.pinnedCount}
            </p>
          </div>
        </section>

        {/* Smart Search & Filters (visible on Directory & Map views) */}
        {(activeView === 'directory' || activeView === 'map') && (
          <SmartSearchBar
            queryText={queryText}
            onQueryTextChange={setQueryText}
            levelFilter={levelFilter}
            onLevelFilterChange={setLevelFilter}
            tierFilter={tierFilter}
            onTierFilterChange={setTierFilter}
            contactFilter={contactFilter}
            onContactFilterChange={setContactFilter}
            attachment={attachment}
            onAttachmentChange={setAttachment}
            onRunSemanticMatch={() => void handleRunSemanticMatch()}
            onClearSemanticMatch={() => setSemanticMatches(null)}
            semanticActive={Boolean(semanticMatches)}
            semanticLoading={semanticLoading}
            disabled={schools.length === 0}
            resultCount={filteredSchools.length}
            totalCount={schools.length}
          />
        )}

        {/* Active View Content */}
        {activeView === 'directory' && (
          <div className="space-y-6">
            {schools.length === 0 ? (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
                <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-8 flex flex-col justify-center space-y-4">
                  <div className="space-y-2">
                    <h2 className="text-lg font-bold text-slate-900">
                      Ready to sweep Lusaka District
                    </h2>
                    <p className="text-sm text-slate-600 leading-relaxed">
                      Every record is retrieved live from Google Maps and verified with Google Search—nothing is pre-filled from memory. Start with one corridor below, then sweep the next zone to build a complete, deduplicated district CSV.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      disabled={Boolean(extractingZoneId)}
                      onClick={() => void handleExtractZone(LUSAKA_ZONES[0])}
                      className="h-10 px-4 inline-flex items-center gap-2 text-xs font-semibold text-white bg-emerald-900 rounded-md hover:bg-emerald-950 disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      {extractingZoneId ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <MapPin className="w-4 h-4" />
                      )}
                      <span>Extract {LUSAKA_ZONES[0].shortLabel}</span>
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(extractingZoneId)}
                      onClick={() => void handleExtractZone(LUSAKA_ZONES[1])}
                      className="h-10 px-4 inline-flex items-center gap-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      <span>Extract {LUSAKA_ZONES[1].shortLabel}</span>
                    </button>
                  </div>
                </div>

                <div className="lg:col-span-7 min-h-[420px]">
                  <LusakaMap
                    schools={[]}
                    selectedSchoolId={null}
                    onSelectSchool={setSelectedSchoolId}
                    focusZone={focusZone}
                    onPlacesReady={handlePlacesReady}
                  />
                </div>
              </div>
            ) : (
              <>
                {filteredSchools.length === 0 ? (
                  <div className="bg-white border border-slate-200 rounded-lg p-10 text-center text-sm text-slate-500">
                    No schools match the active filters. Adjust your search or clear filters to view all {schools.length} extracted schools.
                  </div>
                ) : (
                  <SchoolTable
                    schools={filteredSchools}
                    selectedSchoolId={selectedSchoolId}
                    onSelectSchool={(id) => {
                      setSelectedSchoolId(id);
                      const chosen = schools.find((s) => s.id === id);
                      if (chosen && typeof chosen.lat === 'number') {
                        setNoticeMsg(`Selected ${chosen.name} — scroll to map or open the Map tab to inspect its pin.`);
                      }
                    }}
                    onRemoveSchool={handleRemoveSchool}
                    onVerifySingle={(school) => void verifySchoolBatch([school])}
                    verifyingIds={verifyingIds}
                    scoresById={scoresById}
                  />
                )}

                {/* Compact Live Map Preview below table so Directory view stays spatial */}
                <div className="h-[420px]">
                  <LusakaMap
                    schools={filteredSchools}
                    selectedSchoolId={selectedSchoolId}
                    onSelectSchool={setSelectedSchoolId}
                    focusZone={focusZone}
                    onPlacesReady={handlePlacesReady}
                  />
                </div>
              </>
            )}
          </div>
        )}

        {activeView === 'map' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            <div className="lg:col-span-4 bg-white border border-slate-200 rounded-lg overflow-hidden flex flex-col max-h-[640px]">
              <div className="px-4 py-3 border-b border-slate-200 text-xs font-semibold text-slate-700 flex items-center justify-between">
                <span>Schools in View</span>
                <span className="font-mono tabular-nums text-slate-500">{filteredSchools.length}</span>
              </div>
              {filteredSchools.length === 0 ? (
                <div className="p-6 text-xs text-slate-500">
                  Sweep a Lusaka zone to pin private schools on the map.
                </div>
              ) : (
                <ul className="divide-y divide-slate-100 overflow-y-auto thin-scroll flex-1">
                  {filteredSchools.map((school) => {
                    const isSelected = school.id === selectedSchoolId;
                    const score = scoresById?.[school.id];
                    return (
                      <li key={school.id}>
                        <button
                          type="button"
                          onClick={() => setSelectedSchoolId(school.id)}
                          className={`w-full text-left px-4 py-3 transition-colors cursor-pointer ${
                            isSelected ? 'bg-emerald-50/70' : 'hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-sm font-medium text-slate-900 leading-snug">
                              {school.name}
                            </span>
                            {typeof score === 'number' && (
                              <span className="text-[11px] font-mono tabular-nums text-emerald-900 shrink-0">
                                {(score * 100).toFixed(0)}%
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-500 mt-0.5">
                            {school.level} · {school.sizeTier} · {school.suburb}
                          </p>
                          <p className="text-[11px] text-slate-400 mt-0.5 font-mono tabular-nums">
                            {school.phone !== '—' ? school.phone : 'No phone verified'}
                            {typeof school.lat !== 'number' ? ' · No map pin' : ''}
                          </p>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div className="lg:col-span-8 h-[640px]">
              <LusakaMap
                schools={filteredSchools}
                selectedSchoolId={selectedSchoolId}
                onSelectSchool={setSelectedSchoolId}
                focusZone={focusZone}
                onPlacesReady={handlePlacesReady}
              />
            </div>
          </div>
        )}

        {activeView === 'export' && (
          <OutputExportPanel schools={schools} filteredSchools={filteredSchools} />
        )}

        {activeView === 'sources' && <SourcesPanel sources={sources} />}
      </main>

      {/* Quiet Footer with Required Google Maps Attribution & Terms Notice */}
      <footer className="bg-white border-t border-slate-200 mt-auto">
        <div className="max-w-[1440px] mx-auto px-4 md:px-6 py-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-xs text-slate-500">
          <p>
            Lusaka District Private Schools Directory · Data retrieved live via Google Maps &amp; Google Search grounding.
          </p>
          <p className="whitespace-nowrap">
            Subject to{' '}
            <a
              href="https://maps.google.com/help/terms_maps/?utm_campaign=gmp_mcp_codeassist_v1_aistudio"
              target="_blank"
              rel="noopener noreferrer"
              className="underline hover:text-slate-800"
            >
              Google Maps End User Terms
            </a>{' '}
            ·{' '}
            <a
              href="https://policies.google.com/privacy?utm_campaign=gmp_mcp_codeassist_v1_aistudio"
              target="_blank"
              rel="noopener noreferrer"
              className="underline hover:text-slate-800"
            >
              Privacy Policy
            </a>
          </p>
        </div>
      </footer>
    </div>
  );

  if (MAPS_API_KEY) {
    return (
      <APIProvider
        apiKey={MAPS_API_KEY}
        libraries={['marker', 'places']}
        language="en"
        region="ZM"
      >
        {mainApp}
      </APIProvider>
    );
  }

  return mainApp;
}
