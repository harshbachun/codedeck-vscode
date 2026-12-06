// Code generators for the ICDT1201Y Semester 1 constructs approved in the planning doc.
// Every generator is pure data -> template; the extension renders the snippet it inserts and
// the dashboard renders the preview from the SAME template, so they cannot disagree.

import { checkExpression, checkIdentifier, checkStringText, Issue, pythonStringContent } from './python';

export type GeneratorKind =
  | 'function' | 'if' | 'ifElse' | 'ifElifElse' | 'while'
  | 'forRange' | 'forEach' | 'input' | 'print' | 'quick';

export const GENERATOR_KINDS: readonly GeneratorKind[] = [
  'function', 'if', 'ifElse', 'ifElifElse', 'while', 'forRange', 'forEach', 'input', 'print', 'quick',
];

export interface FunctionParam { name: string; default?: string }
export type InputValueType = 'str' | 'int' | 'float';
export type QuickStatement = 'return' | 'break' | 'continue' | 'comment';

export type GeneratorParams =
  | { kind: 'function'; name: string; params: FunctionParam[] }
  | { kind: 'if'; condition: string }
  | { kind: 'ifElse'; condition: string }
  | { kind: 'ifElifElse'; conditions: string[]; includeElse: boolean }
  | { kind: 'while'; condition: string }
  | { kind: 'forRange'; variable: string; start?: string; stop: string }
  | { kind: 'forEach'; variable: string; sequence: string }
  | { kind: 'input'; variable: string; prompt: string; valueType: InputValueType }
  | { kind: 'print'; message: string; fString: boolean }
  | { kind: 'quick'; statement: QuickStatement };

export interface GeneratorInfo {
  kind: GeneratorKind;
  label: string;
  group: 'structures' | 'statements';
  topic: string;
  /** Lecture evidence from the planning doc (PDF + page). */
  evidence: string;
}

export const GENERATORS: readonly GeneratorInfo[] = [
  { kind: 'function', label: 'Create Function', group: 'structures', topic: 'Functions', evidence: 'Week_9_Functions and Modular Programming.pdf p6, p10, p12-p16' },
  { kind: 'if', label: 'If', group: 'structures', topic: 'Decisions', evidence: 'Week_4part_1.pdf p22-p23' },
  { kind: 'ifElse', label: 'If / Else', group: 'structures', topic: 'Decisions', evidence: 'Week_4part_1.pdf p29-p33' },
  { kind: 'ifElifElse', label: 'If / Elif / Else', group: 'structures', topic: 'Decisions', evidence: 'Week_4part_1.pdf p35-p42' },
  { kind: 'while', label: 'While Loop', group: 'structures', topic: 'Iteration', evidence: 'Week 5_while_loop.pdf p6-p11' },
  { kind: 'forRange', label: 'For Range', group: 'structures', topic: 'Iteration', evidence: 'Lecture Week 6 (For Loop).pdf p9, p15' },
  { kind: 'forEach', label: 'For Each', group: 'structures', topic: 'Iteration, Lists', evidence: 'Lecture Week 6 (For Loop).pdf p13-p14; Week7_Lists.pdf p51' },
  { kind: 'input', label: 'Input', group: 'statements', topic: 'Input and output', evidence: 'Week_4part_1.pdf p10, p33; Week 5_while_loop.pdf p24' },
  { kind: 'print', label: 'Print', group: 'statements', topic: 'Input and output', evidence: 'Week_4part_1.pdf p23; ICDT1201YWeek3.pptx.pdf p19' },
  { kind: 'quick', label: 'Quick statements', group: 'statements', topic: 'Functions, loops, basics', evidence: 'Week_9 p18-p20; Lecture Week 6 p19-p26; Week3 p11' },
];

/** A template segment: literal text, or a snippet tab stop (0 = final cursor). */
export type Segment = string | { stop: number };
export interface TemplateLine { level: number; parts: Segment[] }

export interface ValidationResult {
  ok: boolean;
  errors: Issue[];
  warnings: Issue[];
}

