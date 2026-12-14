import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import {
  parseLocalPath,
  parseLocalTarget,
  parseExternalWebUrl,
  canOpenByAssociation,
  canCopyText,
} from './file-target.mjs';
import { bindChatLinkReader, readChatLink } from './chat-link.mjs';
import { mountFileMenu } from './renderer.mjs';
import { discoverTargets, getClientTargetSnapshot } from './targets.mjs';

test('preserves Chinese, spaces, encoded drive letters, and extracts 1-based line/column numbers', () => {
  assert.equal(parseLocalPath('file:///D:/项目/报告%20%231.docx#preview'), 'D:\\项目\\报告 #1.docx');
  assert.equal(parseLocalPath('C:\\输出\\100%20完成.txt'), 'C:\\输出\\100%20完成.txt');

  const withCol = parseLocalTarget('file:///C:/workspace/code.js:20:3');
  assert.deepEqual(withCol, { path: 'C:\\workspace\\code.js', line: 20, column: 3 });

  const withHash = parseLocalTarget('file:///C:/Users/Juliet/test.py#L42-L50');
  assert.deepEqual(withHash, { path: 'C:\\Users\\Juliet\\test.py', line: 42, column: 1 });

  const encodedZeroBased = parseLocalTarget('file:///c%3A/Users/Juliet/out.txt#L0-299');
  assert.deepEqual(encodedZeroBased, { path: 'C:\\Users\\Juliet\\out.txt', line: 1, column: 1 });

  const withHint = parseLocalTarget('file:///c%3A/Users/Juliet/out.txt#L11-259', { startLine: '12' });
  assert.deepEqual(withHint, { path: 'C:\\Users\\Juliet\\out.txt', line: 12, column: 1 });
});

test('opens the same local file from Office Viewer and Finder Links URLs', () => {
  assert.equal(
    parseLocalPath('sidecar://office-viewer/viewer/ui.html?path=D%3A%5C%E8%AF%95%20%E5%8D%B7.docx'),
    'D:\\试 卷.docx',
  );
  assert.equal(
    parseLocalPath('http://127.0.0.1:19821/go?m=menu&p=C%3A%5CUsers%5CJuliet%5CREADME.md&s=abc'),
    'C:\\Users\\Juliet\\README.md',
  );
});

test('ignores websites, remote shares, traversal, alternate streams, and DOS devices', () => {
  for (const input of [
    'https://example.com/notes.docx',
    'file://server/C:/notes.txt',
    '\\\\server\\share\\foo.txt',
    'sidecar://other/viewer/ui.html?path=C%3A%2Fx.txt',
    'C:\\out\\x.txt:payload',
    'C:\\out\\NUL.txt',
    'C:\\out\\normal.txt\\..\\aux',
    'file:///C:/out/../a.txt',
    'file:///c%3A/out/%2e%2e/a.txt',
  ]) {
    assert.equal(parseLocalPath(input), null, input);
  }
});

test('parses external web URLs while excluding loopback host URLs', () => {
  assert.equal(parseExternalWebUrl('https://github.com/M1ntCho/antigravity-finder-links'), 'https://github.com/M1ntCho/antigravity-finder-links');
  assert.equal(parseExternalWebUrl('http://127.0.0.1:61222/c/123'), null);
  assert.equal(parseExternalWebUrl('https://localhost:5387/healthz'), null);
  assert.equal(parseExternalWebUrl('javascript:alert(1)'), null);
});

test('allows safe documents and research files by association while blocking executables and scripts', () => {
  assert.equal(canOpenByAssociation('D:\\输出\\文件.DOCX'), true);
  assert.equal(canOpenByAssociation('D:\\科研\\control_model.slx'), true);
  assert.equal(canOpenByAssociation('D:\\科研\\plot_px4.m'), true);
  assert.equal(canOpenByAssociation('D:\\输出\\installer.exe'), false);
  assert.equal(canOpenByAssociation('D:\\输出\\helper.ps1'), false);
  assert.equal(canOpenByAssociation('D:\\输出\\run.cmd'), false);
  assert.equal(canOpenByAssociation('D:\\输出\\hidden.LNK'), false);
  assert.equal(canCopyText('D:\\科研\\plot_px4.m'), true);
  assert.equal(canCopyText('D:\\项目\\Makefile'), true);
});

