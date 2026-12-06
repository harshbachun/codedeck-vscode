// Runs the VS Code integration suite in a separate VS Code instance with an isolated user-data-dir and
// extensions-dir (temp "tc-vscode-*"). Uses the installed Code.exe (VSCODE_EXE overrides); never downloads.
// Usage: node tests/integration/runTests.mjs        (from the project root; extension/dist/extension.js must exist)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runTests } from '@vscode/test-electron';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const extensionDevelopmentPath = path.join(root, 'extension');
const extensionTestsPath = path.join(here, 'suite', 'index.js');
const fixtures = path.join(here, 'fixtures', 'workspace');

if (!fs.existsSync(path.join(extensionDevelopmentPath, 'dist', 'extension.js'))) {
  console.error('extension/dist/extension.js is missing. Run "npm run build:extension" first.');
  process.exit(2);
}

// Never download VS Code. Use VSCODE_EXE, else the default per-user install if present.
const defaultExe = path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Microsoft VS Code', 'Code.exe');
const vscodeExecutablePath = process.env.VSCODE_EXE || (fs.existsSync(defaultExe) ? defaultExe : '');
if (!vscodeExecutablePath || !fs.existsSync(vscodeExecutablePath)) {
  console.error(
    `No VS Code executable found. Set VSCODE_EXE to the full path of Code.exe (tried: ${process.env.VSCODE_EXE || defaultExe}). ` +
    'This runner never downloads VS Code.',
  );
  process.exit(2);
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-vscode-'));
const workspace = path.join(tmp, 'workspace');
const userData = path.join(tmp, 'user-data');
const extensionsDir = path.join(tmp, 'extensions');
fs.cpSync(fixtures, workspace, { recursive: true });
fs.mkdirSync(userData, { recursive: true });
fs.mkdirSync(extensionsDir, { recursive: true });
// Expected texts use "\n"; on Windows VS Code would otherwise create new files with "\r\n".
fs.mkdirSync(path.join(userData, 'User'), { recursive: true });
fs.writeFileSync(path.join(userData, 'User', 'settings.json'), JSON.stringify({ 'files.eol': '\n' }), 'utf8');

let code = 1;
try {
  await runTests({
    vscodeExecutablePath,
    extensionDevelopmentPath,
    extensionTestsPath,
    extensionTestsEnv: { TABLET_TEST_WORKSPACE: workspace, TABLET_TEST_TMP: tmp },
    launchArgs: [
      workspace,
      '--disable-extensions',
      '--disable-workspace-trust',
      '--skip-welcome',
      '--skip-release-notes',
      '--disable-telemetry',
      `--user-data-dir=${userData}`,
      `--extensions-dir=${extensionsDir}`,
    ],
  });
  code = 0;
} catch (err) {
  console.error('Integration tests failed:', err && err.message ? err.message : err);
} finally {
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* VS Code may still hold a handle briefly */ }
}
process.exit(code);
