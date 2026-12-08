import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const PREF_DIR = path.join(os.homedir(), '.gemini', 'antigravity', 'plugin_data', 'agy-file-menu');
const PREF_FILE = path.join(PREF_DIR, 'preferences.json');

function uniqueExistingDirs(dirs) {
  const seen = new Set();
  const out = [];
  for (const d of dirs) {
    if (!d) continue;
    const norm = path.normalize(d);
    const key = norm.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    if (fs.existsSync(norm)) out.push(norm);
  }
  return out;
}

function getProgramRoots() {
  const roots = [
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs'),
    process.env.ProgramFiles,
    process.env['ProgramFiles(x86)'],
    'D:\\Program Files',
    'D:\\Program Files (x86)',
    'D:\\Programs',
    'C:\\Program Files',
    'C:\\Program Files (x86)',
  ];
  return uniqueExistingDirs(roots);
}

function fileOrAliasExists(p) {
  if (!p) return false;
  if (fs.existsSync(p)) return true;
  try {
    return Boolean(fs.lstatSync(p, { throwIfNoEntry: false }));
  } catch {
    return false;
  }
}

function findInPath(...names) {
  const pathEnv = process.env.PATH || process.env.Path || '';
  const dirs = pathEnv.split(';').map(s => s.trim()).filter(Boolean);
  for (const name of names) {
    for (const dir of dirs) {
      const full = path.join(dir, name);
      if (fileOrAliasExists(full)) return full;
    }
  }
  return null;
}

