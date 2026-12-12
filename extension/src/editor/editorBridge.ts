import * as path from 'node:path';
import * as vscode from 'vscode';
import {
  DocTarget, EditCommand, EditTarget, ErrorCode, buildTemplate, indentUnit, normaliseInsertLineText, planInsertion,
  renderSnippet, validateGenerator,
} from '../../../shared/src';
import { resolveInterpreter } from '../interpreter';
import type { PythonRunner } from '../runner/pythonRunner';
import type { Connection, HandlerResult, MessageHandler, RequestMessage } from '../server/companionServer';
import { ContextPublisher, indentStyleOf, openTextTabs } from './contextPublisher';

const COMMAND_MAP: Record<Exclude<EditCommand, 'save'>, string> = {
  undo: 'undo',
  redo: 'redo',
  indent: 'editor.action.indentLines',
  outdent: 'editor.action.outdentLines',
  deleteLine: 'editor.action.deleteLines',
  nextField: 'jumpToNextSnippetPlaceholder',
};

const err = (code: ErrorCode, message: string): HandlerResult => ({ ok: false, error: { code, message } });

type Locked = { editor: vscode.TextEditor } | { error: HandlerResult };

/** The only code that edits documents or starts runs. Everything arrives validated and is re-checked here. */
export class EditorBridge implements MessageHandler {
  constructor(
    private readonly runner: PythonRunner,
    private readonly publisher: ContextPublisher,
  ) {}

  onConnected(conn: Connection): void {
    conn.send({ type: 'context', context: this.publisher.snapshot() });
    const paint = this.publisher.fullPaint();
    if (paint) conn.send(paint);
  }

  async handle(msg: RequestMessage, _conn: Connection): Promise<HandlerResult> {
    switch (msg.type) {
      case 'context.request':
        this.publisher.sendFull();
        return { ok: true };
      case 'edit.generate': return this.generate(msg.target, msg.params);
      case 'edit.insertLine': return this.insertLine(msg.target, msg.text);
      case 'edit.command': return this.command(msg.target, msg.command);
      case 'cursor.set': return this.setCursor(msg.target, msg.line);
      case 'editor.open': return this.openFile(msg.uri);
      case 'run.start': return this.runStart(msg.target.uri);
      case 'run.stdin': return this.runStdin(msg.runId, msg.text);
      case 'run.stop': return this.runStop(msg.runId);
    }
  }

  // ------------------------------------------------------------------ target lock

  /** NO_EDITOR, WRONG_DOCUMENT, NOT_PYTHON, STALE_VERSION, CURSOR_MOVED, in that order. */
  private lockEdit(t: EditTarget): Locked {
    const editor = vscode.window.activeTextEditor;
    if (!editor) return { error: err('NO_EDITOR', 'No editor is open in VS Code.') };
    const doc = editor.document;
    if (doc.uri.toString() !== t.uri) return { error: err('WRONG_DOCUMENT', 'The active file changed.') };
    if (doc.languageId !== 'python') return { error: err('NOT_PYTHON', 'The active file is not a Python file.') };
    if (doc.version !== t.version) return { error: err('STALE_VERSION', 'The file changed. Refresh and try again.') };
    if (editor.selection.active.line !== t.cursorLine) return { error: err('CURSOR_MOVED', 'The cursor moved. Refresh and try again.') };
    return { editor };
  }

  private lockDoc(t: DocTarget, needVersion: boolean, requirePython = false): Locked {
    const editor = vscode.window.activeTextEditor;
    if (!editor) return { error: err('NO_EDITOR', 'No editor is open in VS Code.') };
    const doc = editor.document;
    if (doc.uri.toString() !== t.uri) return { error: err('WRONG_DOCUMENT', 'The active file changed.') };
    if (requirePython && doc.languageId !== 'python') return { error: err('NOT_PYTHON', 'The active file is not a Python file.') };
    if (needVersion && doc.version !== t.version) return { error: err('STALE_VERSION', 'The file changed. Refresh and try again.') };
    return { editor };
  }

