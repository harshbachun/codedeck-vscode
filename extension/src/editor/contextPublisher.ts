import * as path from 'node:path';
import * as vscode from 'vscode';
import {
  CodeTheme, EditorContext, EditorInfo, IndentStyle, LIMITS, OpenFile, PaintMessage, RunInfo, ServerMessage, TextChange,
} from '../../../shared/src';
import type { PythonRunner, RunExit, RunOutput } from '../runner/pythonRunner';
import { createOutputBatcher } from '../runner/outputBatcher';
import { readCodeTheme } from './theme';
import { Painter } from './painter';

const CURSOR_THROTTLE_MS = 50;
const VIEW_THROTTLE_MS = 50;
const FILES_THROTTLE_MS = 50;

/** Settings that change how code looks; any of them repaints the tablet. */
const LOOK_SETTINGS = [
  'workbench.colorTheme', 'editor.tokenColorCustomizations', 'editor.semanticHighlighting', 'editor.semanticTokenColorCustomizations',
  'workbench.colorCustomizations', 'editor.bracketPairColorization', 'editor.fontFamily', 'editor.fontSize', 'editor.lineHeight', 'editor.fontLigatures',
];

export function indentStyleOf(editor: vscode.TextEditor): IndentStyle {
  const o = editor.options;
  const insertSpaces = typeof o.insertSpaces === 'boolean' ? o.insertSpaces : true;
  const tabSize = typeof o.tabSize === 'number' && o.tabSize > 0 ? o.tabSize : 4;
  return { insertSpaces, tabSize };
}

/** Files in VS Code's text tabs, in tab order across editor groups, each uri once (at most LIMITS.maxOpenFiles). */
export function openTextTabs(): Array<{ file: OpenFile; tab: vscode.Tab }> {
  const seen = new Set<string>();
  const out: Array<{ file: OpenFile; tab: vscode.Tab }> = [];
  for (const group of vscode.window.tabGroups.all) {
    for (const tab of group.tabs) {
      if (!(tab.input instanceof vscode.TabInputText)) continue;
      const uri = tab.input.uri;
      const key = uri.toString();
      if (seen.has(key)) {
        // Same file in two groups: unsaved in either counts.
        if (tab.isDirty) { const f = out.find((o) => o.file.uri === key); if (f) f.file.isDirty = true; }
        continue;
      }
      seen.add(key);
      out.push({ tab, file: { uri: key, name: tab.label, relativePath: vscode.workspace.asRelativePath(uri, false), isDirty: tab.isDirty } });
      if (out.length >= LIMITS.maxOpenFiles) return out;
    }
  }
  return out;
}

function documentLength(doc: vscode.TextDocument): number {
  if (doc.lineCount === 0) return 0;
  const last = doc.lineAt(doc.lineCount - 1);
  return doc.offsetAt(last.range.end);
}

/** Builds context snapshots and pushes document, cursor and run events to the tablet(s). */
export class ContextPublisher implements vscode.Disposable {
  private readonly disposables: vscode.Disposable[] = [];
  private cursorTimer: NodeJS.Timeout | null = null;
  private lastCursor = '';
  private viewTimer: NodeJS.Timeout | null = null;
  private lastView = '';
  private filesTimer: NodeJS.Timeout | null = null;
  private lastFiles = '';
  private theme: CodeTheme | null | undefined;
  private readonly painter: Painter;

  constructor(
    private readonly broadcast: (msg: ServerMessage) => void,
    private readonly runner: PythonRunner,
  ) {
    this.painter = new Painter((m) => this.broadcast(m));
  }

  /** The exact colours of the active editor for a newly connected tablet (null until the first paint). */
  fullPaint(): PaintMessage | null {
    return this.painter.fullPaint();
  }

  snapshot(): EditorContext {
    const editor = vscode.window.activeTextEditor;
    return {
      workspace: vscode.workspace.workspaceFolders?.[0]?.name ?? null,
      editor: editor ? this.editorInfo(editor) : null,
      run: this.runner.current,
      theme: this.currentTheme(),
      files: openTextTabs().map((t) => t.file),
    };
  }

  private scheduleFiles(): void {
    if (this.filesTimer) return;
    this.filesTimer = setTimeout(() => {
      this.filesTimer = null;
      const files = openTextTabs().map((t) => t.file);
      const key = JSON.stringify(files);
      if (key === this.lastFiles) return;
      this.lastFiles = key;
      this.broadcast({ type: 'files', files });
    }, FILES_THROTTLE_MS);
  }

  private currentTheme(): CodeTheme | null {
    if (this.theme === undefined) this.theme = readCodeTheme();
    return this.theme;
  }

  private editorInfo(editor: vscode.TextEditor): EditorInfo {
    const doc = editor.document;
    const tooLong = documentLength(doc) > LIMITS.maxDocumentChars;
    const text = tooLong ? doc.getText().slice(0, LIMITS.maxDocumentChars) : doc.getText();
    return {
      uri: doc.uri.toString(),
      fileName: path.basename(doc.fileName),
      relativePath: vscode.workspace.asRelativePath(doc.uri, false),
      languageId: doc.languageId,
      version: doc.version,
      isDirty: doc.isDirty,
      isUntitled: doc.isUntitled,
      text,
      truncated: tooLong,
      cursor: { line: editor.selection.active.line, character: editor.selection.active.character },
      anchor: { line: editor.selection.anchor.line, character: editor.selection.anchor.character },
      topLine: editor.visibleRanges[0]?.start.line ?? 0,
      indent: indentStyleOf(editor),
    };
  }

