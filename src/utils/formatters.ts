import { SchoolRecord } from '../types';

export const SCHOOL_TABLE_HEADERS = [
  'School Name',
  'Level (Pre/Primary/Secondary/Combined)',
  'Size Tier (Small Independent / Mid-Sized / Large International)',
  'Suburb / Area',
  'Street / Directions',
  'Phone / WhatsApp',
  'Email Address',
  'Website / Facebook',
] as const;

export function normalizeCell(value: string | undefined | null): string {
  if (!value) return '—';
  const cleaned = value.trim().replace(/\s+/g, ' ');
  if (!cleaned) return '—';
  const lower = cleaned.toLowerCase();
  if (
    lower === '-' ||
    lower === '--' ||
    lower === 'n/a' ||
    lower === 'na' ||
    lower === 'none' ||
    lower === 'not available' ||
    lower === 'not listed' ||
    lower === 'not verified' ||
    lower === 'unknown' ||
    lower === 'null' ||
    lower === 'nil' ||
    lower === '—'
  ) {
    return '—';
  }
  return cleaned;
}

export function normalizeSchoolNameKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/['’"`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\b(the|school|academy|college|international|private|primary|secondary|centre|center|lusaka|zambia)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isSameSchool(a: string, b: string): boolean {
  const exactA = a.toLowerCase().replace(/[^a-z0-9]/g, '');
  const exactB = b.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!exactA || !exactB) return false;
  if (exactA === exactB) return true;
  if (exactA.length > 8 && exactB.length > 8) {
    if (exactA.includes(exactB) || exactB.includes(exactA)) return true;
  }
  const keyA = normalizeSchoolNameKey(a);
  const keyB = normalizeSchoolNameKey(b);
  if (keyA && keyB && keyA.length >= 4 && keyA === keyB) return true;
  return false;
}

export function makeSchoolId(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

function escapeMarkdownPipe(val: string): string {
  return normalizeCell(val).replace(/\|/g, '\\|');
}

function escapeCsvCell(val: string): string {
  const normalized = normalizeCell(val);
  if (/[",\n\r]/.test(normalized)) {
    return `"${normalized.replace(/"/g, '""')}"`;
  }
  return normalized;
}

export function schoolToRow(s: SchoolRecord): string[] {
  return [
    normalizeCell(s.name),
    normalizeCell(s.level),
    normalizeCell(s.sizeTier),
    normalizeCell(s.suburb),
    normalizeCell(s.streetDirections),
    normalizeCell(s.phone),
    normalizeCell(s.email),
    normalizeCell(s.website),
  ];
}

export function buildMarkdownTable(schools: SchoolRecord[]): string {
  const headerLine = `| ${SCHOOL_TABLE_HEADERS.join(' | ')} |`;
  const sepLine = `| ${SCHOOL_TABLE_HEADERS.map(() => '---').join(' | ')} |`;
  const rows = schools.map((s) => `| ${schoolToRow(s).map(escapeMarkdownPipe).join(' | ')} |`);
  return [headerLine, sepLine, ...rows].join('\n');
}

export function buildCsvContent(schools: SchoolRecord[]): string {
  const headerLine = SCHOOL_TABLE_HEADERS.map(escapeCsvCell).join(',');
  const rows = schools.map((s) => schoolToRow(s).map(escapeCsvCell).join(','));
  return [headerLine, ...rows].join('\n');
}

export function buildCombinedOutput(schools: SchoolRecord[]): string {
  const md = buildMarkdownTable(schools);
  const csv = buildCsvContent(schools);
  return `${md}\n\n\`\`\`csv\n${csv}\n\`\`\``;
}

export function hasMobileOrWhatsApp(phone: string): boolean {
  if (!phone || phone === '—') return false;
  return /\+260\s*[79]|\b0[79]\d{8}\b|\b[79]\d[\s-]?\d{3}[\s-]?\d{3,4}\b/.test(phone);
}

export function ensureExternalHref(raw: string): string | null {
  const cleaned = normalizeCell(raw);
  if (cleaned === '—') return null;
  const firstToken = cleaned.split(/[\s,;]+/)[0];
  if (!firstToken || !firstToken.includes('.')) return null;
  if (/^https?:\/\//i.test(firstToken)) return firstToken;
  return `https://${firstToken}`;
}

export function formatPhoneForTel(raw: string): string | null {
  const cleaned = normalizeCell(raw);
  if (cleaned === '—') return null;
  const match = cleaned.match(/(\+?\d[\d\s\-()]{6,})/);
  if (!match) return null;
  return match[1].replace(/[^\d+]/g, '');
}

export function formatWhatsAppLink(raw: string): string | null {
  const cleaned = normalizeCell(raw);
  if (cleaned === '—') return null;
  // Extract first Zambian mobile number (+260 9x / +260 7x / 09x / 07x)
  const intlMatch = cleaned.match(/\+?260[\s\-]?([79]\d[\s\-]?\d{3}[\s\-]?\d{3,4})/);
  if (intlMatch) {
    const digits = `260${intlMatch[1].replace(/\D/g, '')}`;
    if (digits.length >= 12) return `https://wa.me/${digits}`;
  }
  const localMatch = cleaned.match(/\b0([79]\d[\s\-]?\d{3}[\s\-]?\d{3,4})\b/);
  if (localMatch) {
    const digits = `260${localMatch[1].replace(/\D/g, '')}`;
    if (digits.length >= 12) return `https://wa.me/${digits}`;
  }
  return null;
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
