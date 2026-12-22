/**
 * Structured Multi-Level List Utility for Risk Register MHKN
 * Supports:
 * - Ordered lists with auto-numbering & nested sub-levels:
 *     level 0: 1. 2. 3.
 *     level 1: a. b. c.
 *     level 2: i. ii. iii.
 *     level 3+: 1. 2. 3. (cycles cleanly)
 * - Unordered bullet lists:
 *     level 0: •
 *     level 1: ◦
 *     level 2: ▪
 *
 * Stored as plain, XSS-safe, human-readable text lines using 2 spaces per indent level
 * so it stays fully readable in Firestore, Google Sheets, Excel (.xlsx), PDF (.pdf), and search.
 */

export type ListKind = 'ordered' | 'bullet' | 'plain';

export interface ParsedListLine {
  kind: ListKind;
  level: number; // 0, 1, 2, 3
  text: string;
  marker: string; // computed marker e.g. "1.", "a.", "i.", "•"
}

export interface ListTreeNode {
  kind: 'ordered' | 'bullet';
  level: number;
  text: string;
  marker: string;
  children: ListTreeNode[];
}

const ORDERED_PREFIX_RE = /^(?:\d+|[a-z]|[ivxlcdm]+)[.)]\s+/i;
const BULLET_PREFIX_RE = /^[•◦▪\-*–]\s+/;

export function toRoman(num: number): string {
  const table: [number, string][] = [
    [100, 'c'],
    [90, 'xc'],
    [50, 'l'],
    [40, 'xl'],
    [10, 'x'],
    [9, 'ix'],
    [5, 'v'],
    [4, 'iv'],
    [1, 'i'],
  ];
  let n = Math.max(1, num);
  let out = '';
  for (const [val, sym] of table) {
    while (n >= val) {
      out += sym;
      n -= val;
    }
  }
  return out;
}

export function toAlpha(num: number): string {
  let n = Math.max(1, num);
  let out = '';
  while (n > 0) {
    n -= 1;
    out = String.fromCharCode(97 + (n % 26)) + out;
    n = Math.floor(n / 26);
  }
  return out;
}

export function getMarkerForLevel(kind: 'ordered' | 'bullet', level: number, index1Based: number): string {
  if (kind === 'bullet') {
    const cycle = ['•', '◦', '▪'];
    return cycle[level % cycle.length];
  }
  const mod = level % 3;
  if (mod === 0) return `${index1Based}.`;
  if (mod === 1) return `${toAlpha(index1Based)}.`;
  return `${toRoman(index1Based)}.`;
}

export function getListStyleForLevel(kind: 'ordered' | 'bullet', level: number): 'decimal' | 'lower-alpha' | 'lower-roman' | 'disc' | 'circle' | 'square' {
  if (kind === 'bullet') {
    const cycle: ('disc' | 'circle' | 'square')[] = ['disc', 'circle', 'square'];
    return cycle[level % cycle.length];
  }
  const mod = level % 3;
  if (mod === 0) return 'decimal';
  if (mod === 1) return 'lower-alpha';
  return 'lower-roman';
}

export function detectLine(raw: string): { kind: ListKind; level: number; text: string } {
  // Normalize tabs to 2 spaces
  const expanded = raw.replace(/\t/g, '  ');
  const leadingSpaces = expanded.match(/^ */)?.[0].length ?? 0;
  const level = Math.min(3, Math.floor(leadingSpaces / 2));
  const trimmed = expanded.trimStart();

  // Check bullet first (handles "- ", "• ", "◦ ", "▪ ", "* ")
  if (BULLET_PREFIX_RE.test(trimmed)) {
    return {
      kind: 'bullet',
      level,
      text: trimmed.replace(BULLET_PREFIX_RE, ''),
    };
  }

  // Check ordered (handles "1. ", "a. ", "i. ", "2) ")
  const orderedMatch = trimmed.match(ORDERED_PREFIX_RE);
  if (orderedMatch) {
    // Infer level hint if no leading spaces were typed manually
    let inferredLevel = level;
    if (leadingSpaces === 0) {
      const token = orderedMatch[0].trim().replace(/[.)]$/, '');
      if (/^[ivx]+$/i.test(token) && token.length >= 2) {
        inferredLevel = 2;
      } else if (/^[a-z]$/i.test(token) && token.toLowerCase() !== 'i') {
        inferredLevel = 1;
      }
    }
    return {
      kind: 'ordered',
      level: inferredLevel,
      text: trimmed.slice(orderedMatch[0].length),
    };
  }

  return {
    kind: 'plain',
    level,
    text: trimmed,
  };
}

