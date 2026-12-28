import { useEffect, useRef, useState } from 'react';
import {
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useAdvancedMarkerRef,
  useApiLoadingStatus,
  APILoadingStatus,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { ExternalLink, MapPin, Phone, Globe } from 'lucide-react';
import type { LusakaZone, SchoolRecord } from '../types';
import { LUSAKA_CENTER } from '../zones';
import { ensureExternalHref, formatPhoneForTel, formatWhatsAppLink } from '../utils/formatters';

export interface PlacesLookupResult {
  name: string;
  lat: number;
  lng: number;
  placeId?: string;
  formattedAddress?: string;
  phone?: string;
  website?: string;
  mapsUrl?: string;
}

interface LusakaMapProps {
  schools: SchoolRecord[];
  selectedSchoolId: string | null;
  onSelectSchool: (id: string | null) => void;
  focusZone: LusakaZone | null;
  onPlacesReady: (lookupFn: (query: string, center: { lat: number; lng: number }, radiusMeters: number) => Promise<PlacesLookupResult[]>) => void;
}

function getPinColors(sizeTier: string): { background: string; borderColor: string; glyphColor: string } {
  const lower = sizeTier.toLowerCase();
  if (lower.includes('large') || lower.includes('international')) {
    return { background: '#14532d', borderColor: '#052e16', glyphColor: '#dcfce7' };
  }
  if (lower.includes('mid')) {
    return { background: '#1e293b', borderColor: '#0f172a', glyphColor: '#f1f5f9' };
  }
  if (lower.includes('small')) {
    return { background: '#92400e', borderColor: '#451a03', glyphColor: '#fef3c7' };
  }
  return { background: '#475569', borderColor: '#1e293b', glyphColor: '#f8fafc' };
}

function SchoolMarkerItem({
  school,
  isSelected,
  onSelect,
}: {
  school: SchoolRecord;
  isSelected: boolean;
  onSelect: (id: string) => void;
}) {
  const [markerRef, marker] = useAdvancedMarkerRef();
  if (typeof school.lat !== 'number' || typeof school.lng !== 'number') return null;

  const colors = getPinColors(school.sizeTier);
  const telHref = formatPhoneForTel(school.phone);
  const waHref = formatWhatsAppLink(school.phone);
  const webHref = ensureExternalHref(school.website);

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: school.lat, lng: school.lng }}
        title={school.name}
        zIndex={isSelected ? 50 : 10}
        onClick={() => onSelect(school.id)}
      >
        <Pin
          background={isSelected ? '#166534' : colors.background}
          borderColor={isSelected ? '#052e16' : colors.borderColor}
          glyphColor="#ffffff"
          scale={isSelected ? 1.25 : 0.95}
        />
      </AdvancedMarker>

      {isSelected && marker && (
        <InfoWindow
          anchor={marker}
          maxWidth={280}
          onCloseClick={() => onSelect('')}
        >
          <div className="p-1 text-slate-900 font-sans">
            <h4 className="font-semibold text-sm leading-snug text-slate-900">{school.name}</h4>
            <p className="text-xs text-slate-600 mt-0.5">
              {school.level} · {school.sizeTier}
            </p>
            <p className="text-xs text-slate-500 mt-1.5 leading-relaxed">
              {school.suburb}
              {school.streetDirections !== '—' ? ` — ${school.streetDirections}` : ''}
            </p>
            <div className="mt-2 pt-2 border-t border-slate-100 space-y-1 text-xs">
              {school.phone !== '—' && (
                <div className="flex items-center gap-1.5 text-slate-700 font-mono tabular-nums">
                  <Phone className="w-3 h-3 shrink-0 text-slate-400" />
                  {telHref ? (
                    <a href={`tel:${telHref}`} className="hover:text-emerald-800 underline underline-offset-2">
                      {school.phone}
                    </a>
                  ) : (
                    <span>{school.phone}</span>
                  )}
                  {waHref && (
                    <a
                      href={waHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="ml-auto text-emerald-800 font-sans font-medium hover:underline"
                    >
                      WhatsApp
                    </a>
                  )}
                </div>
              )}
              {school.email !== '—' && (
                <div className="text-slate-700 truncate">
                  <a href={`mailto:${school.email}`} className="hover:text-emerald-800 underline underline-offset-2">
                    {school.email}
                  </a>
                </div>
              )}
              {webHref && (
                <div className="flex items-center gap-1.5 truncate">
                  <Globe className="w-3 h-3 shrink-0 text-slate-400" />
                  <a
                    href={webHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-emerald-800 hover:underline truncate"
                  >
                    {school.website}
                  </a>
                </div>
              )}
              {school.mapsUrl && (
                <a
                  href={school.mapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-emerald-900 font-medium hover:underline mt-1"
                >
                  Open in Google Maps
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          </div>
        </InfoWindow>
      )}
    </>
  );
}

function MapController({
  selectedSchool,
  focusZone,
  mappedSchools,
  onPlacesReady,
}: {
  selectedSchool: SchoolRecord | null;
  focusZone: LusakaZone | null;
  mappedSchools: SchoolRecord[];
  onPlacesReady: LusakaMapProps['onPlacesReady'];
}) {
  const map = useMap();
  const coreLib = useMapsLibrary('core');
  const placesLib = useMapsLibrary('places');
  const failedQueryKeysRef = useRef<Set<string>>(new Set());
  const onPlacesReadyRef = useRef(onPlacesReady);
  onPlacesReadyRef.current = onPlacesReady;

  // Expose a single-request Places API (New) Text Search helper to enrich zone sweeps with exact lat/lng
  useEffect(() => {
    if (!placesLib) return;

    const lookupFn: Parameters<LusakaMapProps['onPlacesReady']>[0] = async (
      query,
      center,
      radiusMeters
    ) => {
      const key = `${query.toLowerCase().trim()}|${center.lat.toFixed(3)},${center.lng.toFixed(3)}`;
      if (failedQueryKeysRef.current.has(key)) return [];

      try {
        // Modern Places API (New) Place.searchByText with minimal required field mask
        const { places } = await placesLib.Place.searchByText({
          textQuery: query,
          fields: [
            'id',
            'displayName',
            'formattedAddress',
            'location',
            'internationalPhoneNumber',
            'nationalPhoneNumber',
            'websiteURI',
            'googleMapsURI',
            'types',
          ],
          locationBias: {
            center: { lat: center.lat, lng: center.lng },
            radius: Math.min(Math.max(radiusMeters, 1500), 15000),
          },
          maxResultCount: 20,
          language: 'en',
          region: 'zm',
        });

        interface RawPlaceItem {
          id?: string | null;
          displayName?: string | null;
          formattedAddress?: string | null;
          location?: { lat: number | (() => number); lng: number | (() => number) } | null;
          internationalPhoneNumber?: string | null;
          nationalPhoneNumber?: string | null;
          websiteURI?: string | null;
          googleMapsURI?: string | null;
        }

        const placeItems = (places ?? []) as unknown as RawPlaceItem[];
        return placeItems
          .filter((p) => Boolean(p.location && p.displayName))
          .map((p) => ({
            name: String(p.displayName),
            lat: typeof p.location!.lat === 'function' ? p.location!.lat() : Number(p.location!.lat),
            lng: typeof p.location!.lng === 'function' ? p.location!.lng() : Number(p.location!.lng),
            placeId: p.id ?? undefined,
            formattedAddress: p.formattedAddress ?? undefined,
            phone: p.internationalPhoneNumber ?? p.nationalPhoneNumber ?? undefined,
            website: p.websiteURI ?? undefined,
            mapsUrl: p.googleMapsURI ?? undefined,
          }));
      } catch (err) {
        failedQueryKeysRef.current.add(key);
        const msg = err instanceof Error ? err.message : String(err);
        if (
          msg.includes('RESOURCE_EXHAUSTED') ||
          msg.includes('OVER_QUERY_LIMIT') ||
          msg.includes('429') ||
          msg.includes('Quota')
        ) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        return [];
      }
    };

    onPlacesReadyRef.current(lookupFn);
  }, [placesLib]);

  // Pan smoothly to selected school when chosen from the table
  const selectedLat = selectedSchool?.lat;
  const selectedLng = selectedSchool?.lng;
  useEffect(() => {
    if (!map || typeof selectedLat !== 'number' || typeof selectedLng !== 'number') return;
    map.panTo({ lat: selectedLat, lng: selectedLng });
    const currentZoom = map.getZoom() ?? 12;
    if (currentZoom < 14) {
      map.setZoom(14);
    }
  }, [map, selectedLat, selectedLng]);

  // Pan to active zone when user changes focus zone (if no individual school selected)
  const zoneLat = focusZone?.lat;
  const zoneLng = focusZone?.lng;
  useEffect(() => {
    if (!map || selectedSchool || typeof zoneLat !== 'number' || typeof zoneLng !== 'number') return;
    map.panTo({ lat: zoneLat, lng: zoneLng });
    map.setZoom(13);
  }, [map, zoneLat, zoneLng, selectedSchool]);

  // Fit bounds when first batch of mapped schools arrives
  const prevCountRef = useRef(0);
  useEffect(() => {
    if (!map || !coreLib || mappedSchools.length === 0) return;
    if (prevCountRef.current === 0 && mappedSchools.length > 1) {
      const bounds = new coreLib.LatLngBounds();
      for (const s of mappedSchools) {
        if (typeof s.lat === 'number' && typeof s.lng === 'number') {
          bounds.extend({ lat: s.lat, lng: s.lng });
        }
      }
      map.fitBounds(bounds, 48);
    }
    prevCountRef.current = mappedSchools.length;
  }, [map, coreLib, mappedSchools]);

  return null;
}

const HAS_MAPS_KEY = Boolean(import.meta.env.VITE_GOOGLE_MAPS_API_KEY);

function LusakaMapInner({
  schools,
  selectedSchoolId,
  onSelectSchool,
  focusZone,
  onPlacesReady,
}: LusakaMapProps) {
  const status = useApiLoadingStatus();
  const [mapFailed, setMapFailed] = useState(false);

  const mappedSchools = schools.filter(
    (s) => typeof s.lat === 'number' && typeof s.lng === 'number'
  );
  const selectedSchool =
    mappedSchools.find((s) => s.id === selectedSchoolId) ?? null;

  useEffect(() => {
    if (status === APILoadingStatus.FAILED || status === APILoadingStatus.AUTH_FAILURE) {
      setMapFailed(true);
    }
  }, [status]);

  if (mapFailed) {
    return (
      <div className="h-full min-h-[420px] flex flex-col items-center justify-center bg-slate-100 border border-slate-200 rounded-lg p-6 text-center">
        <MapPin className="w-7 h-7 text-slate-400 mb-3" />
        <h3 className="text-sm font-semibold text-slate-900">Map preview unavailable</h3>
        <p className="text-xs text-slate-600 mt-1 max-w-xs leading-relaxed">
          Interactive tiles could not load right now. You can continue sweeping Lusaka zones and opening school links directly in Google Maps.
        </p>
      </div>
    );
  }

  return (
    <div className="relative h-full min-h-[420px] w-full rounded-lg overflow-hidden border border-slate-200 bg-slate-100">
      <GoogleMap
        mapId="DEMO_MAP_ID"
        defaultCenter={LUSAKA_CENTER}
        defaultZoom={12}
        gestureHandling="greedy"
        mapTypeControl={false}
        streetViewControl={false}
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        style={{ width: '100%', height: '100%' }}
      >
        <MapController
          selectedSchool={selectedSchool}
          focusZone={focusZone}
          mappedSchools={mappedSchools}
          onPlacesReady={onPlacesReady}
        />
        {mappedSchools.map((school) => (
          <SchoolMarkerItem
            key={school.id}
            school={school}
            isSelected={school.id === selectedSchoolId}
            onSelect={(id) => onSelectSchool(id || null)}
          />
        ))}
      </GoogleMap>

      {/* Quiet Legend inside bottom-left of map */}
      <div className="absolute bottom-3 left-3 bg-white/95 backdrop-blur-sm border border-slate-200 rounded-md px-3 py-1.5 text-[11px] text-slate-700 flex items-center gap-3 shadow-sm pointer-events-none">
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-900 inline-block" />
          Large Int&apos;l
        </span>
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <span className="w-2.5 h-2.5 rounded-full bg-slate-800 inline-block" />
          Mid-Sized
        </span>
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <span className="w-2.5 h-2.5 rounded-full bg-amber-800 inline-block" />
          Small Indep.
        </span>
        <span className="text-slate-400">|</span>
        <span className="font-mono tabular-nums text-slate-600 whitespace-nowrap">
          {mappedSchools.length}/{schools.length} pinned
        </span>
      </div>
    </div>
  );
}

export function LusakaMap(props: LusakaMapProps) {
  if (!HAS_MAPS_KEY) {
    return (
      <div className="h-full min-h-[420px] flex flex-col items-center justify-center bg-slate-100 border border-slate-200 rounded-lg p-6 text-center">
        <MapPin className="w-7 h-7 text-slate-400 mb-3" />
        <h3 className="text-sm font-semibold text-slate-900">Google Maps key pending</h3>
        <p className="text-xs text-slate-600 mt-1 max-w-xs leading-relaxed">
          Enable Google Maps in Settings to view interactive pins. Zone extraction via Google Maps grounding continues to work normally.
        </p>
      </div>
    );
  }
  return <LusakaMapInner {...props} />;
}
