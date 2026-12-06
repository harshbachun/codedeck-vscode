import * as fs from 'node:fs';
import * as vscode from 'vscode';
import { PythonExtension } from '@vscode/python-extension';

export interface Interpreter { command: string; args: string[] }

async function fromPythonExtension(uri: vscode.Uri): Promise<string | null> {
  try {
    const api = await PythonExtension.api();
    const p = api.environments.getActiveEnvironmentPath(uri).path;
    if (p && p !== 'python' && fs.existsSync(p)) return p;
  } catch {
    // Python extension missing or not ready: fall through.
  }
  return null;
}

function fromSetting(uri: vscode.Uri): string | null {
  const raw = vscode.workspace.getConfiguration('python', uri).get<string>('defaultInterpreterPath');
  if (!raw || raw.trim() === '' || raw.trim() === 'python') return null;
  const folder = vscode.workspace.getWorkspaceFolder(uri)?.uri.fsPath ?? '';
  return raw.replace(/\$\{workspaceFolder\}/g, folder);
}

/** Interpreter for a document. Never a shell: just an executable and fixed leading args. */
export async function resolveInterpreter(uri: vscode.Uri): Promise<Interpreter> {
  const ext = await fromPythonExtension(uri);
  if (ext) return { command: ext, args: [] };
  const setting = fromSetting(uri);
  if (setting) return { command: setting, args: [] };
  return process.platform === 'win32' ? { command: 'py', args: ['-3'] } : { command: 'python3', args: [] };
}
