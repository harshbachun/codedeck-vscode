// Python 3 language facts used by validation. ASCII identifiers only, matching the
// ICDT1201Y naming rules (Week_9 p7, Week3 p14).

export const PYTHON_KEYWORDS: ReadonlySet<string> = new Set([
  'False', 'None', 'True', 'and', 'as', 'assert', 'async', 'await', 'break', 'class',
  'continue', 'def', 'del', 'elif', 'else', 'except', 'finally', 'for', 'from', 'global',
  'if', 'import', 'in', 'is', 'lambda', 'nonlocal', 'not', 'or', 'pass', 'raise',
  'return', 'try', 'while', 'with', 'yield',
]);

export const PYTHON_BUILTINS: ReadonlySet<string> = new Set([
  'abs', 'all', 'any', 'ascii', 'bin', 'bool', 'breakpoint', 'bytearray', 'bytes', 'callable',
  'chr', 'classmethod', 'compile', 'complex', 'delattr', 'dict', 'dir', 'divmod', 'enumerate',
  'eval', 'exec', 'exit', 'filter', 'float', 'format', 'frozenset', 'getattr', 'globals',
  'hasattr', 'hash', 'help', 'hex', 'id', 'input', 'int', 'isinstance', 'issubclass', 'iter',
  'len', 'list', 'locals', 'map', 'max', 'memoryview', 'min', 'next', 'object', 'oct', 'open',
  'ord', 'pow', 'print', 'property', 'quit', 'range', 'repr', 'reversed', 'round', 'set',
  'setattr', 'slice', 'sorted', 'staticmethod', 'str', 'sum', 'super', 'tuple', 'type', 'vars',
  'zip',
]);

export const IDENTIFIER_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

export interface Issue {
  field: string;
  severity: 'error' | 'warning';
  message: string;
}

/** Validate a Python identifier (function, parameter or variable name). */
export function checkIdentifier(name: string, field: string, what: string): Issue[] {
  const issues: Issue[] = [];
  if (name.length === 0) {
    issues.push({ field, severity: 'error', message: `Enter a ${what}.` });
    return issues;
  }
  if (name.length > 64) {
    issues.push({ field, severity: 'error', message: `The ${what} is longer than 64 characters.` });
    return issues;
  }
  if (!IDENTIFIER_RE.test(name)) {
    const message = /^[0-9]/.test(name)
      ? `Names must start with a letter or underscore.`
      : `Use only letters, digits and underscores (no spaces).`;
    issues.push({ field, severity: 'error', message });
    return issues;
  }
  if (PYTHON_KEYWORDS.has(name)) {
    issues.push({ field, severity: 'error', message: `"${name}" is a Python keyword and cannot be used as a ${what}.` });
    return issues;
  }
  if (PYTHON_BUILTINS.has(name)) {
    issues.push({ field, severity: 'warning', message: `"${name}" hides Python's built-in ${name}() in this scope.` });
  }
  return issues;
}

// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u0008\u000a-\u001f\u007f]/;

export interface ExpressionRules {
  required: boolean;
  /** Reject a trailing colon (conditions: the colon is generated). */
  noTrailingColon?: boolean;
  maxLength?: number;
}

/** Validate a single-line expression typed by the user (condition, default value, bound). */
export function checkExpression(text: string, field: string, label: string, rules: ExpressionRules): Issue[] {
  const max = rules.maxLength ?? 200;
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return rules.required ? [{ field, severity: 'error', message: `Enter the ${label}.` }] : [];
  }
  if (/[\r\n]/.test(text)) return [{ field, severity: 'error', message: `The ${label} must be on one line.` }];
  if (CONTROL_RE.test(text)) return [{ field, severity: 'error', message: `The ${label} contains a control character.` }];
  if (text.length > max) return [{ field, severity: 'error', message: `The ${label} is longer than ${max} characters.` }];
  if (rules.noTrailingColon && trimmed.endsWith(':')) {
    return [{ field, severity: 'error', message: `Leave out the trailing colon; it is added for you.` }];
  }
  return [];
}

/** Validate free text that becomes the content of a Python string literal. */
export function checkStringText(text: string, field: string, label: string, max = 200): Issue[] {
  if (/[\r\n]/.test(text)) return [{ field, severity: 'error', message: `The ${label} must be on one line.` }];
  if (CONTROL_RE.test(text)) return [{ field, severity: 'error', message: `The ${label} contains a control character.` }];
  if (text.length > max) return [{ field, severity: 'error', message: `The ${label} is longer than ${max} characters.` }];
  return [];
}

/** Escape text for use inside a double-quoted Python string literal. */
export function pythonStringContent(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}