function result(issues: Issue[]): ValidationResult {
  const errors = issues.filter((i) => i.severity === 'error');
  const warnings = issues.filter((i) => i.severity === 'warning');
  return { ok: errors.length === 0, errors, warnings };
}

const condition = (text: string, field = 'condition') =>
  checkExpression(text, field, 'condition', { required: true, noTrailingColon: true });

/** Semantic validation. Call only on structurally valid params (see protocol.parseGeneratorParams). */
export function validateGenerator(p: GeneratorParams): ValidationResult {
  const issues: Issue[] = [];
  switch (p.kind) {
    case 'function': {
      issues.push(...checkIdentifier(p.name, 'name', 'function name'));
      if (p.params.length > 12) issues.push({ field: 'params', severity: 'error', message: 'Use at most 12 parameters.' });
      const seen = new Set<string>();
      let sawDefault = false;
      p.params.forEach((param, i) => {
        const field = `params.${i}.name`;
        issues.push(...checkIdentifier(param.name, field, 'parameter name'));
        if (seen.has(param.name)) {
          issues.push({ field, severity: 'error', message: `Parameter "${param.name}" appears more than once.` });
        }
        seen.add(param.name);
        const hasDefault = param.default !== undefined && param.default.trim() !== '';
        if (hasDefault) {
          sawDefault = true;
          issues.push(...checkExpression(param.default!, `params.${i}.default`, 'default value', { required: true }));
        } else if (sawDefault) {
          issues.push({
            field,
            severity: 'error',
            message: 'Parameters without a default must come before parameters with a default (Week 9, p15).',
          });
        }
      });
      if (p.name === p.params.find((x) => x.name === p.name)?.name && p.name !== '') {
        issues.push({ field: 'name', severity: 'warning', message: 'A parameter has the same name as the function.' });
      }
      break;
    }
    case 'if':
    case 'ifElse':
    case 'while':
      issues.push(...condition(p.condition));
      break;
    case 'ifElifElse':
      if (p.conditions.length < 2 || p.conditions.length > 6) {
        issues.push({ field: 'conditions', severity: 'error', message: 'Use between 2 and 6 conditions.' });
      }
      p.conditions.forEach((c, i) => issues.push(...condition(c, `conditions.${i}`)));
      break;
    case 'forRange':
      issues.push(...checkIdentifier(p.variable, 'variable', 'loop variable'));
      issues.push(...checkExpression(p.start ?? '', 'start', 'start value', { required: false }));
      issues.push(...checkExpression(p.stop, 'stop', 'stop value', { required: true }));
      break;
    case 'forEach':
      issues.push(...checkIdentifier(p.variable, 'variable', 'loop variable'));
      issues.push(...checkExpression(p.sequence, 'sequence', 'list or string', { required: true, noTrailingColon: true }));
      break;
    case 'input':
      issues.push(...checkIdentifier(p.variable, 'variable', 'variable name'));
      issues.push(...checkStringText(p.prompt, 'prompt', 'prompt'));
      break;
    case 'print':
      issues.push(...checkStringText(p.message, 'message', 'message'));
      break;
    case 'quick':
      break;
  }
  return result(issues);
}

const body = (stop: number): TemplateLine => ({ level: 1, parts: [{ stop }] });

