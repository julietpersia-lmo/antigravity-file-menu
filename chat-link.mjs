/**
 * 注意：此文件中的导出函数会被 `.toString()` 序列化后注入浏览器渲染进程执行，
 * 因此每个导出函数内部必须完全自包含，不得引用函数体外部的模块级变量或辅助函数。
 */

export function readChatLink(el) {
  const ALLOWED_LINK_RE = /^(?:file:\/\/|sidecar:\/\/office-viewer\/|plugin:\/\/office-viewer--viewer-|https?:\/\/|[a-z]:[\\/])/i;
  const fileKey = value => value.split('#')[0].replace(/^file:\/\/\/([a-z])%3a\//i, 'file:///$1:/').toLowerCase();
  if (!el || typeof el !== 'object') return null;
  const reactKey = Object.keys(el).find(key => key.startsWith('__reactFiber$'));
  let component = reactKey && el[reactKey];
  let foundHref = null;
  let foundLine = null;

  for (let index = 0; component && index < 10; index++, component = component.return) {
    const props = component.memoizedProps;
    if (!props || typeof props !== 'object') continue;

    const candidates = [props.fileUri, props.href, props.resolvedHref, props['data-uri'], props['data-href']];
    const candidate = candidates.find(value => typeof value === 'string' && ALLOWED_LINK_RE.test(value));
    if (!candidate) continue;
    // DOM 的 data-uri 可能带工具专用行号。只接受同一路径的上层组件补充 1-based 行号。
    if (foundHref && fileKey(foundHref) !== fileKey(candidate)) break;
    if (!foundHref) foundHref = candidate;
    const line = Number(props.startLine);
    if (foundLine === null && Number.isSafeInteger(line) && line >= 1) {
      foundLine = line;
      foundHref = candidate;
      break;
    }
  }

  if (!foundHref) return null;
  return { href: foundHref, startLine: foundLine };
}

export function bindChatLinkReader(readChatLinkFn, eventName, attribute, instance) {
  if (window !== window.top || (location.hostname !== '127.0.0.1' && location.hostname !== 'localhost')) return;
  globalThis.agyFileMenuLinkReader?.dispose();
  const lineAttribute = attribute + '-line';
  const listener = event => {
    const el = event.target;
    if (!(el instanceof Element)) return;
    const result = readChatLinkFn(el);
    if (!result) return;
    const href = typeof result === 'string' ? result : result.href;
    if (href) el.setAttribute(attribute, href);
    if (typeof result === 'object' && result.startLine) {
      el.setAttribute(lineAttribute, String(result.startLine));
    }
  };
  const blockHostMenuIfHandled = event => {
    // The isolated world handles the original trusted event at window capture.
    // Guard the host's document-level Copy handler as well.
    if (event.isTrusted && event.defaultPrevented && document.querySelector('[data-agy-file-menu="true"]')) {
      event.stopImmediatePropagation();
    }
  };
  window.addEventListener(eventName, listener, true);
  document.addEventListener('contextmenu', blockHostMenuIfHandled, true);
  globalThis.agyFileMenuLinkReader = {
    instance,
    dispose() {
      window.removeEventListener(eventName, listener, true);
      document.removeEventListener('contextmenu', blockHostMenuIfHandled, true);
      delete globalThis.agyFileMenuLinkReader;
    },
  };
}