/**
 * Re-computes accurate sequential markers across all lines so indentation changes
 * (Tab / Shift+Tab / Enter) always produce clean consistent 1. / a. / i. numbering.
 */
export function renumberLines(lines: string[]): string[] {
  const counters = [0, 0, 0, 0];
  const prevKinds: (ListKind | null)[] = [null, null, null, null];

  return lines.map((raw) => {
    const parsed = detectLine(raw);
    if (parsed.kind === 'plain') {
      // Plain blank line resets counters only if truly empty
      if (parsed.text.trim() === '') {
        counters[0] = 0;
        counters[1] = 0;
        counters[2] = 0;
        counters[3] = 0;
        prevKinds.fill(null);
      }
      return raw.replace(/\t/g, '  ');
    }

    const lvl = parsed.level;
    // Reset deeper counters whenever a parent or sibling is processed
    for (let d = lvl + 1; d < counters.length; d++) {
      counters[d] = 0;
      prevKinds[d] = null;
    }

    if (prevKinds[lvl] !== parsed.kind) {
      counters[lvl] = 0;
    }
    counters[lvl] += 1;
    prevKinds[lvl] = parsed.kind;

    const indent = '  '.repeat(lvl);
    const marker = getMarkerForLevel(parsed.kind, lvl, counters[lvl]);
    return `${indent}${marker} ${parsed.text}`;
  });
}

export function parseStructuredText(input: string | string[]): ParsedListLine[] {
  const rawLines = Array.isArray(input)
    ? input
    : input.replace(/\r\n/g, '\n').split('\n');

  const counters = [0, 0, 0, 0];
  const prevKinds: (ListKind | null)[] = [null, null, null, null];
  const out: ParsedListLine[] = [];

  for (const raw of rawLines) {
    if (!raw.trim()) continue;
    const parsed = detectLine(raw);
    if (parsed.kind === 'plain') {
      out.push({ kind: 'plain', level: 0, text: parsed.text, marker: '' });
      continue;
    }

    const lvl = parsed.level;
    for (let d = lvl + 1; d < counters.length; d++) {
      counters[d] = 0;
      prevKinds[d] = null;
    }
    if (prevKinds[lvl] !== parsed.kind) {
      counters[lvl] = 0;
    }
    counters[lvl] += 1;
    prevKinds[lvl] = parsed.kind;

    out.push({
      kind: parsed.kind,
      level: lvl,
      text: parsed.text,
      marker: getMarkerForLevel(parsed.kind, lvl, counters[lvl]),
    });
  }

  return out;
}

/**
 * Checks whether an array of strings represents legacy flat items (no explicit markers)
 * so legacy Impact & Mitigation arrays still display cleanly as numbered 1., 2., 3. lists!
 */
export function hasExplicitListMarkers(items: string[]): boolean {
  return items.some((line) => {
    const parsed = detectLine(line);
    return parsed.kind !== 'plain';
  });
}

export function toDisplayPlainText(input: string | string[]): string {
  const lines = Array.isArray(input)
    ? input
    : input.replace(/\r\n/g, '\n').split('\n');

  if (Array.isArray(input) && lines.length > 0 && !hasExplicitListMarkers(lines)) {
    return lines
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l, i) => `${i + 1}. ${l}`)
      .join('\n');
  }

  return renumberLines(lines)
    .filter((l) => l.trim().length > 0)
    .join('\n');
}

export function serializeArrayToEditor(items: string[]): string {
  if (!items || items.length === 0) return '';
  if (hasExplicitListMarkers(items)) {
    return renumberLines(items).join('\n');
  }
  // Keep legacy items crisp as numbered list lines in the editor
  return items
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line, i) => `${i + 1}. ${line}`)
    .join('\n');
}

export function parseEditorToArray(raw: string, maxItems: number, maxLen: number): string[] {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const renumbered = renumberLines(lines);
  return renumbered
    .map((line) => line.replace(/\s+$/g, '').slice(0, maxLen))
    .filter((line) => {
      const parsed = detectLine(line);
      return parsed.text.trim().length > 0;
    })
    .slice(0, maxItems);
}

/**
 * Strips list formatting tokens for clean search indexing.
 */
export function stripFormattingForSearch(input: string | string[]): string {
  const lines = Array.isArray(input) ? input : input.split('\n');
  return lines.map((l) => detectLine(l).text).join(' ');
}