  sendFull(): void {
    const context = this.snapshot();
    // Every tablet now has this list, so a tab event that changes nothing sends nothing. (Only a
    // broadcast counts: a snapshot for one newly connected tablet must not hide a change from the others.)
    this.lastFiles = JSON.stringify(context.files);
    this.broadcast({ type: 'context', context });
    this.painter.resendFull();
  }

  private themeChanged(): void {
    this.theme = undefined;
    this.painter.resetTheme();
    this.sendFull();
  }

  start(): void {
    const w = vscode.window;
    const ws = vscode.workspace;
    this.disposables.push(
      w.onDidChangeActiveColorTheme(() => this.themeChanged()),
      ws.onDidChangeConfiguration((e) => {
        if (LOOK_SETTINGS.some((k) => e.affectsConfiguration(k))) this.themeChanged();
      }),
      vscode.extensions.onDidChange(() => this.themeChanged()),
      w.onDidChangeActiveTextEditor(() => { this.lastCursor = ''; this.lastView = ''; this.sendFull(); this.painter.activeChanged(); }),
      w.onDidChangeTextEditorVisibleRanges((e) => {
        if (e.textEditor === w.activeTextEditor) this.scheduleView();
      }),
      w.onDidChangeTextEditorOptions((e) => { if (e.textEditor === w.activeTextEditor) this.sendFull(); }),
      ws.onDidSaveTextDocument((d) => { if (d === w.activeTextEditor?.document) this.sendFull(); }),
      ws.onDidChangeTextDocument((e) => this.onDocChange(e)),
      w.onDidChangeTextEditorSelection((e) => {
        if (e.textEditor === w.activeTextEditor) this.scheduleCursor();
      }),
      // Tabs opened, closed, moved, renamed, or saved / changed (isDirty): the switcher's list.
      w.tabGroups.onDidChangeTabs(() => this.scheduleFiles()),
      w.tabGroups.onDidChangeTabGroups(() => this.scheduleFiles()),
    );
    this.painter.activeChanged();
    this.runner.on('started', this.onStarted);
    this.runner.on('output', this.onOutput);
    this.runner.on('exited', this.onExited);
  }

  // Output is coalesced (about one message per frame) and always flushed before started/exited, so order is kept.
  private readonly output = createOutputBatcher((o) => {
    this.broadcast({ type: 'run.output', runId: o.runId, stream: o.stream, data: o.data });
  });
  private readonly onStarted = (run: RunInfo): void => { this.output.flush(); this.broadcast({ type: 'run.started', run }); };
  private readonly onOutput = (o: RunOutput): void => { this.output.push(o); };
  private readonly onExited = (x: RunExit): void => {
    this.output.flush();
    this.broadcast({ type: 'run.exited', runId: x.runId, state: x.state, exitCode: x.exitCode, durationMs: x.durationMs });
  };

  private onDocChange(e: vscode.TextDocumentChangeEvent): void {
    const active = vscode.window.activeTextEditor;
    if (!active || e.document !== active.document) return;
    if (e.contentChanges.length === 0) return;
    if (documentLength(e.document) > LIMITS.maxDocumentChars) {
      // Incremental sync would diverge from the truncated text; send a fresh snapshot instead.
      this.sendFull();
      return;
    }
    const changes: TextChange[] = e.contentChanges.map((c) => ({
      startLine: c.range.start.line,
      startCharacter: c.range.start.character,
      endLine: c.range.end.line,
      endCharacter: c.range.end.character,
      text: c.text,
    }));
    this.broadcast({
      type: 'doc.changes', uri: e.document.uri.toString(), version: e.document.version, isDirty: e.document.isDirty, changes,
    });
    this.painter.docChanged(e.document, changes);
  }

  private scheduleCursor(): void {
    if (this.cursorTimer) return;
    this.cursorTimer = setTimeout(() => {
      this.cursorTimer = null;
      const editor = vscode.window.activeTextEditor;
      if (!editor) return;
      const { line, character } = editor.selection.active;
      const a = editor.selection.anchor;
      const key = `${editor.document.uri.toString()}:${line}:${character}:${a.line}:${a.character}`;
      if (key === this.lastCursor) return;
      this.lastCursor = key;
      this.broadcast({ type: 'cursor', uri: editor.document.uri.toString(), line, character, anchorLine: a.line, anchorCharacter: a.character });
    }, CURSOR_THROTTLE_MS);
  }

  private scheduleView(): void {
    if (this.viewTimer) return;
    this.viewTimer = setTimeout(() => {
      this.viewTimer = null;
      const editor = vscode.window.activeTextEditor;
      if (!editor) return;
      const topLine = editor.visibleRanges[0]?.start.line ?? 0;
      const key = `${editor.document.uri.toString()}:${topLine}`;
      if (key === this.lastView) return;
      this.lastView = key;
      this.broadcast({ type: 'view', uri: editor.document.uri.toString(), topLine });
    }, VIEW_THROTTLE_MS);
  }

  dispose(): void {
    if (this.cursorTimer) { clearTimeout(this.cursorTimer); this.cursorTimer = null; }
    if (this.viewTimer) { clearTimeout(this.viewTimer); this.viewTimer = null; }
    if (this.filesTimer) { clearTimeout(this.filesTimer); this.filesTimer = null; }
    this.painter.dispose();
    this.runner.off('started', this.onStarted);
    this.runner.off('output', this.onOutput);
    this.runner.off('exited', this.onExited);
    this.output.dispose();
    for (const d of this.disposables.splice(0)) d.dispose();
  }
}
