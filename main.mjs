import { execFile, spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { readFile, realpath, stat } from 'node:fs/promises';
import { createServer as createPipeServer } from 'node:net';
import { homedir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  parseLocalTarget,
  parseLocalPath,
  parseExternalWebUrl,
  canOpenByAssociation,
  canCopyText,
} from './file-target.mjs';
import { mountFileMenu } from './renderer.mjs';
import { readChatLink, bindChatLinkReader } from './chat-link.mjs';
import {
  discoverTargets,
  loadPreferences,
  savePreferredEditor,
  getClientTargetSnapshot,
  launchTarget,
} from './targets.mjs';

const runProcess = promisify(execFile);
const windowsRoot = process.env.SystemRoot || process.env.WINDIR || 'C:\\Windows';
const system32 = path.join(windowsRoot, 'System32');
const explorerExe = path.join(windowsRoot, 'explorer.exe');
const powerShell = path.join(system32, 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const shellArgs = ['-NoLogo', '-NoProfile', '-NonInteractive', '-Sta'];
const roaming = process.env.APPDATA || path.join(homedir(), 'AppData', 'Roaming');
const local = process.env.LOCALAPPDATA || path.join(homedir(), 'AppData', 'Local');
const activePortFiles = [...new Set([
  process.env.AGY_BROWSER_ACTIVE_PORT_FILE,
  path.join(roaming, 'Antigravity', 'DevToolsActivePort'),
].filter(file => file && path.isAbsolute(file)))];
const appExecutables = [
  path.join(local, 'Programs', 'antigravity', 'Antigravity.exe'),
  ...[process.env.ProgramFiles, process.env['ProgramFiles(x86)']]
    .filter(Boolean).map(root => path.join(root, 'Antigravity', 'Antigravity.exe')),
];

const isMcpMode = process.argv.includes('--mcp');
const checkOnly = process.argv.includes('--check');
const currentRun = process.argv.includes('--current-run');
const onceInject = process.argv.includes('--inject-once');

const instance = randomBytes(12).toString('hex');
const worldName = 'agy-file-menu-world';
const binding = 'agyFileMenu_' + instance;
const eventName = 'agy-file-menu-read-' + instance;
const attribute = 'data-agy-file-menu-url-' + instance;

const css = await readFile(new URL('./menu.css', import.meta.url), 'utf8');
const nativeScript = await readFile(new URL('./native.ps1', import.meta.url), 'utf8');
const nativeCommand = Buffer.from(nativeScript, 'utf16le').toString('base64');

let preferences = await loadPreferences();
let currentTargetsSnapshot = getClientTargetSnapshot(discoverTargets(), preferences.preferredEditor);

function buildMenuSource() {
  return (
    '(' +
    mountFileMenu.toString() +
    ')(' +
    [parseLocalTarget, parseExternalWebUrl, canOpenByAssociation, canCopyText]
      .map(fn => '(' + fn.toString() + ')')
      .join(',') +
    ',' +
    JSON.stringify({
      binding,
      instance,
      css,
      eventName,
      attribute,
      targets: currentTargetsSnapshot,
    }) +
    ')'
  );
}

const linkReader =
  '(' +
  bindChatLinkReader.toString() +
  ')((' +
  readChatLink.toString() +
  '),' +
  [eventName, attribute, instance].map(value => JSON.stringify(value)).join(',') +
  ')';

const sessions = new Map();
let scanTimer;
let sidecarHttpServer = null;
let ownerPipe;
let verifyingPort;
let working = false;
let stopping = false;
let lastReport;
let firstConnection;
let noWindowSince;

const statusText = {
  copyPath: '已复制路径',
  copyContent: '已复制文件内容',
  save: '文件已另存',
};

const errorText = {
  ENOENT: '文件或目录已经移动或不存在。',
  EACCES: '无法访问此路径。',
  target_missing: '未找到所选应用，请重新打开菜单或选择其他应用。',
  document_size: 'Word 正文过大，无法直接复制。',
  text_size: '文件超过 4 MB，无法直接复制。',
  binary_text: '文件不是可复制的纯文本。',
  empty_text: '没有可复制的文本内容。',
  same_file: '请选择不同的文件名或保存位置。',
  unsupported: '此操作不适用于当前对象。',
  native_failed: 'Windows 无法完成此操作，请检查文件和默认应用。',
};

function report(message) {
  if (lastReport === message) return;
  lastReport = message;
  if (isMcpMode) {
    process.stderr.write(`[agy-file-menu] ${message}\n`);
  } else {
    console.log(message);
  }
}

async function verifyListener(port) {
  // netstat is available to regular users and does not require the NetTCPIP CIM provider.
  const { stdout } = await runProcess(path.join(system32, 'netstat.exe'), ['-ano', '-p', 'tcp'], {
    windowsHide: true,
    timeout: 2500,
    maxBuffer: 4 * 1024 * 1024,
  });
  const owners = new Set();
  for (const line of stdout.split(/\r?\n/)) {
    const [, address, remote, , pid] = line.trim().split(/\s+/);
    if (!address?.endsWith(':' + port) || !/^(?:0\.0\.0\.0|\[::\]):0$/.test(remote ?? '') ||
        !/^[1-9]\d*$/.test(pid ?? '')) continue;
    if (address !== '127.0.0.1:' + port && address !== '[::1]:' + port) {
      throw new Error('CDP 端口没有仅监听本机回环地址');
    }
    owners.add(pid);
  }
  if (!owners.size) throw new Error('CDP 正在等待本机监听进程');

  const checker = [
    '$ErrorActionPreference="Stop"',
    '$expected=$env:AGY_FILE_MENU_APPS -split ";"',
    'foreach ($owner in ($env:AGY_FILE_MENU_PIDS -split ",")) {',
    '  $exe=(Get-Process -Id ([int]$owner) -ErrorAction SilentlyContinue).Path',
    '  if (!$exe) { $exe=(Get-CimInstance Win32_Process -Filter "ProcessId=$owner").ExecutablePath }',
    '  if ($exe -notin $expected) { exit 4 }',
    '}',
  ].join('\n');
  await runProcess(powerShell, [...shellArgs, '-Command', checker], {
    windowsHide: true,
    timeout: 2500,
    env: { ...process.env, AGY_FILE_MENU_PIDS: [...owners].join(','), AGY_FILE_MENU_APPS: appExecutables.join(';') },
  });
}

async function discoverFrom(file) {
  const [firstLine, browserPath] = (await readFile(file, 'utf8')).trim().split(/\r?\n/).map(line => line.trim());
  const port = Number(firstLine);
  if (
    !Number.isInteger(port) ||
    port < 1024 ||
    port > 65535 ||
    !/^\/devtools\/browser\/[0-9a-f-]+$/i.test(browserPath ?? '')
  ) {
    return null;
  }

  const portKey = port + browserPath;
  const endpoint = 'http://127.0.0.1:' + port;
  const get = async pathname => {
    const response = await fetch(endpoint + pathname, { signal: AbortSignal.timeout(2500), redirect: 'error' });
    if (!response.ok) throw new Error('endpoint unavailable');
    return response.json();
  };
  const [info, list] = await Promise.all([get('/json/version'), get('/json/list')]);
  if (info.webSocketDebuggerUrl !== 'ws://127.0.0.1:' + port + browserPath) return null;
  if (verifyingPort?.key !== portKey || Date.now() > verifyingPort.until) {
    await verifyListener(port);
    verifyingPort = { key: portKey, until: Date.now() + 20000 };
  }
  const targets = list.filter(target => {
    if (target.type !== 'page' || !/^[0-9a-f]+$/i.test(target.id)) return false;
    try {
      const url = new URL(target.url);
      return (
        (url.protocol === 'http:' || url.protocol === 'https:') &&
        ['127.0.0.1', 'localhost'].includes(url.hostname) &&
        target.webSocketDebuggerUrl === 'ws://127.0.0.1:' + port + '/devtools/page/' + target.id
      );
    } catch {
      return false;
    }
  });
  return { key: portKey, targets };
}

async function discover() {
  let failure;
  for (const file of activePortFiles) {
    try {
      const result = await discoverFrom(file);
      if (result) return result;
    } catch (error) {
      if (error.code !== 'ENOENT') failure = error;
    }
  }
  if (failure) throw failure;
  return null;
}

class WindowConnection {
  #sequence = 0;
  #pending = new Map();
  #contexts = new Set();
  #frameId;
  #scriptId;
  #linkScriptId;
  #refreshing;

  constructor(target) {
    this.target = target;
    this.socket = new WebSocket(target.webSocketDebuggerUrl);
    this.socket.addEventListener('message', event => this.#receive(JSON.parse(event.data)));
    this.socket.addEventListener('close', () => {
      if (sessions.get(target.id) === this) sessions.delete(target.id);
      for (const request of this.#pending.values()) {
        clearTimeout(request.timeout);
        request.reject(new Error('window disconnected'));
      }
      this.#pending.clear();
    });
  }

  send(method, params = {}) {
    if (this.socket.readyState !== WebSocket.OPEN) return Promise.reject(new Error('window disconnected'));
    return new Promise((resolve, reject) => {
      const id = ++this.#sequence;
      const timeout = setTimeout(() => {
        this.#pending.delete(id);
        reject(new Error('window timed out'));
      }, 4500);
      this.#pending.set(id, { resolve, reject, timeout });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  #receive(message) {
    if (message.id) {
      const request = this.#pending.get(message.id);
      if (!request) return;
      clearTimeout(request.timeout);
      this.#pending.delete(message.id);
      if (message.error) request.reject(new Error(message.error.message));
      else request.resolve(message.result);
      return;
    }
    const data = message.params || {};
    switch (message.method) {
      case 'Runtime.executionContextCreated':
        if (data.context.name === worldName && data.context.auxData?.frameId === this.#frameId) {
          this.#contexts.add(data.context.id);
        }
        break;
      case 'Runtime.executionContextDestroyed':
        this.#contexts.delete(data.executionContextId);
        break;
      case 'Runtime.executionContextsCleared':
        this.#contexts.clear();
        break;
      case 'Runtime.bindingCalled':
        if (!stopping && data.name === binding && this.#contexts.has(data.executionContextId)) {
          void runAction(data.payload, (msg, error) =>
            this.evaluate(
              'globalThis.agyFileMenu?.notify(' + JSON.stringify(msg) + ',' + Boolean(error) + ')',
              data.executionContextId,
            ).catch(() => {}),
          );
        }
        break;
    }
  }

  evaluate(code, contextId) {
    return this.send('Runtime.evaluate', {
      expression: 'globalThis.agyFileMenu?.instance === ' + JSON.stringify(instance) + ' && (' + code + ')',
      contextId,
    });
  }

  async start() {
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('connection timed out')), 3000);
      this.socket.addEventListener('open', () => { clearTimeout(timeout); resolve(); }, { once: true });
      this.socket.addEventListener('error', () => { clearTimeout(timeout); reject(new Error('connection failed')); }, { once: true });
    });
    const { frameTree } = await this.send('Page.getFrameTree');
    this.#frameId = frameTree.frame.id;
    await this.send('Runtime.enable');
    await this.send('Page.enable');
    await this.send('Runtime.addBinding', { name: binding, executionContextName: worldName });
    const linkScript = await this.send('Page.addScriptToEvaluateOnNewDocument', {
      source: linkReader,
      runImmediately: true,
    });
    this.#linkScriptId = linkScript.identifier;
    const script = await this.send('Page.addScriptToEvaluateOnNewDocument', {
      worldName,
      source: buildMenuSource(),
      runImmediately: true,
    });
    this.#scriptId = script.identifier;
    await this.#refresh();
    report('Codex 风格文件菜单已挂载。在聊天中右键单击文件链接、路径胶囊或网页链接即可使用。');
  }

  async #refresh() {
    const readerCheck = 'globalThis.agyFileMenuLinkReader?.instance === ' + JSON.stringify(instance);
    const menuCheck = 'globalThis.agyFileMenu?.instance === ' + JSON.stringify(instance);
    const alreadyMounted = await this.send('Runtime.evaluate', { expression: readerCheck });
    if (alreadyMounted.result?.value !== true) {
      const reader = await this.send('Runtime.evaluate', { expression: linkReader + ';' + readerCheck });
      if (reader.result?.value !== true) throw new Error('主世界读取器未就绪');
    }
    const [knownContext] = this.#contexts;
    const contextId = knownContext ?? (await this.send('Page.createIsolatedWorld', {
      frameId: this.#frameId,
      worldName,
    })).executionContextId;
    const ready = await this.evaluate('globalThis.agyFileMenu.alive(), true', contextId);
    if (ready.result?.value === true) return;

    const menu = await this.send('Runtime.evaluate', {
      contextId,
      expression: buildMenuSource() + ';' + menuCheck +
        ' && typeof globalThis[' + JSON.stringify(binding) + '] === "function"',
    });
    if (menu.result?.value !== true) throw new Error('隔离世界菜单或 CDP 绑定未就绪');
  }

  heartbeat() {
    if (this.#refreshing) return;
    this.#refreshing = this.#refresh().catch(error => {
      if (!stopping) {
        report('正在恢复窗口菜单（' + error.message + '）。');
        return this.close();
      }
    }).finally(() => { this.#refreshing = undefined; });
  }

  pushTargets(snapshot) {
    const payload = JSON.stringify(snapshot);
    for (const id of this.#contexts) {
      void this.evaluate(`globalThis.agyFileMenu.setTargets(${payload})`, id).catch(() => {});
    }
  }

  async close() {
    if (this.socket.readyState === WebSocket.OPEN) {
      if (!onceInject) {
        const requests = [...this.#contexts].map(id => this.evaluate('globalThis.agyFileMenu.dispose()', id));
        if (this.#scriptId) requests.push(this.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: this.#scriptId }));
        if (this.#linkScriptId) requests.push(this.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: this.#linkScriptId }));
        requests.push(
          this.send('Runtime.evaluate', {
            expression:
              'globalThis.agyFileMenuLinkReader?.instance === ' +
              JSON.stringify(instance) +
              ' && globalThis.agyFileMenuLinkReader.dispose()',
          }),
        );
        requests.push(this.send('Runtime.removeBinding', { name: binding }));
        await Promise.allSettled(requests);
      }
    }
    this.socket.close();
  }
}

async function execNative(reqObj, longDialog = false) {
  const encoded = Buffer.from(JSON.stringify(reqObj), 'utf8').toString('base64');
  return runProcess(powerShell, [...shellArgs, '-EncodedCommand', nativeCommand], {
    windowsHide: true,
    timeout: longDialog ? 600_000 : 20_000,
    env: { ...process.env, AGY_FILE_MENU_REQUEST: encoded },
  });
}

async function runAction(payload, notify) {
  if (working) {
    notify('请先完成当前操作。', true);
    return;
  }
  let request;
  try {
    request = JSON.parse(payload);
  } catch {
    return;
  }
  const allowed = [
    'open',
    'openInTarget',
    'openWith',
    'save',
    'copyPath',
    'copyContent',
    'reveal',
    'openUrl',
    'copyText',
  ];
  if (!Number.isSafeInteger(request?.id) || !allowed.includes(request.action)) return;

  working = true;
  try {
    const action = request.action;

    if (action === 'openUrl') {
      const safeUrl = parseExternalWebUrl(request.url);
      if (!safeUrl) throw new Error('unsupported');
      await execNative({ action: 'openUrl', url: safeUrl });
      return;
    }

    if (action === 'copyText') {
      const txt = typeof request.text === 'string' ? request.text : '';
      if (!txt || txt.length > 32768) throw new Error('empty_text');
      const { stdout } = await execNative({ action: 'copyText', text: txt });
      if (stdout.trim() === 'ok') {
        notify(typeof request.notice === 'string' && request.notice ? request.notice : '已复制', false);
      }
      return;
    }

    const file = parseLocalPath(request.path);
    if (!file) return;

    if (action === 'copyPath') {
      const { stdout } = await execNative({ action: 'copyPath', path: file });
      if (stdout.trim() === 'ok') notify(statusText.copyPath, false);
      return;
    }

    const resolved = await realpath(file);
    if (!parseLocalPath(resolved)) throw new Error('unsupported');
    const info = await stat(resolved);
    const isDir = info.isDirectory();
    const isFile = info.isFile();
    if (!isFile && !isDir) throw new Error('unsupported');

    if (action === 'openInTarget') {
      const targetId = typeof request.targetId === 'string' ? request.targetId : '';
      if (!targetId) throw new Error('target_missing');
      const loc = Number.isInteger(request.line) && request.line >= 1
        ? { line: request.line, column: Number.isInteger(request.column) && request.column >= 1 ? request.column : 1 }
        : null;
      const entry = await launchTarget(targetId, resolved, loc, isDir);
      if (request.setPreferred && entry.kind === 'editor' && entry.id !== preferences.preferredEditor) {
        preferences.preferredEditor = entry.id;
        await savePreferredEditor(entry.id);
        currentTargetsSnapshot = getClientTargetSnapshot(discoverTargets(), entry.id);
        for (const conn of sessions.values()) conn.pushTargets(currentTargetsSnapshot);
      }
      return;
    }

    if (action === 'open') {
      if (isDir) {
        await execNative({ action: 'openFolder', path: resolved });
        return;
      }
      if (!canOpenByAssociation(file) || !canOpenByAssociation(resolved)) throw new Error('unsupported');
      await execNative({ action: 'open', path: resolved });
      return;
    }

    if (action === 'reveal') {
      if (isDir && /^[A-Z]:\\$/i.test(resolved)) {
        const child = spawn(explorerExe, [resolved], { detached: true, stdio: 'ignore' });
        child.unref();
        return;
      }
      if (!resolved.includes(',')) {
        const child = spawn(explorerExe, ['/select,"' + resolved + '"'], {
          windowsVerbatimArguments: true,
          detached: true,
          stdio: 'ignore',
        });
        child.unref();
        return;
      }
      await execNative({ action: 'reveal', path: resolved });
      return;
    }

    if (!isFile) throw new Error('unsupported');

    if (action === 'openWith') {
      if (!canOpenByAssociation(file) || !canOpenByAssociation(resolved)) throw new Error('unsupported');
      await execNative({ action: 'openWith', path: resolved }, true);
      return;
    }

    if (action === 'copyContent') {
      if (!canCopyText(resolved)) throw new Error('unsupported');
      const { stdout } = await execNative({ action: 'copyContent', path: resolved });
      if (stdout.trim() === 'ok') notify(statusText.copyContent, false);
      return;
    }

    if (action === 'save') {
      const { stdout } = await execNative({ action: 'save', path: resolved }, true);
      if (stdout.trim() === 'ok') notify(statusText.save, false);
      return;
    }
  } catch (error) {
    const detail = error.stderr?.match(/\b(?:target_missing|document_size|text_size|binary_text|empty_text|same_file)\b/)?.[0];
    const msg =
      errorText[detail] ||
      errorText[error.code] ||
      errorText[error.message] ||
      errorText.native_failed;
    notify(msg, true);
  } finally {
    working = false;
  }
}

async function scan() {
  for (const connection of sessions.values()) connection.heartbeat();
  let result;
  try {
    result = await discover();
  } catch (error) {
    report('正在重试 Antigravity CDP 连接（' + (error.code || error.name) + '）。');
  }
  const targets = result?.targets;
  if (stopping) return;
  if (currentRun) {
    if (targets?.length) {
      if (firstConnection && firstConnection !== result.key) return shutdown();
      firstConnection = result.key;
      noWindowSince = undefined;
    } else {
      noWindowSince ??= Date.now();
      if (Date.now() - noWindowSince > 15000) return shutdown();
    }
  }
  if (result === null || targets?.length === 0) {
    report('等待 Antigravity 本机窗口连接…');
  }
  await Promise.allSettled((targets || []).filter(target => !sessions.has(target.id)).map(async target => {
    const connection = new WindowConnection(target);
    sessions.set(target.id, connection);
    try {
      await connection.start();
    } catch (error) {
      report('文件菜单暂未挂载：' + error.message);
      await connection.close();
    }
  }));
}

async function shutdown() {
  if (stopping) return;
  stopping = true;
  clearTimeout(scanTimer);
  try {
    sidecarHttpServer?.close();
    ownerPipe?.close();
  } catch {}
  await Promise.allSettled([...sessions.values()].map(connection => connection.close()));
  process.exit(0);
}

/**
 * 启动零工具轻量 MCP Stdio 协议监听器（不注册任何工具、零上下文 Token 占用），
 * 使插件在 Antigravity 启用期间由宿主自动静默拉起并随插件禁用自动退出。
 */
function startMcpCompanionProtocol() {
  let useContentLength = false;
  let rawBuf = Buffer.alloc(0);

  const sendRpc = payload => {
    const json = JSON.stringify(payload);
    if (useContentLength) {
      const len = Buffer.byteLength(json, 'utf8');
      process.stdout.write(`Content-Length: ${len}\r\n\r\n${json}`);
    } else {
      process.stdout.write(`${json}\n`);
    }
  };

  const handleRpc = msg => {
    if (!msg || typeof msg !== 'object') return;
    const { id, method } = msg;
    if (id === undefined || id === null) return; // Notification
    if (method === 'initialize') {
      sendRpc({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: msg.params?.protocolVersion || '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: { name: 'agy-file-menu', version: '2.0.1' },
        },
      });
      return;
    }
    if (method === 'ping') {
      sendRpc({ jsonrpc: '2.0', id, result: {} });
      return;
    }
    if (method === 'tools/list') {
      sendRpc({ jsonrpc: '2.0', id, result: { tools: [] } });
      return;
    }
    if (method === 'resources/list') {
      sendRpc({ jsonrpc: '2.0', id, result: { resources: [] } });
      return;
    }
    if (method === 'prompts/list') {
      sendRpc({ jsonrpc: '2.0', id, result: { prompts: [] } });
      return;
    }
    sendRpc({
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    });
  };

  const parseIncoming = () => {
    while (rawBuf.length > 0) {
      const probe = rawBuf.subarray(0, 64).toString('utf8');
      if (/^Content-Length:\s*\d+/i.test(probe)) {
        const sepCrlf = rawBuf.indexOf('\r\n\r\n');
        const sepLf = sepCrlf === -1 ? rawBuf.indexOf('\n\n') : -1;
        const headerEnd = sepCrlf !== -1 ? sepCrlf : sepLf;
        const gap = sepCrlf !== -1 ? 4 : sepLf !== -1 ? 2 : 0;
        if (headerEnd === -1) break;
        const headerStr = rawBuf.subarray(0, headerEnd).toString('utf8');
        const m = headerStr.match(/Content-Length:\s*(\d+)/i);
        if (!m) break;
        const bodyLen = Number(m[1]);
        const bodyStart = headerEnd + gap;
        if (rawBuf.length < bodyStart + bodyLen) break;
        useContentLength = true;
        const bodyStr = rawBuf.subarray(bodyStart, bodyStart + bodyLen).toString('utf8');
        rawBuf = rawBuf.subarray(bodyStart + bodyLen);
        try {
          handleRpc(JSON.parse(bodyStr));
        } catch {}
        continue;
      }
      const nl = rawBuf.indexOf('\n');
      if (nl === -1) break;
      const line = rawBuf.subarray(0, nl).toString('utf8').trim();
      rawBuf = rawBuf.subarray(nl + 1);
      if (!line) continue;
      try {
        handleRpc(JSON.parse(line));
      } catch {}
    }
  };

  process.stdin.on('data', chunk => {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8');
    rawBuf = Buffer.concat([rawBuf, buf]);
    parseIncoming();
  });
  process.stdin.on('end', () => void shutdown());
  process.stdin.on('close', () => void shutdown());
}

/**
 * 若作为带 PORT 环境变量的 Sidecar 启动，监听本机回环健康检查端口以通过宿主存活探针。
 */
function startOptionalSidecarPortListener() {
  const envPort = Number(process.env.PORT);
  if (!isMcpMode && Number.isInteger(envPort) && envPort >= 1024 && envPort <= 65535) {
    sidecarHttpServer = createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: true, sessions: sessions.size }));
    });
    sidecarHttpServer.on('error', () => {});
    sidecarHttpServer.listen(envPort, '127.0.0.1');
  }
}