  // ------------------------------------------------------------------ edits

  private async generate(target: EditTarget, params: Parameters<typeof validateGenerator>[0]): Promise<HandlerResult> {
    const v = validateGenerator(params);
    if (!v.ok) return err('INVALID_PARAMS', v.errors[0]?.message ?? 'Invalid parameters.');
    const locked = this.lockEdit(target);
    if ('error' in locked) return locked.error;
    const { editor } = locked;
    const doc = editor.document;
    const style = indentStyleOf(editor);
    let plan;
    try { plan = planInsertion(this.lines(doc), target.cursorLine, style); } catch { return err('CURSOR_MOVED', 'The cursor is outside the file.'); }
    const text = renderSnippet(buildTemplate(params), plan.baseIndent, indentUnit(style));
    const lineRange = doc.lineAt(plan.line).range;
    const ok = plan.mode === 'replaceLine'
      ? await editor.insertSnippet(new vscode.SnippetString(text), lineRange, SNIPPET_OPTIONS)
      : await editor.insertSnippet(new vscode.SnippetString('\n' + text), lineRange.end, SNIPPET_OPTIONS);
    if (!ok) return err('EDIT_FAILED', 'VS Code did not apply the edit.');
    return { ok: true, data: { version: doc.version } };
  }

  private async insertLine(target: EditTarget, rawText: string): Promise<HandlerResult> {
    const text = normaliseInsertLineText(rawText);
    if (text === '') return err('INVALID_PARAMS', 'Line is empty.');
    const locked = this.lockEdit(target);
    if ('error' in locked) return locked.error;
    const { editor } = locked;
    const doc = editor.document;
    const style = indentStyleOf(editor);
    let plan;
    try { plan = planInsertion(this.lines(doc), target.cursorLine, style); } catch { return err('CURSOR_MOVED', 'The cursor is outside the file.'); }
    const full = plan.baseIndent + text;
    const lineRange = doc.lineAt(plan.line).range;
    const ok = await editor.edit((eb) => {
      if (plan.mode === 'replaceLine') eb.replace(lineRange, full);
      else eb.insert(lineRange.end, '\n' + full);
    }, { undoStopBefore: true, undoStopAfter: true });
    if (!ok) return err('EDIT_FAILED', 'VS Code did not apply the edit.');
    const newLine = plan.mode === 'replaceLine' ? plan.line : plan.line + 1;
    const pos = new vscode.Position(newLine, full.length);
    editor.selection = new vscode.Selection(pos, pos);
    editor.revealRange(new vscode.Range(pos, pos), vscode.TextEditorRevealType.InCenterIfOutsideViewport);
    return { ok: true, data: { version: doc.version, line: newLine } };
  }

  private async command(target: DocTarget, command: EditCommand): Promise<HandlerResult> {
    const locked = this.lockDoc(target, command === 'deleteLine', command !== 'save');
    if ('error' in locked) return locked.error;
    const { editor } = locked;
    const doc = editor.document;
    if (command === 'save') {
      // An untitled file would open a Save As dialog on the laptop and the request would hang.
      if (doc.isUntitled) return err('UNTITLED', 'This file has no name yet. Save it once in VS Code first.');
      const saved = await doc.save();
      return saved ? { ok: true, data: { version: doc.version } } : err('SAVE_FAILED', 'Could not save the file.');
    }
    const id = COMMAND_MAP[command];
    if (!id) return err('INVALID_PARAMS', 'Unknown command.');
    try {
      await vscode.commands.executeCommand(id);
    } catch {
      return err('EDIT_FAILED', 'VS Code could not run that command.');
    }
    return { ok: true, data: { version: doc.version } };
  }

  private setCursor(target: DocTarget, line: number): HandlerResult {
    const locked = this.lockDoc(target, true);
    if ('error' in locked) return locked.error;
    const { editor } = locked;
    const doc = editor.document;
    if (line < 0 || line >= doc.lineCount) return err('INVALID_PARAMS', 'Line is outside the file.');
    const pos = doc.lineAt(line).range.end;
    editor.selection = new vscode.Selection(pos, pos);
    editor.revealRange(new vscode.Range(pos, pos), vscode.TextEditorRevealType.InCenterIfOutsideViewport);
    return { ok: true, data: { version: doc.version, line } };
  }