function resolveElectronGuiFromCli(cliPath, exeName) {
  if (!cliPath) return null;
  if (path.basename(cliPath).toLowerCase() === exeName.toLowerCase() && fs.existsSync(cliPath)) {
    return cliPath;
  }
  // 例如 ...\Microsoft VS Code\bin\code.cmd -> ...\Microsoft VS Code\Code.exe
  let cur = path.dirname(cliPath);
  for (let i = 0; i < 4; i++) {
    const candidate = path.join(cur, exeName);
    if (fs.existsSync(candidate)) return candidate;
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  return null;
}

function findInProgramRoots(relSegmentsList) {
  const roots = getProgramRoots();
  for (const segs of relSegmentsList) {
    for (const root of roots) {
      const candidate = path.join(root, ...segs);
      if (fs.existsSync(candidate)) return candidate;
    }
  }
  return null;
}

function findJetBrainsIde(prefixes, exeNames) {
  for (const exe of exeNames) {
    const inPath = findInPath(exe);
    if (inPath) return inPath;
  }
  const roots = getProgramRoots();
  for (const root of roots) {
    const jbRoot = path.join(root, 'JetBrains');
    if (!fs.existsSync(jbRoot)) continue;
    let entries = [];
    try {
      entries = fs.readdirSync(jbRoot).sort((a, b) => b.localeCompare(a));
    } catch {
      continue;
    }
    for (const entry of entries) {
      const lower = entry.toLowerCase();
      if (!prefixes.some(p => lower.startsWith(p))) continue;
      for (const exe of exeNames) {
        const candidate = path.join(jbRoot, entry, 'bin', exe);
        if (fs.existsSync(candidate)) return candidate;
      }
    }
  }
  return null;
}

const vscodeArgs = (targetPath, loc, isDir) => {
  if (isDir) return ['--reuse-window', targetPath];
  if (loc?.line) return ['--reuse-window', '--goto', `${targetPath}:${loc.line}:${loc.column || 1}`];
  return ['--reuse-window', targetPath];
};

const jetbrainsArgs = (targetPath, loc, isDir) => {
  if (!isDir && loc?.line) return ['--line', String(loc.line), '--column', String(loc.column || 1), targetPath];
  return [targetPath];
};

const TARGET_SPECS = [
  {
    id: 'vscode',
    label: 'VS Code',
    fullLabel: 'Visual Studio Code',
    kind: 'editor',
    icon: 'vscode',
    detect: () =>
      resolveElectronGuiFromCli(findInPath('Code.exe', 'code.cmd', 'code.exe'), 'Code.exe') ||
      findInProgramRoots([['Microsoft VS Code', 'Code.exe'], ['VS Code', 'Code.exe']]),
    buildArgs: vscodeArgs,
  },
  {
    id: 'cursor',
    label: 'Cursor',
    fullLabel: 'Cursor',
    kind: 'editor',
    icon: 'editor',
    detect: () =>
      resolveElectronGuiFromCli(findInPath('Cursor.exe', 'cursor.cmd', 'cursor.exe'), 'Cursor.exe') ||
      findInProgramRoots([['cursor', 'Cursor.exe'], ['Cursor', 'Cursor.exe']]),
    buildArgs: vscodeArgs,
  },
  {
    id: 'windsurf',
    label: 'Windsurf',
    fullLabel: 'Windsurf',
    kind: 'editor',
    icon: 'editor',
    detect: () =>
      resolveElectronGuiFromCli(findInPath('Windsurf.exe', 'windsurf.cmd', 'windsurf.exe'), 'Windsurf.exe') ||
      findInProgramRoots([['Windsurf', 'Windsurf.exe']]),
    buildArgs: vscodeArgs,
  },
  {
    id: 'zed',
    label: 'Zed',
    fullLabel: 'Zed',
    kind: 'editor',
    icon: 'editor',
    detect: () => findInPath('Zed.exe', 'zed.exe') || findInProgramRoots([['Zed', 'Zed.exe']]),
    buildArgs: (targetPath, loc, isDir) =>
      !isDir && loc?.line ? [`${targetPath}:${loc.line}:${loc.column || 1}`] : [targetPath],
  },
  {
    id: 'sublime',
    label: 'Sublime Text',
    fullLabel: 'Sublime Text',
    kind: 'editor',
    icon: 'editor',
    detect: () =>
      findInPath('subl.exe', 'sublime_text.exe') ||
      findInProgramRoots([['Sublime Text', 'sublime_text.exe'], ['Sublime Text 3', 'sublime_text.exe']]),
    buildArgs: (targetPath, loc, isDir) =>
      !isDir && loc?.line ? [`${targetPath}:${loc.line}:${loc.column || 1}`] : [targetPath],
  },
  {
    id: 'notepadpp',
    label: 'Notepad++',
    fullLabel: 'Notepad++',
    kind: 'editor',
    icon: 'editor',
    detect: () =>
      findInPath('notepad++.exe') ||
      findInProgramRoots([['Notepad++', 'notepad++.exe']]),
    buildArgs: (targetPath, loc, isDir) => {
      if (isDir) return [targetPath];
      return loc?.line ? [`-n${loc.line}`, `-c${loc.column || 1}`, targetPath] : [targetPath];
    },
  },
  {
    id: 'pycharm',
    label: 'PyCharm',
    fullLabel: 'PyCharm',
    kind: 'editor',
    icon: 'editor',
    detect: () => findJetBrainsIde(['pycharm'], ['pycharm64.exe', 'pycharm.exe']),
    buildArgs: jetbrainsArgs,
  },
  {
    id: 'intellij',
    label: 'IntelliJ IDEA',
    fullLabel: 'IntelliJ IDEA',
    kind: 'editor',
    icon: 'editor',
    detect: () => findJetBrainsIde(['intellij idea', 'idea'], ['idea64.exe', 'idea.exe']),
    buildArgs: jetbrainsArgs,
  },
  {
    id: 'webstorm',
    label: 'WebStorm',
    fullLabel: 'WebStorm',
    kind: 'editor',
    icon: 'editor',
    detect: () => findJetBrainsIde(['webstorm'], ['webstorm64.exe', 'webstorm.exe']),
    buildArgs: jetbrainsArgs,
  },
  {
    id: 'clion',
    label: 'CLion',
    fullLabel: 'CLion',
    kind: 'editor',
    icon: 'editor',
    detect: () => findJetBrainsIde(['clion'], ['clion64.exe', 'clion.exe']),
    buildArgs: jetbrainsArgs,
  },
  {
    id: 'goland',
    label: 'GoLand',
    fullLabel: 'GoLand',
    kind: 'editor',
    icon: 'editor',
    detect: () => findJetBrainsIde(['goland'], ['goland64.exe', 'goland.exe']),
    buildArgs: jetbrainsArgs,
  },
  {
    id: 'rider',
    label: 'Rider',
    fullLabel: 'Rider',
    kind: 'editor',
    icon: 'editor',
    detect: () => findJetBrainsIde(['rider'], ['rider64.exe', 'rider.exe']),
    buildArgs: jetbrainsArgs,
  },
  {
    id: 'rustrover',
    label: 'RustRover',
    fullLabel: 'RustRover',
    kind: 'editor',
    icon: 'editor',
    detect: () => findJetBrainsIde(['rustrover'], ['rustrover64.exe', 'rustrover.exe']),
    buildArgs: jetbrainsArgs,
  },
  {
    id: 'notepad',
    label: '记事本',
    fullLabel: 'Windows 记事本',
    kind: 'editor',
    icon: 'fileText',
    onlyFiles: true,
    detect: () => {
      const p = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'notepad.exe');
      return fs.existsSync(p) ? p : null;
    },
    buildArgs: targetPath => [targetPath],
  },
  {
    id: 'wt',
    label: '终端',
    fullLabel: 'Windows 终端 (Terminal)',
    kind: 'terminal',
    icon: 'terminal',
    detect: () => {
      const localWt = process.env.LOCALAPPDATA
        ? path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WindowsApps', 'wt.exe')
        : null;
      if (fileOrAliasExists(localWt)) return localWt;
      return findInPath('wt.exe');
    },
    buildArgs: (_targetPath, _loc, _isDir, dirPath) => ['-d', dirPath],
  },
  {
    id: 'powershell',
    label: 'PowerShell',
    fullLabel: 'Windows PowerShell',
    kind: 'terminal',
    icon: 'terminal',
    detect: () =>
      findInPath('pwsh.exe') ||
      findInProgramRoots([['PowerShell', '7', 'pwsh.exe']]) ||
      path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    buildArgs: (_targetPath, _loc, _isDir, dirPath) => ['-NoExit', '-NoLogo', '-Command', `Set-Location -LiteralPath '${dirPath.replace(/'/g, "''")}'`],
    detachedConsole: true,
  },
  {
    id: 'gitbash',
    label: 'Git Bash',
    fullLabel: 'Git Bash',
    kind: 'terminal',
    icon: 'terminal',
    detect: () =>
      findInPath('git-bash.exe') ||
      findInProgramRoots([['Git', 'git-bash.exe']]),
    buildArgs: (_targetPath, _loc, _isDir, dirPath) => [`--cd=${dirPath}`],
  },
  {
    id: 'cmd',
    label: '命令提示符',
    fullLabel: '命令提示符 (CMD)',
    kind: 'terminal',
    icon: 'terminal',
    detect: () => path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'cmd.exe'),
    buildArgs: (_targetPath, _loc, _isDir, dirPath) => ['/K', 'cd', '/d', dirPath],
    detachedConsole: true,
  },
];