/** Build the template for valid params. Throws if validation fails. */
export function buildTemplate(p: GeneratorParams): TemplateLine[] {
  const v = validateGenerator(p);
  if (!v.ok) throw new Error(`Invalid ${p.kind} parameters: ${v.errors.map((e) => e.message).join(' ')}`);
  switch (p.kind) {
    case 'function': {
      const params = p.params
        .map((x) => (x.default !== undefined && x.default.trim() !== '' ? `${x.name}=${x.default.trim()}` : x.name))
        .join(', ');
      return [{ level: 0, parts: [`def ${p.name}(${params}):`] }, body(0)];
    }
    case 'if':
      return [{ level: 0, parts: [`if ${p.condition.trim()}:`] }, body(0)];
    case 'ifElse':
      return [{ level: 0, parts: [`if ${p.condition.trim()}:`] }, body(1), { level: 0, parts: ['else:'] }, body(0)];
    case 'ifElifElse': {
      const lines: TemplateLine[] = [];
      const bodies = p.conditions.length + (p.includeElse ? 1 : 0);
      p.conditions.forEach((c, i) => {
        lines.push({ level: 0, parts: [`${i === 0 ? 'if' : 'elif'} ${c.trim()}:`] });
        lines.push(body(i + 1 === bodies ? 0 : i + 1));
      });
      if (p.includeElse) lines.push({ level: 0, parts: ['else:'] }, body(0));
      return lines;
    }
    case 'while':
      return [{ level: 0, parts: [`while ${p.condition.trim()}:`] }, body(0)];
    case 'forRange': {
      const start = (p.start ?? '').trim();
      const args = start === '' ? p.stop.trim() : `${start}, ${p.stop.trim()}`;
      return [{ level: 0, parts: [`for ${p.variable} in range(${args}):`] }, body(0)];
    }
    case 'forEach':
      return [{ level: 0, parts: [`for ${p.variable} in ${p.sequence.trim()}:`] }, body(0)];
    case 'input': {
      const call = `input(${p.prompt === '' ? '' : `"${pythonStringContent(p.prompt)}"`})`;
      const value = p.valueType === 'str' ? call : `${p.valueType}(${call})`;
      return [{ level: 0, parts: [`${p.variable} = ${value}`, { stop: 0 }] }];
    }
    case 'print': {
      const arg = p.message === '' ? '' : `${p.fString ? 'f' : ''}"${pythonStringContent(p.message)}"`;
      return [{ level: 0, parts: [`print(${arg})`, { stop: 0 }] }];
    }
    case 'quick': {
      const text = { return: 'return ', break: 'break', continue: 'continue', comment: '# ' }[p.statement];
      return [{ level: 0, parts: [text, { stop: 0 }] }];
    }
  }
}

/** Escape literal text for a VS Code SnippetString: `\`, `$` and `}`. */
export function escapeSnippetText(text: string): string {
  return text.replace(/[\\$}]/g, (c) => `\\${c}`);
}

function lineIndent(baseIndent: string, unit: string, level: number): string {
  return baseIndent + unit.repeat(level);
}

/**
 * Render the snippet text the extension inserts with keepWhitespace: true.
 * Indentation is fully computed here (baseIndent + level * unit), so VS Code must not re-indent.
 */
export function renderSnippet(lines: TemplateLine[], baseIndent: string, unit: string): string {
  return lines
    .map((l) => lineIndent(baseIndent, unit, l.level) + l.parts
      .map((s) => (typeof s === 'string' ? escapeSnippetText(s) : `$${s.stop}`))
      .join(''))
    .join('\n');
}

export interface PreviewStop { stop: number; line: number; character: number }
export interface Preview {
  text: string;
  /** Tab stops in the order VS Code visits them ($1, $2, ... then $0). Lines are relative to the first line. */
  stops: PreviewStop[];
  /** Where the cursor lands right after insertion. */
  cursor: { line: number; character: number };
}

/** Render the exact text that will be inserted, plus tab-stop positions. */
export function renderPreview(lines: TemplateLine[], baseIndent: string, unit: string): Preview {
  const stops: PreviewStop[] = [];
  const out = lines.map((l, lineNo) => {
    let text = lineIndent(baseIndent, unit, l.level);
    for (const s of l.parts) {
      if (typeof s === 'string') text += s;
      else stops.push({ stop: s.stop, line: lineNo, character: text.length });
    }
    return text;
  });
  stops.sort((a, b) => (a.stop === 0 ? 1 : b.stop === 0 ? -1 : a.stop - b.stop));
  const first = stops[0] ?? { line: out.length - 1, character: out[out.length - 1].length };
  return { text: out.join('\n'), stops, cursor: { line: first.line, character: first.character } };
}
