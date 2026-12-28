export interface GroundingSource {
  title: string;
  url: string;
  kind: 'maps' | 'search';
  zone?: string;
  reviewSnippet?: string;
}

export interface SchoolRecord {
  id: string;
  name: string;
  level: string;
  sizeTier: string;
  suburb: string;
  streetDirections: string;
  phone: string;
  email: string;
  website: string;
  zone: string;
  lat?: number;
  lng?: number;
  placeId?: string;
  mapsUrl?: string;
  verifiedSearch?: boolean;
  verifiedPlaces?: boolean;
  extractedAt: string;
  sourceKind: 'maps-grounding' | 'places-api' | 'hybrid';
}

export interface LusakaZone {
  id: string;
  name: string;
  shortLabel: string;
  suburbs: string;
  lat: number;
  lng: number;
  radiusMeters: number;
}

export interface SweepLogEntry {
  id: string;
  zoneName: string;
  timestamp: string;
  addedCount: number;
  skippedDuplicates: number;
  sourcesCount: number;
  method: 'maps-grounding' | 'hybrid';
}

export interface SemanticMatchResult {
  id: string;
  score: number;
}
