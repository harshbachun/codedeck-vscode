// Where generated code and Insert Line text go, and with what indentation.
// Pure functions: the extension applies the plan, tests check it without VS Code.

export interface IndentStyle { insertSpaces: boolean; tabSize: number }

export function indentUnit(style: IndentStyle): string {
  return style.insertSpaces ? ' '.repeat(Math.max(1, Math.min(8, style.tabSize))) : '\t';
}

export function leadingWhitespace(line: string): string {
  return /^[ \t]*/.exec(line)![0];
}

/** Remove a trailing `#` comment, ignoring `#` inside simple '...' or "..." strings. */
export function stripComment(line: string): string {
  let quote: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      if (c === '\\') { i++; continue; }
      if (c === quote) quote = null;
    } else if (c === '"' || c === "'") {
      quote = c;
    } else if (c === '#') {
      return line.slice(0, i);
    }
  }
  return line;
}

/** True if the line opens an indented block (`if x:`, `def f():`, `else:` ...). */
export function opensBlock(line: string): boolean {
  return stripComment(line).trimEnd().endsWith(':');
}

export interface InsertionPlan {
  /**
   * replaceLine: the cursor line is blank; replace its whole content.
   * newLineBelow: the cursor line has code; insert a new line after it.
   */
  mode: 'replaceLine' | 'newLineBelow';
  /** Zero-based line the plan refers to (the cursor line). */
  line: number;
  /** Indentation for the first inserted line. */
  baseIndent: string;
}

/**
 * Planning-doc rule 3.3:
 * - blank cursor line: replace it; keep its own indentation, or derive it from the previous
 *   non-blank line (+1 level if that line ends with `:`).
 * - code on the cursor line: new line below, same indentation (+1 level if it ends with `:`).
 */
export function planInsertion(lines: readonly string[], cursorLine: number, style: IndentStyle): InsertionPlan {
  if (cursorLine < 0 || cursorLine >= Math.max(1, lines.length)) {
    throw new RangeError(`cursorLine ${cursorLine} is outside the document`);
  }
  const unit = indentUnit(style);
  const current = lines[cursorLine] ?? '';
  if (current.trim() === '') {
    const own = leadingWhitespace(current);
    if (own !== '') return { mode: 'replaceLine', line: cursorLine, baseIndent: own };
    for (let i = cursorLine - 1; i >= 0; i--) {
      const prev = lines[i];
      if (prev.trim() === '') continue;
      const base = leadingWhitespace(prev) + (opensBlock(prev) ? unit : '');
      return { mode: 'replaceLine', line: cursorLine, baseIndent: base };
    }
    return { mode: 'replaceLine', line: cursorLine, baseIndent: '' };
  }
  return {
    mode: 'newLineBelow',
    line: cursorLine,
    baseIndent: leadingWhitespace(current) + (opensBlock(current) ? unit : ''),
  };
}

/** Insert Line accepts one line; leading whitespace is dropped (indentation is computed). */
export function normaliseInsertLineText(text: string): string {
  return text.replace(/^[ \t]+/, '').replace(/[ \t]+$/, '');
}