let cachedTargets = null;
let cachedAt = 0;

export function discoverTargets(force = false) {
  if (!force && cachedTargets && Date.now() - cachedAt < 60_000) {
    return cachedTargets;
  }
  const detected = [];
  for (const spec of TARGET_SPECS) {
    try {
      const exePath = spec.detect();
      if (exePath) {
        detected.push({
          id: spec.id,
          label: spec.label,
          fullLabel: spec.fullLabel,
          kind: spec.kind,
          icon: spec.icon,
          onlyFiles: Boolean(spec.onlyFiles),
          exePath,
          spec,
        });
      }
    } catch {}
  }
  cachedTargets = detected;
  cachedAt = Date.now();
  return detected;
}

export async function loadPreferences() {
  try {
    const raw = await readFile(PREF_FILE, 'utf8');
    const data = JSON.parse(raw);
    return typeof data === 'object' && data ? data : {};
  } catch {
    return {};
  }
}

export async function savePreferredEditor(editorId) {
  try {
    await mkdir(PREF_DIR, { recursive: true });
    const current = await loadPreferences();
    current.preferredEditor = editorId;
    await writeFile(PREF_FILE, JSON.stringify(current, null, 2), 'utf8');
  } catch {}
}

export function getClientTargetSnapshot(targets, preferredEditorId) {
  const editors = targets.filter(t => t.kind === 'editor');
  const terminals = targets.filter(t => t.kind === 'terminal');
  const primaryEditor =
    editors.find(t => t.id === preferredEditorId) ||
    editors.find(t => t.id !== 'notepad') ||
    editors[0] ||
    null;
  const primaryTerminal =
    terminals.find(t => t.id === 'wt') ||
    terminals[0] ||
    null;

  return {
    primaryEditorId: primaryEditor?.id || null,
    primaryTerminalId: primaryTerminal?.id || null,
    editors: editors.map(t => ({
      id: t.id,
      label: t.label,
      fullLabel: t.fullLabel,
      icon: t.icon,
      onlyFiles: t.onlyFiles,
    })),
    terminals: terminals.map(t => ({
      id: t.id,
      label: t.label,
      fullLabel: t.fullLabel,
      icon: t.icon,
    })),
  };
}

export async function launchTarget(targetId, resolvedPath, location, isDirectory) {
  const targets = discoverTargets();
  const entry = targets.find(t => t.id === targetId);
  if (!entry) {
    const err = new Error('target_missing');
    err.code = 'target_missing';
    throw err;
  }
  if (entry.onlyFiles && isDirectory) {
    const err = new Error('unsupported');
    err.code = 'unsupported';
    throw err;
  }
  const dirPath = isDirectory ? resolvedPath : path.dirname(resolvedPath);
  const args = entry.spec.buildArgs(resolvedPath, location, isDirectory, dirPath);

  await new Promise((resolve, reject) => {
    const child = spawn(entry.exePath, args, {
      cwd: dirPath,
      detached: true,
      stdio: 'ignore',
      windowsHide: !entry.spec.detachedConsole,
    });
    child.once('error', reject);
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });

  return entry;
}