test('reads fileUri, href, and 1-based startLine from Antigravity React Fiber nodes', () => {
  const href = 'sidecar://office-viewer/viewer/ui.html?path=C%3A%2F%E6%96%87%E6%A1%A3.docx';
  const mdButton = {
    __reactFiber$example: {
      memoizedProps: { title: '文档.docx' },
      return: { memoizedProps: {}, return: { memoizedProps: { href } } },
    },
  };
  assert.deepEqual(readChatLink(mdButton), { href, startLine: null });

  const stepButton = {
    __reactFiber$step: {
      memoizedProps: { 'data-uri': 'file:///c%3A/Users/Juliet/a.py#L11-25' },
      return: {
        memoizedProps: {
          fileUri: 'file:///C:/Users/Juliet/a.py',
          startLine: '12',
          endLine: '26',
        },
      },
    },
  };
  assert.deepEqual(readChatLink(stepButton), {
    href: 'file:///C:/Users/Juliet/a.py',
    startLine: 12,
  });
});

test('discovers local editors and terminals snapshot cleanly', () => {
  const targets = discoverTargets(true);
  const snap = getClientTargetSnapshot(targets, null);
  assert.ok(Array.isArray(snap.editors));
  assert.ok(Array.isArray(snap.terminals));
  assert.ok(snap.terminals.length >= 1);
});

test('serialized browser functions are 100% self-contained without outer module references', async () => {
  const isolatedParse = new Function('return (' + parseLocalTarget.toString() + ')')();
  const isolatedWeb = new Function('return (' + parseExternalWebUrl.toString() + ')')();
  const isolatedAssoc = new Function('return (' + canOpenByAssociation.toString() + ')')();
  const isolatedCopy = new Function('return (' + canCopyText.toString() + ')')();
  const isolatedRead = new Function('return (' + readChatLink.toString() + ')')();

  assert.equal(
    isolatedParse('sidecar://office-viewer/viewer/ui.html?path=C%3A%5CUsers%5CJuliet%5Ctest.docx')?.path,
    'C:\\Users\\Juliet\\test.docx',
  );
  assert.equal(isolatedWeb('https://github.com/openai/codex'), 'https://github.com/openai/codex');
  assert.equal(isolatedAssoc('C:\\test.docx'), true);
  assert.equal(isolatedAssoc('C:\\test.exe'), false);
  assert.equal(isolatedCopy('C:\\test.docx'), true);
  assert.deepEqual(
    isolatedRead({ __reactFiber$1: { memoizedProps: { href: 'file:///C:/a.py', startLine: '8' } } }),
    { href: 'file:///C:/a.py', startLine: 8 },
  );
});

