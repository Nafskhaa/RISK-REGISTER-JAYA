import React, { useRef, useState } from 'react';
import { ListOrdered, List, Indent, Outdent, Eraser, Eye, EyeOff } from 'lucide-react';
import { detectLine, getMarkerForLevel, renumberLines } from '../../utils/richList';
import { RichListRenderer } from './RichListRenderer';

interface RichListEditorProps {
  id?: string;
  value: string;
  onChange: (nextValue: string) => void;
  placeholder?: string;
  rows?: number;
  maxLength?: number;
  ariaLabel?: string;
}

/**
 * Returns the [startLineIdx, endLineIdx] covering the user's current selection/caret.
 */
function getSelectedLineRange(text: string, selStart: number, selEnd: number): [number, number] {
  const beforeStart = text.slice(0, selStart);
  const startLine = beforeStart.split('\n').length - 1;
  const endOffset = selEnd > selStart && text[selEnd - 1] === '\n' ? selEnd - 1 : selEnd;
  const endLine = text.slice(0, endOffset).split('\n').length - 1;
  return [startLine, Math.max(startLine, endLine)];
}

/**
 * Structured multi-level list editor supporting:
 * - Numbered lists (1., a., i.)
 * - Bullet lists (•, ◦, ▪)
 * - Tab to indent (1. -> a. -> i.)
 * - Shift+Tab to outdent (i. -> a. -> 1.)
 * - Enter to auto-continue list numbering/bullets (or exit on empty line)
 * - Persistent plain-text outline storage saved directly to Firestore
 */