if (process.platform !== 'win32' || typeof WebSocket !== 'function') {
  console.error('需要 Windows 和 Node.js 22 或更高版本。');
  process.exit(1);
}

if (checkOnly) {
  const { targets } = await discover().catch(() => null) ?? {};
  const editors = currentTargetsSnapshot.editors.map(e => e.label).join(', ') || '无';
  const terminals = currentTargetsSnapshot.terminals.map(t => t.label).join(', ') || '无';
  report(
    (targets?.length ? '已识别 Antigravity 本机窗口。' : '未识别到 Antigravity 本机窗口。') +
      ` 已检测到编辑器: [${editors}] | 终端: [${terminals}]`,
  );
  process.exit(targets?.length ? 0 : 1);
}

if (isMcpMode) {
  startMcpCompanionProtocol();
} else {
  startOptionalSidecarPortListener();
}

process.once('SIGINT', () => void shutdown());
process.once('SIGTERM', () => void shutdown());

async function poll() {
  try {
    await scan();
  } finally {
    if (!stopping) scanTimer = setTimeout(poll, 2500);
  }
}

function startDaemon() {
  if (stopping) return;
  const profile = createHash('sha256').update(roaming.toLowerCase()).digest('hex').slice(0, 24);
  const pipe = createPipeServer(socket => socket.destroy());
  pipe.once('error', error => {
    if (stopping) return;
    if (error.code !== 'EADDRINUSE') report('正在重试文件菜单守护进程（' + error.code + '）。');
    scanTimer = setTimeout(startDaemon, 2500);
  });
  pipe.listen('\\\\.\\pipe\\agy-file-menu-' + profile, () => {
    ownerPipe = pipe;
    void poll();
  });
}

if (onceInject) await poll();
else startDaemon();