  private lines(doc: vscode.TextDocument): string[] {
    const out: string[] = [];
    for (let i = 0; i < doc.lineCount; i++) out.push(doc.lineAt(i).text);
    return out;
  }

  // ------------------------------------------------------------------ run

  // ------------------------------------------------------------------ open files

  /** Shows a file that is already open in a text tab, in that tab's editor group. The tablet can only
   *  switch between tabs the user opened in VS Code: it never opens a file by itself. */
  private async openFile(uri: string): Promise<HandlerResult> {
    const found = openTextTabs().find((t) => t.file.uri === uri);
    if (!found) return err('NOT_OPEN', 'That file is no longer open in VS Code.');
    if (vscode.window.activeTextEditor?.document.uri.toString() === uri) return { ok: true };
    const input = found.tab.input as vscode.TabInputText;
    try {
      await vscode.window.showTextDocument(input.uri, { viewColumn: found.tab.group.viewColumn, preserveFocus: false, preview: found.tab.isPreview });
    } catch (e) {
      return err('EDIT_FAILED', `VS Code could not show the file: ${(e as Error).message}`);
    }
    return { ok: true };
  }

  private async runStart(uri: string): Promise<HandlerResult> {
    const editor = vscode.window.activeTextEditor;
    if (!editor) return err('NO_EDITOR', 'No editor is open in VS Code.');
    const doc = editor.document;
    if (doc.uri.toString() !== uri) return err('WRONG_DOCUMENT', 'The active file changed.');
    if (doc.languageId !== 'python') return err('NOT_PYTHON', 'The active file is not a Python file.');
    if (doc.isUntitled) return err('UNTITLED', 'Save the file before running it.');
    if (doc.uri.scheme !== 'file') return err('INVALID_PARAMS', 'Only files on disk can be run.');
    const folder = vscode.workspace.getWorkspaceFolder(doc.uri);
    if ((vscode.workspace.workspaceFolders?.length ?? 0) > 0 && !folder) {
      return err('OUTSIDE_WORKSPACE', 'The file is outside the open workspace.');
    }
    if (!vscode.workspace.isTrusted) {
      return err('NO_INTERPRETER', 'Running code needs a trusted workspace. Trust this folder in VS Code first.');
    }
    if (this.runner.current) return err('ALREADY_RUNNING', 'A program is already running.');
    if (doc.isDirty && !(await doc.save())) return err('SAVE_FAILED', 'Could not save the file.');
    const interp = await resolveInterpreter(doc.uri);
    try {
      const info = this.runner.start({
        command: interp.command,
        args: interp.args,
        file: doc.uri.fsPath,
        cwd: folder?.uri.fsPath ?? path.dirname(doc.uri.fsPath),
      });
      return { ok: true, data: { runId: info.runId } };
    } catch (e) {
      return this.runnerError(e);
    }
  }

  private runStdin(runId: string, text: string): HandlerResult {
    try { this.runner.write(runId, text); return { ok: true }; } catch (e) { return this.runnerError(e); }
  }

  private async runStop(runId: string): Promise<HandlerResult> {
    try { await this.runner.stop(runId); return { ok: true }; } catch (e) { return this.runnerError(e); }
  }

  private runnerError(e: unknown): HandlerResult {
    const code = (e as { code?: string }).code;
    if (code === 'ALREADY_RUNNING') return err('ALREADY_RUNNING', 'A program is already running.');
    if (code === 'NOT_RUNNING') return err('NOT_RUNNING', 'No program is running.');
    return err('INTERNAL', 'Could not control the program.');
  }
}

const SNIPPET_OPTIONS = { undoStopBefore: true, undoStopAfter: true, keepWhitespace: true } as const;