export const RichListEditor: React.FC<RichListEditorProps> = ({
  id,
  value,
  onChange,
  placeholder,
  rows = 3,
  maxLength = 2500,
  ariaLabel,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [showPreview, setShowPreview] = useState(false);

  const applyLineTransform = (
    transform: (lines: string[], startLine: number, endLine: number) => {
      nextLines: string[];
      caretOffsetDelta?: number;
      nextCaretPos?: number;
    }
  ) => {
    const el = textareaRef.current;
    const raw = value.replace(/\r\n/g, '\n');
    const lines = raw.split('\n');
    const selStart = el ? el.selectionStart : raw.length;
    const selEnd = el ? el.selectionEnd : raw.length;
    const [startLine, endLine] = getSelectedLineRange(raw, selStart, selEnd);

    const { nextLines, caretOffsetDelta, nextCaretPos } = transform(lines, startLine, endLine);
    const joined = nextLines.join('\n').slice(0, maxLength);
    onChange(joined);

    window.requestAnimationFrame(() => {
      const target = textareaRef.current;
      if (!target) return;
      target.focus();
      if (typeof nextCaretPos === 'number') {
        const clamped = Math.min(joined.length, Math.max(0, nextCaretPos));
        target.setSelectionRange(clamped, clamped);
      } else if (typeof caretOffsetDelta === 'number') {
        const clamped = Math.min(joined.length, Math.max(0, selStart + caretOffsetDelta));
        target.setSelectionRange(clamped, clamped);
      }
    });
  };

  const handleToggleList = (kind: 'ordered' | 'bullet') => {
    applyLineTransform((lines, startLine, endLine) => {
      const allSameKind = lines
        .slice(startLine, endLine + 1)
        .every((l) => detectLine(l).kind === kind);

      const updated = lines.map((line, idx) => {
        if (idx < startLine || idx > endLine) return line;
        const parsed = detectLine(line);
        if (allSameKind) {
          return parsed.text;
        }
        const indent = '  '.repeat(parsed.level);
        const marker = getMarkerForLevel(kind, parsed.level, 1);
        return `${indent}${marker} ${parsed.text}`;
      });

      const renumbered = renumberLines(updated);
      const nextText = renumbered.join('\n');
      const endOfRange = renumbered.slice(0, endLine + 1).join('\n').length;
      return {
        nextLines: renumbered,
        nextCaretPos: Math.min(nextText.length, endOfRange),
      };
    });
  };

  const handleIndent = () => {
    applyLineTransform((lines, startLine, endLine) => {
      const updated = lines.map((line, idx) => {
        if (idx < startLine || idx > endLine) return line;
        const parsed = detectLine(line);
        const nextLevel = Math.min(3, parsed.level + 1);
        const effectiveKind = parsed.kind === 'plain' ? 'ordered' : parsed.kind;
        const indent = '  '.repeat(nextLevel);
        const marker = getMarkerForLevel(effectiveKind, nextLevel, 1);
        return `${indent}${marker} ${parsed.text}`;
      });

      const renumbered = renumberLines(updated);
      const endOfRange = renumbered.slice(0, endLine + 1).join('\n').length;
      return {
        nextLines: renumbered,
        nextCaretPos: endOfRange,
      };
    });
  };

  const handleOutdent = () => {
    applyLineTransform((lines, startLine, endLine) => {
      const updated = lines.map((line, idx) => {
        if (idx < startLine || idx > endLine) return line;
        const parsed = detectLine(line);
        if (parsed.level === 0) {
          return parsed.kind === 'plain' ? parsed.text : line;
        }
        const nextLevel = Math.max(0, parsed.level - 1);
        const effectiveKind = parsed.kind === 'plain' ? 'ordered' : parsed.kind;
        const indent = '  '.repeat(nextLevel);
        const marker = getMarkerForLevel(effectiveKind, nextLevel, 1);
        return `${indent}${marker} ${parsed.text}`;
      });

      const renumbered = renumberLines(updated);
      const endOfRange = renumbered.slice(0, endLine + 1).join('\n').length;
      return {
        nextLines: renumbered,
        nextCaretPos: endOfRange,
      };
    });
  };

  const handleClearFormatting = () => {
    applyLineTransform((lines, startLine, endLine) => {
      const updated = lines.map((line, idx) => {
        if (idx < startLine || idx > endLine) return line;
        return detectLine(line).text;
      });
      const renumbered = renumberLines(updated);
      return {
        nextLines: renumbered,
        nextCaretPos: renumbered.slice(0, endLine + 1).join('\n').length,
      };
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      if (e.shiftKey) {
        handleOutdent();
      } else {
        handleIndent();
      }
      return;
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      const el = e.currentTarget;
      const selStart = el.selectionStart;
      const selEnd = el.selectionEnd;
      if (selStart !== selEnd) return;

      const raw = value.replace(/\r\n/g, '\n');
      const before = raw.slice(0, selStart);
      const after = raw.slice(selStart);
      const linesBefore = before.split('\n');
      const currentLine = linesBefore[linesBefore.length - 1] ?? '';
      const afterLineEndIdx = after.indexOf('\n');
      const currentLineRest = afterLineEndIdx === -1 ? after : after.slice(0, afterLineEndIdx);
      const fullCurrentLine = currentLine + currentLineRest;

      const parsed = detectLine(fullCurrentLine);
      if (parsed.kind === 'plain') return;

      e.preventDefault();
      const linesAfter = afterLineEndIdx === -1 ? [] : after.slice(afterLineEndIdx + 1).split('\n');

      // Empty list item: Enter exits the list (or outdents one level)
      if (parsed.text.trim() === '' && currentLineRest.trim() === '') {
        if (parsed.level > 0) {
          handleOutdent();
          return;
        }
        linesBefore[linesBefore.length - 1] = '';
        const nextLines = renumberLines([...linesBefore, ...linesAfter]);
        const nextText = nextLines.join('\n');
        const nextPos = linesBefore.join('\n').length;
        onChange(nextText);
        window.requestAnimationFrame(() => {
          textareaRef.current?.setSelectionRange(nextPos, nextPos);
        });
        return;
      }

      // Split line and auto-insert next marker at the same indent level
      const indent = '  '.repeat(parsed.level);
      const tempMarker = getMarkerForLevel(parsed.kind, parsed.level, 1);
      const nextLineHead = `${indent}${tempMarker} ${currentLineRest.trimStart()}`;
      const newBeforeLines = [...linesBefore.slice(0, -1), currentLine];
      const allLines = [...newBeforeLines, nextLineHead, ...linesAfter];
      const renumbered = renumberLines(allLines);
      const nextText = renumbered.join('\n').slice(0, maxLength);

      // Place caret right after the generated marker of the newly inserted line
      const prefixLength = renumbered.slice(0, newBeforeLines.length).join('\n').length + 1;
      const insertedLine = renumbered[newBeforeLines.length] ?? '';
      const markerMatch = insertedLine.match(/^\s*(?:(?:\d+|[a-z]|[ivxlcdm]+)[.)]|[•◦▪])\s+/i);
      const caretOffset = prefixLength + (markerMatch ? markerMatch[0].length : 0);

      onChange(nextText);
      window.requestAnimationFrame(() => {
        const clamped = Math.min(nextText.length, Math.max(0, caretOffset));
        textareaRef.current?.setSelectionRange(clamped, clamped);
      });
    }
  };

  const hasContent = value.trim().length > 0;

  return (
    <div className="rounded-xl border border-slate-300 bg-white overflow-hidden focus-within:border-[#00529B] focus-within:ring-2 focus-within:ring-[#00529B]/10 transition-all">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border-b border-slate-200 px-2.5 py-1.5">
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => handleToggleList('ordered')}
            title="Numbered List (1., a., i.)"
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-white hover:text-[#00529B] hover:shadow-xs transition-all"
          >
            <ListOrdered className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">1. a. i.</span>
          </button>

          <button
            type="button"
            onClick={() => handleToggleList('bullet')}
            title="Bullet List (•, ◦, ▪)"
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-white hover:text-[#00529B] hover:shadow-xs transition-all"
          >
            <List className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Bullet</span>
          </button>

          <div className="h-4 w-px bg-slate-200 mx-0.5" aria-hidden="true" />

          <button
            type="button"
            onClick={handleIndent}
            title="Sub-level / Indent (Tab)"
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-white hover:text-[#00529B] hover:shadow-xs transition-all"
          >
            <Indent className="h-3.5 w-3.5" />
            <span className="hidden md:inline">Tab</span>
          </button>

          <button
            type="button"
            onClick={handleOutdent}
            title="Kembali level sebelumnya (Shift+Tab)"
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-white hover:text-[#00529B] hover:shadow-xs transition-all"
          >
            <Outdent className="h-3.5 w-3.5" />
            <span className="hidden md:inline">Shift+Tab</span>
          </button>

          <button
            type="button"
            onClick={handleClearFormatting}
            title="Hapus format list pada baris terpilih"
            className="inline-flex items-center rounded-md p-1 text-slate-500 hover:bg-white hover:text-red-600 hover:shadow-xs transition-all"
          >
            <Eraser className="h-3.5 w-3.5" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => setShowPreview((p) => !p)}
          className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition-all ${
            showPreview
              ? 'bg-[#00529B]/10 text-[#00529B]'
              : 'text-slate-500 hover:bg-white hover:text-slate-800'
          }`}
        >
          {showPreview ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
          <span>{showPreview ? 'Tutup Pratinjau' : 'Pratinjau'}</span>
        </button>
      </div>

      {/* Editor Area */}
      <textarea
        ref={textareaRef}
        id={id}
        rows={rows}
        value={value}
        maxLength={maxLength}
        aria-label={ariaLabel}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        className="w-full px-3 py-2 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none font-mono leading-relaxed resize-y"
      />

      {/* Optional Live Preview */}
      {showPreview && (
        <div className="border-t border-slate-200 bg-sky-50/40 px-3 py-2.5 text-xs text-slate-800">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#00529B] mb-1">
            Pratinjau Tampilan Tersimpan
          </div>
          {hasContent ? (
            <RichListRenderer value={value} />
          ) : (
            <span className="text-slate-400 italic">Belum ada teks...</span>
          )}
        </div>
      )}

      {/* Subtle hint */}
      <div className="flex items-center justify-between gap-2 px-3 py-1 bg-slate-50/70 border-t border-slate-100 text-[10px] text-slate-400">
        <span>Enter: baris baru · Tab: sub-level (1. → a. → i.) · Shift+Tab: kembali</span>
        <span className="font-mono tabular-nums">
          {value.length}/{maxLength}
        </span>
      </div>
    </div>
  );
};
