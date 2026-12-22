import React, { useMemo } from 'react';
import {
  ParsedListLine,
  detectLine,
  hasExplicitListMarkers,
  parseStructuredText,
} from '../../utils/richList';

interface RichListRendererProps {
  value: string | string[];
  /**
   * When true and input is a legacy string[] without explicit markers,
   * automatically displays as a clean 1. 2. 3. numbered list.
   */
  defaultNumberedArray?: boolean;
  className?: string;
}

const INDENT_CLASSES = ['pl-0', 'pl-5', 'pl-10', 'pl-14'];

/**
 * Safe, declarative React renderer for structured multi-level text
 * (1. -> a. -> i. and bullet lists • -> ◦ -> ▪). Never uses dangerouslySetInnerHTML.
 */
export const RichListRenderer: React.FC<RichListRendererProps> = ({
  value,
  defaultNumberedArray = false,
  className = '',
}) => {
  const parsedLines = useMemo<ParsedListLine[]>(() => {
    if (Array.isArray(value)) {
      const clean = value.filter((l) => l.trim().length > 0);
      if (clean.length === 0) return [];
      if (defaultNumberedArray && !hasExplicitListMarkers(clean)) {
        return clean.map((text, idx) => ({
          kind: 'ordered',
          level: 0,
          text: detectLine(text).text,
          marker: `${idx + 1}.`,
        }));
      }
      return parseStructuredText(clean);
    }
    if (!value || !value.trim()) return [];
    return parseStructuredText(value);
  }, [value, defaultNumberedArray]);

  if (parsedLines.length === 0) {
    return <span className="text-slate-400">—</span>;
  }

  // If it's a single plain line with no list formatting, render directly
  if (parsedLines.length === 1 && parsedLines[0].kind === 'plain') {
    return <span className={className}>{parsedLines[0].text}</span>;
  }

  return (
    <div className={`space-y-0.5 leading-relaxed ${className}`}>
      {parsedLines.map((line, idx) => {
        if (line.kind === 'plain') {
          return (
            <div key={idx} className="whitespace-pre-wrap">
              {line.text}
            </div>
          );
        }

        const indentClass = INDENT_CLASSES[Math.min(line.level, INDENT_CLASSES.length - 1)];
        return (
          <div key={idx} className={`flex items-start gap-1.5 ${indentClass}`}>
            <span
              className={`shrink-0 font-semibold select-none ${
                line.kind === 'bullet'
                  ? 'text-[#00529B] w-3 text-center'
                  : 'text-[#00529B] font-mono text-[11px] min-w-[1.25rem] pt-[1px]'
              }`}
            >
              {line.marker}
            </span>
            <span className="min-w-0 break-words whitespace-pre-wrap">{line.text}</span>
          </div>
        );
      })}
    </div>
  );
};