test('runs the serialized main and isolated world handlers against chat and tool output', () => {
  const window = new EventTarget();
  window.top = window;
  window.innerWidth = 1000;
  window.innerHeight = 800;
  const document = new EventTarget();
  class Element extends EventTarget {
    constructor(tag, parent = null, attrs = {}, text = '') {
      super();
      this.tag = tag;
      this.parent = parent;
      this.attrs = new Map(Object.entries(attrs));
      this.textContent = text;
      this.dataset = {};
      this.style = {};
      this.children = [];
    }
    getAttribute(name) { return this.attrs.get(name) ?? null; }
    setAttribute(name, value) { this.attrs.set(name, value); }
    removeAttribute(name) { this.attrs.delete(name); }
    append(...elements) { this.children.push(...elements); }
    remove() { this.removed = true; }
    attachShadow() { return this.shadow = new Element('shadow'); }
    getBoundingClientRect() { return { left: 10, bottom: 20 }; }
    focus() {}
    contains(el) { return el === this || Boolean(el.parent && this.contains(el.parent)); }
    closest(selector) {
      const matches = selector.split(',').some(rule => {
        const match = rule.trim().match(/^([a-z-]+)?(?:\[([\w-]+)(?:="([^"]+)")?\])?$/);
        if (!match) return false;
        const [, tag, attr, value] = match;
        return (!tag || tag === this.tag) &&
          (!attr || (this.attrs.has(attr) && (value === undefined || this.attrs.get(attr) === value)));
      });
      return matches ? this : this.parent?.closest(selector) ?? null;
    }
    dispatchEvent(event) {
      if (event.type === 'read-link') Object.defineProperty(event, 'target', { value: this });
      return window.dispatchEvent(event);
    }
  }
  document.documentElement = new Element('html');
  document.createElement = tag => new Element(tag);
  const common = {
    window, document, Element, Event, URL, AbortController,
    location: { hostname: '127.0.0.1' },
    CSSStyleSheet: class { replaceSync() {} },
    setInterval() {}, clearInterval() {},
  };
  const main = { ...common };
  const isolated = { ...common, submit() {} };
  runInNewContext(`(${bindChatLinkReader})(${readChatLink}, "read-link", "data-link", "test")`, main);
  const css = readFileSync(new URL('./menu.css', import.meta.url), 'utf8');
  const parsers = [parseLocalTarget, parseExternalWebUrl, canOpenByAssociation, canCopyText]
    .map(fn => `(${fn})`).join(',');
  runInNewContext(`(${mountFileMenu})(${parsers}, ${JSON.stringify({
    css, eventName: 'read-link', attribute: 'data-link', binding: 'submit', instance: 'test',
  })})`, isolated);

  const markdown = new Element('div', null, { 'data-testid': 'agent-response' });
  const pre = new Element('pre');
  const file = new Element('button', markdown);
  file.__reactFiber$file = { memoizedProps: { href: 'file:///C:/work/chat.md' } };
  const office = new Element('button', markdown);
  office.__reactFiber$office = { memoizedProps: { href: 'sidecar://office-viewer/viewer/ui.html?path=C%3A%2Fwork%2Freport.docx' } };
  const step = new Element('button', null, { 'data-uri': 'file:///c%3A/work/step.py#L11-25' });
  step.__reactFiber$step = { memoizedProps: { 'data-uri': step.getAttribute('data-uri') }, return: {
    memoizedProps: { fileUri: 'file:///C:/work/step.py', startLine: '12' },
  } };
  const output = new Element('button', pre);
  output.__reactFiber$output = { memoizedProps: { href: 'FiLe:///C:/work/output.txt' } };
  const toolAnchor = new Element('a', pre, { href: 'file:///C:/work/log.txt' });
  const inline = new Element('code', markdown, {}, 'C:\\work\\inline.txt');
  const block = new Element('code', new Element('pre', markdown), {}, 'C:\\work\\block.txt');
  const wrappedBlock = new Element('code', new Element('pre', file), {}, 'C:\\work\\block.txt');
  function rightClick(el) {
    const event = new Event('contextmenu', { cancelable: true });
    Object.defineProperties(event, {
      target: { value: el }, isTrusted: { value: true }, composedPath: { value: () => [el, window] },
    });
    const before = document.documentElement.children.length;
    window.dispatchEvent(event);
    const host = document.documentElement.children[before];
    return { canceled: event.defaultPrevented, file: host?.shadow.children[0].children[0].title,
      line: host?.shadow.children[0].children[0].children[2]?.textContent };
  }
  for (const [el, filename, line] of [
    [new Element('span', file), 'chat.md'], [office, 'report.docx'], [step, 'step.py', 'L12'],
    [new Element('span', output), 'output.txt'], [toolAnchor, 'log.txt'], [inline, 'inline.txt'],
  ]) {
    assert.deepEqual(rightClick(el), { canceled: true, file: 'C:\\work\\' + filename, line });
  }
  const activeMenuHost = document.documentElement.children.find(el => !el.removed);
  const menuLabels = activeMenuHost.shadow.children[0].children
    .filter(node => node.tag === 'button')
    .map(btn => btn.children.find(c => c.className === 'label')?.textContent);
  assert.ok(menuLabels.includes('复制路径'));
  assert.ok(menuLabels.includes('在文件资源管理器中显示'));
  assert.equal(menuLabels.includes('复制文件内容'), false);
  assert.equal(document.documentElement.children.filter(el => !el.removed).length, 1);
  for (const el of [block, wrappedBlock, new Element('button', pre)]) {
    assert.equal(rightClick(el).canceled, false);
  }
  assert.equal(document.documentElement.children.filter(el => !el.removed).length, 0);
  isolated.agyFileMenu.dispose();
  main.agyFileMenuLinkReader.dispose();
  assert.equal(window.dispatchEvent(new Event('contextmenu', { cancelable: true })), true);
});
