import 'dotenv/config';
import express, { Request, Response } from 'express';
import { GoogleGenAI } from '@google/genai';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import type { GroundingSource, SchoolRecord } from './src/types';
import { isSameSchool, makeSchoolId, normalizeCell } from './src/utils/formatters';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw Object.assign(
      new Error('GEMINI_API_KEY is not configured. Please set it in Settings > Secrets.'),
      { status: 503 }
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function formatGeminiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  const statusProp = (err as { status?: number })?.status;

  if (statusProp === 503 || raw.includes('GEMINI_API_KEY is not configured')) {
    return { status: 503, message: 'GEMINI_API_KEY is not configured in Settings > Secrets.' };
  }
  if (raw.includes('PERMISSION_DENIED') || statusProp === 403) {
    return {
      status: 403,
      message: 'API permission denied. Please verify your Gemini API key in Settings > Secrets.',
    };
  }
  if (raw.includes('API_KEY_INVALID') || statusProp === 400) {
    return {
      status: 400,
      message: `Invalid request or API key. ${raw.slice(0, 180)}`,
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || statusProp === 429) {
    return {
      status: 429,
      message: 'Gemini API quota reached. Wait briefly or review your plan in Settings > Secrets.',
    };
  }
  if (raw.includes('NOT_FOUND') || statusProp === 404) {
    return {
      status: 404,
      message: `Requested model or endpoint was not found. ${raw.slice(0, 140)}`,
    };
  }
  return { status: 500, message: raw.slice(0, 260) || 'Unexpected server error.' };
}

// Secondary exclusion filter for GRZ/public/university/college/vocational institutes
function isExcludedInstitution(name: string): boolean {
  // Keep legitimate private secondary/combined schools that might use "College" in international British naming
  // only if explicitly international/private/christian/high, otherwise block clear tertiary/vocational/GRZ names
  if (
    /\b(grz|government|public school|basic school|community school|university|polytechnic|teachers?\s+college|nursing\s+college|technical\s+college|business\s+college|computer\s+institute|vocational|trades\s+training|skills\s+centre|skills\s+center)\b/i.test(
      name
    )
  ) {
    return true;
  }
  return false;
}

function parseMarkdownTableRows(
  markdown: string,
  zoneName: string
): Array<Omit<SchoolRecord, 'id' | 'extractedAt' | 'sourceKind'>> {
  const lines = markdown.split(/\r?\n/);
  const rows: Array<Omit<SchoolRecord, 'id' | 'extractedAt' | 'sourceKind'>> = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed.startsWith('|') && !trimmed.includes('|')) continue;
    // Strip outer pipes safely while preserving escaped \|
    const line = trimmed.replace(/^\|/, '').replace(/\|$/, '');
    const cells = line.split(/(?<!\\)\|/).map((c) => c.replace(/\\\|/g, '|').trim());

    if (cells.length < 6) continue;
    // Skip header and separator rows
    const firstLower = cells[0].toLowerCase().replace(/[*_`]/g, '').trim();
    if (
      !firstLower ||
      firstLower === 'school name' ||
      firstLower === 'name' ||
      /^[:\-\s]+$/.test(firstLower)
    ) {
      continue;
    }
    if (cells.every((c) => /^[:\-\s]*$/.test(c))) continue;

    const cleanName = cells[0].replace(/^\*\*(.+)\*\*$/, '$1').replace(/^\[([^\]]+)\]\([^)]+\)$/, '$1').trim();
    if (!cleanName || cleanName.length < 3 || isExcludedInstitution(cleanName)) continue;

    const extractLinkText = (raw: string): string => {
      const mdLink = raw.match(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/);
      if (mdLink) return mdLink[2];
      return raw;
    };

    const rawWebsite = extractLinkText(cells[7] ?? '—');

    rows.push({
      name: cleanName,
      level: normalizeCell(cells[1]),
      sizeTier: normalizeCell(cells[2]),
      suburb: normalizeCell(cells[3]),
      streetDirections: normalizeCell(cells[4]),
      phone: normalizeCell(cells[5]),
      email: normalizeCell(cells[6]),
      website: normalizeCell(rawWebsite),
      zone: zoneName,
    });
  }

  return rows;
}

interface RawStep {
  type?: string;
  content?: Array<{
    type?: string;
    text?: string;
    annotations?: Array<{
      type?: string;
      url?: string;
      title?: string;
      name?: string;
      review_snippets?: Array<{ text?: string } | string>;
    }>;
  }>;
  result?: Array<{
    places?: Array<{
      name?: string;
      url?: string;
      review_snippets?: Array<{ text?: string } | string>;
    }>;
  }>;
}

function extractGroundingSources(steps: RawStep[] | undefined, zoneName: string): GroundingSource[] {
  const byUrl = new Map<string, GroundingSource>();

  for (const step of steps ?? []) {
    if (step.type === 'google_maps_result') {
      for (const res of step.result ?? []) {
        for (const place of res.places ?? []) {
          if (!place.url) continue;
          const firstSnippet = place.review_snippets?.[0];
          const snippetText =
            typeof firstSnippet === 'string'
              ? firstSnippet
              : typeof firstSnippet?.text === 'string'
                ? firstSnippet.text
                : undefined;
          byUrl.set(place.url, {
            title: place.name || 'Google Maps Place',
            url: place.url,
            kind: 'maps',
            zone: zoneName,
            reviewSnippet: snippetText,
          });
        }
      }
    } else if (step.type === 'model_output') {
      for (const block of step.content ?? []) {
        if (block.type === 'text') {
          for (const ann of block.annotations ?? []) {
            if (ann.type === 'place_citation' && ann.url && !byUrl.has(ann.url)) {
              const firstSnippet = ann.review_snippets?.[0];
              const snippetText =
                typeof firstSnippet === 'string'
                  ? firstSnippet
                  : typeof firstSnippet?.text === 'string'
                    ? firstSnippet.text
                    : undefined;
              byUrl.set(ann.url, {
                title: ann.name || 'Google Maps Place',
                url: ann.url,
                kind: 'maps',
                zone: zoneName,
                reviewSnippet: snippetText,
              });
            } else if (ann.type === 'url_citation' && ann.url && !byUrl.has(ann.url)) {
              byUrl.set(ann.url, {
                title: ann.title || ann.url,
                url: ann.url,
                kind: 'search',
                zone: zoneName,
              });
            }
          }
        }
      }
    }
  }

  return Array.from(byUrl.values());
}

// In-memory embedding cache keyed by SHA-256 of school descriptor text (ephemeral session cache)
const embeddingCache = new Map<string, number[]>();

function hashText(text: string): string {
  return crypto.createHash('sha256').update(text).digest('hex').slice(0, 24);
}

function schoolToEmbeddingText(s: SchoolRecord): string {
  return [
    `School Name: ${s.name}`,
    `Level: ${s.level}`,
    `Size Tier: ${s.sizeTier}`,
    `Suburb / Area: ${s.suburb}, Lusaka District, Zambia`,
    `Zone: ${s.zone}`,
    `Street / Directions: ${s.streetDirections}`,
    `Phone / WhatsApp: ${s.phone}`,
    `Email Address: ${s.email}`,
    `Website / Facebook: ${s.website}`,
  ].join(' | ');
}

function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

function averageVectors(vectors: number[][]): number[] {
  if (vectors.length === 0) return [];
  if (vectors.length === 1) return vectors[0];
  const dim = vectors[0].length;
  const out = new Array<number>(dim).fill(0);
  for (const vec of vectors) {
    for (let i = 0; i < dim; i++) {
      out[i] += vec[i] ?? 0;
    }
  }
  for (let i = 0; i < dim; i++) {
    out[i] /= vectors.length;
  }
  return out;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
      cachedEmbeddings: embeddingCache.size,
    });
  });

  /**
   * POST /api/extract-zone
   * Uses Gemini Interactions API with Google Maps Grounding (`{ type: "google_maps" }`).
   * Strictly omits JSON response_format per Google Maps grounding contract.
   */
  app.post('/api/extract-zone', async (req: Request, res: Response) => {
    try {
      const {
        zoneName,
        zoneFocus,
        lat = -15.4167,
        lng = 28.2833,
        excludeNames = [],
        maxResults = 20,
      } = req.body ?? {};

      if (!zoneName || typeof zoneName !== 'string') {
        res.status(400).json({ error: 'zoneName is required.' });
        return;
      }

      const safeLat = typeof lat === 'number' && Number.isFinite(lat) ? lat : -15.4167;
      const safeLng = typeof lng === 'number' && Number.isFinite(lng) ? lng : 28.2833;
      const safeMax = Math.min(Math.max(Number(maxResults) || 20, 5), 25);
      const excludeList: string[] = Array.isArray(excludeNames)
        ? excludeNames
            .filter((n): n is string => typeof n === 'string' && n.trim().length > 0)
            .slice(0, 200)
        : [];

      const ai = getAiClient();

      const focusText =
        typeof zoneFocus === 'string' && zoneFocus.trim().length > 0 ? zoneFocus.trim() : zoneName.trim();

      const exclusionBlock =
        excludeList.length > 0
          ? `\nDo NOT include any of these already-extracted schools:\n${excludeList.map((n) => `- ${n}`).join('\n')}\n`
          : '';

      const prompt = `Extract up to ${safeMax} verified PRIVATE primary, secondary, and combined schools in Lusaka District, Zambia, focusing specifically on: ${focusText}.

Strict Rules:
1. Exclude ALL government/GRZ schools, public community schools, universities, teacher/nursing/business/technical colleges, and vocational/computer institutes.
2. Never invent, guess, or fabricate contact details. If a phone number, email address, or website is not verified from Google Maps, write exactly: —
3. Prioritize Zambian mobile/WhatsApp numbers (+260 9... / +260 7...) over landlines when verified on Maps.
4. For Level, classify strictly using: Pre, Primary, Secondary, Pre/Primary, Primary/Secondary, or Combined.
5. For Size Tier, classify strictly using: Small Independent, Mid-Sized, or Large International (based on campus/profile evidence from Maps; if unclear, write —).
${exclusionBlock}
Output ONLY a clean Markdown table using these exact 8 column headers (no intro text, no outro text, no code block):
| School Name | Level (Pre/Primary/Secondary/Combined) | Size Tier (Small Independent / Mid-Sized / Large International) | Suburb / Area | Street / Directions | Phone / WhatsApp | Email Address | Website / Facebook |`;

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: prompt,
        system_instruction:
          'You are a precise geographic directory researcher covering Lusaka District, Zambia. Rely exclusively on Google Maps grounding results. Never guess or fabricate emails, phone numbers, URLs, or addresses—use the em-dash (—) for any missing field. Return ONLY the requested Markdown table.',
        tools: [
          {
            type: 'google_maps',
            latitude: safeLat,
            longitude: safeLng,
          },
        ],
        store: false,
      });

      const rawMarkdown = interaction.output_text ?? '';
      const sources = extractGroundingSources(interaction.steps as RawStep[] | undefined, zoneName);
      const parsedRows = parseMarkdownTableRows(rawMarkdown, zoneName);

      const nowIso = new Date().toISOString();
      const schools: SchoolRecord[] = [];
      let skippedDuplicates = 0;

      for (const row of parsedRows) {
        const dupExisting = excludeList.some((name) => isSameSchool(name, row.name));
        const dupInBatch = schools.some((s) => isSameSchool(s.name, row.name));
        if (dupExisting || dupInBatch) {
          skippedDuplicates++;
          continue;
        }

        const matchedSource = sources.find(
          (src) => src.kind === 'maps' && src.title && isSameSchool(src.title, row.name)
        );

        schools.push({
          ...row,
          id: `${makeSchoolId(row.name)}-${hashText(row.name + zoneName).slice(0, 6)}`,
          mapsUrl: matchedSource?.url,
          extractedAt: nowIso,
          sourceKind: 'maps-grounding',
        });
      }

      res.json({
        zoneName,
        schools,
        skippedDuplicates,
        sources,
        rawMarkdown,
      });
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  /**
   * POST /api/verify-contacts
   * Uses Gemini Interactions API with Google Search grounding + structured JSON
   * to verify mobile/WhatsApp numbers, official email addresses, websites/Facebook,
   * and flag any accidentally included public/GRZ/tertiary institutions.
   */
  app.post('/api/verify-contacts', async (req: Request, res: Response) => {
    try {
      const { schools } = req.body ?? {};
      if (!Array.isArray(schools) || schools.length === 0) {
        res.status(400).json({ error: 'Provide a non-empty array of schools to verify.' });
        return;
      }

      const batch = schools.slice(0, 10) as Array<{
        id: string;
        name: string;
        suburb?: string;
        phone?: string;
        email?: string;
        website?: string;
      }>;

      const ai = getAiClient();

      const schoolListText = batch
        .map(
          (s, idx) =>
            `${idx + 1}. id="${s.id}" | Name="${s.name}" | Suburb="${s.suburb || 'Lusaka'}" | CurrentPhone="${s.phone || '—'}" | CurrentEmail="${s.email || '—'}" | CurrentWeb="${s.website || '—'}"`
        )
        .join('\n');

      const prompt = `Search the web to verify official public contact details for these schools in Lusaka District, Zambia:

${schoolListText}

Rules for EVERY school:
1. Return the exact same "id" from above.
2. Phone / WhatsApp: prioritize verified Zambian mobile or WhatsApp numbers (+260 9... / +260 7...) published on the school's official website, Facebook page, or verified directory. If not verified from Search, return "—".
3. Email Address: ONLY return official school email addresses (info@, admin@, admissions@, director@, enquiries@, etc.) explicitly verified in Google Search results. NEVER guess an email domain or fabricate an address. If not found, return "—".
4. Website / Facebook: return the verified official website URL or official Facebook page URL. If not found, return "—".
5. Level: return "Pre", "Primary", "Secondary", "Pre/Primary", "Primary/Secondary", or "Combined" if verified, else "—".
6. Size Tier: return "Small Independent", "Mid-Sized", or "Large International" if clear from campus info, else "—".
7. isExcluded: set true ONLY if Search proves the institution is a government/GRZ school, public community school, university, teacher/nursing/technical college, or vocational/computer institute. Otherwise false.`;

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: prompt,
        system_instruction:
          'You are a strict fact-checker verifying contact details for private schools in Lusaka, Zambia via Google Search. Never invent or guess any phone number, email address, or URL. Use "—" whenever a detail is not directly confirmed by search results.',
        tools: [{ type: 'google_search' }],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                phone: { type: 'string' },
                email: { type: 'string' },
                website: { type: 'string' },
                level: { type: 'string' },
                sizeTier: { type: 'string' },
                isExcluded: { type: 'boolean' },
              },
              required: ['id', 'phone', 'email', 'website', 'level', 'sizeTier', 'isExcluded'],
            },
          },
        },
        store: false,
      });

      const jsonText = (interaction.output_text ?? '[]').trim();
      let updates: Array<{
        id: string;
        phone: string;
        email: string;
        website: string;
        level: string;
        sizeTier: string;
        isExcluded: boolean;
      }> = [];

      try {
        const parsed = JSON.parse(jsonText);
        if (Array.isArray(parsed)) {
          updates = parsed.map((item) => ({
            id: String(item.id || ''),
            phone: normalizeCell(item.phone),
            email: normalizeCell(item.email),
            website: normalizeCell(item.website),
            level: normalizeCell(item.level),
            sizeTier: normalizeCell(item.sizeTier),
            isExcluded: Boolean(item.isExcluded),
          }));
        }
      } catch {
        updates = [];
      }

      const sources = extractGroundingSources(interaction.steps as RawStep[] | undefined, 'Contact Verification');

      res.json({ updates, sources });
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  /**
   * POST /api/embed/rank
   * Semantic and multimodal search/matching using `gemini-embedding-2` (`ai.models.embedContent`).
   * Supports text queries, uploaded reference images (flyers, signs, brochures), and audio voice notes.
   */
  app.post('/api/embed/rank', async (req: Request, res: Response) => {
    try {
      const { schools, queryText = '', media, topK = 50 } = req.body ?? {};

      if (!Array.isArray(schools) || schools.length === 0) {
        res.status(400).json({ error: 'No schools available to search.' });
        return;
      }

      const trimmedQuery = typeof queryText === 'string' ? queryText.trim() : '';
      const hasMedia =
        media &&
        typeof media === 'object' &&
        typeof media.data === 'string' &&
        media.data.length > 0 &&
        typeof media.mimeType === 'string' &&
        media.mimeType.length > 0;

      if (!trimmedQuery && !hasMedia) {
        res.status(400).json({ error: 'Enter a search description or attach an image/audio file.' });
        return;
      }

      const ai = getAiClient();

      // 1. Compute / retrieve cached embeddings for every school
      const safeSchools = schools as SchoolRecord[];
      const uncached: Array<{ key: string; text: string }> = [];

      const schoolKeys = safeSchools.map((s) => {
        const text = schoolToEmbeddingText(s);
        const key = hashText(text);
        if (!embeddingCache.has(key)) {
          uncached.push({ key, text });
        }
        return key;
      });

      // Deduplicate uncached keys and embed in batches of 20
      const uniqueUncachedMap = new Map<string, string>();
      for (const item of uncached) {
        if (!uniqueUncachedMap.has(item.key)) {
          uniqueUncachedMap.set(item.key, item.text);
        }
      }
      const uniqueUncached = Array.from(uniqueUncachedMap.entries());

      for (let i = 0; i < uniqueUncached.length; i += 20) {
        const chunk = uniqueUncached.slice(i, i + 20);
        const embedRes = await ai.models.embedContent({
          model: 'gemini-embedding-2',
          contents: chunk.map(([, text]) => text),
        });

        const vectors = embedRes.embeddings ?? [];
        chunk.forEach(([key], idx) => {
          const vals = vectors[idx]?.values;
          if (vals && vals.length > 0) {
            embeddingCache.set(key, vals);
          }
        });
      }

      // 2. Embed query (text, image/audio, or both combined via averaged embedding)
      const queryContents: Array<string | { inlineData: { data: string; mimeType: string } }> = [];
      if (trimmedQuery) {
        queryContents.push(trimmedQuery);
      }
      if (hasMedia) {
        // Strip data URL prefix if client sent one
        const base64Clean = media.data.includes(',') ? media.data.split(',')[1] : media.data;
        queryContents.push({
          inlineData: {
            data: base64Clean,
            mimeType: media.mimeType,
          },
        });
      }

      const queryEmbedRes = await ai.models.embedContent({
        model: 'gemini-embedding-2',
        contents: queryContents,
      });

      const queryVectors = (queryEmbedRes.embeddings ?? [])
        .map((e) => e.values)
        .filter((v): v is number[] => Array.isArray(v) && v.length > 0);

      if (queryVectors.length === 0) {
        res.status(502).json({ error: 'Unable to compute query embedding. Please try again.' });
        return;
      }

      const queryVec = averageVectors(queryVectors);

      // 3. Rank schools by cosine similarity
      const matches = safeSchools
        .map((school, idx) => {
          const vec = embeddingCache.get(schoolKeys[idx]);
          const score = vec ? cosineSimilarity(queryVec, vec) : 0;
          return { id: school.id, score };
        })
        .sort((a, b) => b.score - a.score)
        .slice(0, Math.min(Number(topK) || 50, safeSchools.length));

      res.json({ matches });
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  // Mount Vite middleware in dev or static build in production
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Lusaka Schools server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
