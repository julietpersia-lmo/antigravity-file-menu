export function mountFileMenu(parseLocalTarget, parseExternalWebUrl, canOpenByAssociation, canCopyText, options) {
  if (window !== window.top || (location.hostname !== '127.0.0.1' && location.hostname !== 'localhost')) return;
  globalThis.agyFileMenu?.dispose();

  const lifetime = new AbortController();
  const scope =
    '[data-testid="agent-response"], [data-testid="user-input-step"], ' +
    '[data-testid="conversation-view"], [data-testid="cascade-message"], [data-testid="message-list"], ' +
    '[data-testid="assistant-message"], [data-markdown-root], [data-role="assistant"], main';
  const control =
    'a[href], [data-uri], [data-file-path], [data-local-path], [data-href], ' +
    'button, [role="link"]';

  const ICONS = {
    file: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 2H4.2A1.2 1.2 0 0 0 3 3.2v9.6A1.2 1.2 0 0 0 4.2 14h7.6a1.2 1.2 0 0 0 1.2-1.2V5.5L9.5 2Z"/><path d="M9.5 2v3.5H13"/></svg>',
    open: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3.5H3.8A1.3 1.3 0 0 0 2.5 4.8v7.4a1.3 1.3 0 0 0 1.3 1.3h7.4a1.3 1.3 0 0 0 1.3-1.3V10"/><path d="M9.5 2.5h4v4"/><path d="M13.5 2.5 7.2 8.8"/></svg>',
    vscode: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"><path d="M11.2 1.8 5.4 7.3 2.7 5.2 1.5 5.9v4.2l1.2.7 2.7-2.1 5.8 5.5 3.3-1.5V3.3l-3.3-1.5Z"/><path d="M11.2 4.6v6.8"/></svg>',
    editor: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round"><path d="m5.5 4.5-3.3 3.5 3.3 3.5"/><path d="m10.5 4.5 3.3 3.5-3.3 3.5"/><path d="m8.8 3.2-1.6 9.6"/></svg>',
    fileText: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 2H4.2A1.2 1.2 0 0 0 3 3.2v9.6A1.2 1.2 0 0 0 4.2 14h7.6a1.2 1.2 0 0 0 1.2-1.2V5.5L9.5 2Z"/><path d="M5.5 8h5M5.5 10.8h3.5"/></svg>',
    openWith: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round"><rect x="2.2" y="2.5" width="11.6" height="11" rx="2"/><path d="M2.2 5.5h11.6"/><path d="m6.5 8.5 2 1.5-2 1.5"/></svg>',
    terminal: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round"><rect x="1.8" y="2.5" width="12.4" height="11" rx="1.8"/><path d="m4.5 6 2.3 2-2.3 2"/><path d="M8.2 10h3.3"/></svg>',
    save: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2.5v7.5"/><path d="m5.2 7.4 2.8 2.8 2.8-2.8"/><path d="M3 12.8h10"/></svg>',
    copyPath: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M3.8 10.5H3.2a1.2 1.2 0 0 1-1.2-1.2V3.2A1.2 1.2 0 0 1 3.2 2h6.1a1.2 1.2 0 0 1 1.2 1.2v.6"/></svg>',
    copyContent: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="2.2" width="10" height="11.6" rx="1.5"/><path d="M5.5 5.5h5M5.5 8h5M5.5 10.5h3.2"/></svg>',
    reveal: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2 4.2A1.2 1.2 0 0 1 3.2 3h3.1l1.4 1.6h5.1A1.2 1.2 0 0 1 14 5.8v6.4a1.2 1.2 0 0 1-1.2 1.2H3.2A1.2 1.2 0 0 1 2 12.2V4.2Z"/></svg>',
    globe: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="5.8"/><path d="M2.4 8h11.2"/><path d="M8 2.2c1.7 1.6 2.5 3.6 2.5 5.8S9.7 12.2 8 13.8C6.3 12.2 5.5 10.2 5.5 8S6.3 3.8 8 2.2Z"/></svg>',
    chevron: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="m6 4 4 4-4 4"/></svg>',
  };

  const style = new CSSStyleSheet();
  style.replaceSync(options.css);

  let targetConfig = options.targets || { primaryEditorId: null, primaryTerminalId: null, editors: [], terminals: [] };
  let menu;
  let toast;
  let expiry = Date.now() + 15000;
  let serial = 0;

  function hasNonEmptySelectionOutside(el) {
    const sel = window.getSelection?.();
    if (!sel || sel.isCollapsed || !String(sel).trim()) return false;
    if (!el) return true;
    try {
      return !sel.containsNode(el, true);
    } catch {
      return false;
    }
  }

  function inspectElementForTarget(hit) {
    const lineAttr = options.attribute + '-line';
    hit.removeAttribute(options.attribute);
    hit.removeAttribute(lineAttr);
    hit.dispatchEvent(new Event(options.eventName, { bubbles: true, composed: true }));
    const fiberHref = hit.getAttribute(options.attribute);
    const fiberLine = hit.getAttribute(lineAttr);
    hit.removeAttribute(options.attribute);
    hit.removeAttribute(lineAttr);

    const candidates = [];
    const inScope = Boolean(hit.closest(scope));
    if (fiberHref) candidates.push({ value: fiberHref, startLine: fiberLine });
    for (const attr of ['href', 'data-uri', 'data-href', 'data-file-path', 'data-local-path']) {
      const value = hit.getAttribute(attr);
      if (value && value !== fiberHref) candidates.push({ value });
    }
    const title = hit.getAttribute('title');
    if (title && inScope && !hit.closest('pre')) candidates.push({ value: title });

    for (const { value, startLine } of candidates) {
      const parsed = parseLocalTarget(value, { startLine });
      if (parsed) {
        return {
          kind: 'local',
          ...parsed,
          likelyDir: /[\\/]$/.test(value) || !(parsed.path.split('\\').at(-1) || '').includes('.'),
          hit,
        };
      }
    }

    if (inScope) {
      for (const { value } of candidates) {
        const webUrl = parseExternalWebUrl(value);
        if (webUrl) {
          return {
            kind: 'web',
            url: webUrl,
            linkText: (hit.textContent || '').trim(),
            hit,
          };
        }
      }
    }
    return null;
  }

  function targetAt(eventTarget) {
    if (!(eventTarget instanceof Element)) return null;
    if (eventTarget.closest('input, textarea, [contenteditable="true"], [role="textbox"]')) return null;

    // 工具输出可以在 pre 内渲染真实胶囊；排除包在整个代码块外面的控件。
    const hit = eventTarget.closest(control);
    const pre = eventTarget.closest('pre');
    if (hit && (!pre || pre.contains(hit))) {
      const resolved = inspectElementForTarget(hit);
      if (resolved) return resolved;
    }

    // 2. 识别聊天正文/表格中的行内代码路径 `C:\...`（不拦截 <pre> 多行代码块与文本划词复制）
    const codeEl = eventTarget.closest('code');
    if (codeEl && !codeEl.closest('pre') && codeEl.closest(scope) && !hasNonEmptySelectionOutside(null)) {
      const rawCode = (codeEl.textContent || '').trim();
      if (rawCode.length >= 3 && rawCode.length <= 512 && !rawCode.includes('\n')) {
        const parsed = parseLocalTarget(rawCode);
        if (parsed) {
          return {
            kind: 'local',
            path: parsed.path,
            line: parsed.line,
            column: parsed.column,
            likelyDir: /[\\/]$/.test(rawCode) || !(parsed.path.split('\\').at(-1) || '').includes('.'),
            hit: codeEl,
          };
        }
      }
    }

    return null;
  }

  function createLayer(isMenu = false) {
    const host = document.createElement('div');
    if (isMenu) host.dataset.agyFileMenu = 'true';
    const root = host.attachShadow({ mode: 'closed' });
    root.adoptedStyleSheets = [style];
    document.documentElement.append(host);
    return { host, root };
  }

  function makeIcon(name) {
    const span = document.createElement('span');
    span.className = 'icon';
    span.setAttribute('aria-hidden', 'true');
    span.innerHTML = ICONS[name] || ICONS.file;
    return span;
  }

  function notify(message, error) {
    toast?.remove();
    const { host, root } = createLayer();
    toast = host;
    const node = document.createElement('div');
    node.className = error ? 'notice error' : 'notice';
    node.role = error ? 'alert' : 'status';
    node.textContent = message;
    root.append(node);
    setTimeout(() => host.remove(), error ? 5000 : 2100);
  }

  function dismiss(restoreFocus = false) {
    const previous = menu;
    menu = undefined;
    previous?.host.remove();
    if (restoreFocus) previous?.hit.focus?.({ preventScroll: true });
  }

  function buildLocalMenuModel(item) {
    const editors = targetConfig.editors || [];
    const terminals = targetConfig.terminals || [];
    const primaryEditor =
      editors.find(e => e.id === targetConfig.primaryEditorId) ||
      editors.find(e => e.id !== 'notepad') ||
      editors[0] ||
      null;
    const primaryTerminal =
      terminals.find(t => t.id === targetConfig.primaryTerminalId) ||
      terminals[0] ||
      null;

    const baseName = item.path.split('\\').filter(Boolean).at(-1) || item.path;
    const hasDot = baseName.includes('.');
    const canAssoc = !hasDot || canOpenByAssociation(item.path);
    const canCopy = canCopyText(item.path);

    // 构建 Codex 同款「打开方式 ▸」二级子菜单
    const submenuItems = [];
    if (editors.length) {
      submenuItems.push({ type: 'label', text: '编辑器' });
      for (const ed of editors) {
        submenuItems.push({
          type: 'action',
          label: ed.fullLabel || ed.label,
          icon: ed.icon || 'editor',
          checked: primaryEditor?.id === ed.id,
          disabled: false,
          payload: { action: 'openInTarget', targetId: ed.id, setPreferred: true, path: item.path, line: item.line, column: item.column },
        });
      }
    }
    if (terminals.length) {
      if (submenuItems.length) submenuItems.push({ type: 'sep' });
      submenuItems.push({ type: 'label', text: '在此目录打开终端' });
      for (const term of terminals) {
        submenuItems.push({
          type: 'action',
          label: term.fullLabel || term.label,
          icon: 'terminal',
          disabled: false,
          payload: { action: 'openInTarget', targetId: term.id, path: item.path },
        });
      }
    }
    if (submenuItems.length) submenuItems.push({ type: 'sep' });
    submenuItems.push({
      type: 'action',
      label: '选择其他应用…',
      icon: 'openWith',
      disabled: hasDot && !canAssoc,
      disabledHint: '可执行程序或脚本请使用编辑器打开',
      payload: { action: 'openWith', path: item.path },
    });

    const rows = [];
    // 1. 打开文件 / 打开文件夹
    rows.push({
      type: 'action',
      label: hasDot ? '打开文件' : '打开',
      icon: 'open',
      disabled: hasDot && !canAssoc,
      disabledHint: '出于安全考虑，可执行程序与脚本不直接启动，请使用编辑器打开',
      payload: { action: 'open', path: item.path },
    });

    // 2. 在 {首选编辑器} 中打开（Codex 标志性主操作，带行号直达）
    if (primaryEditor) {
      const lineSuffix = item.line ? ` (:${item.line})` : '';
      rows.push({
        type: 'action',
        label: `在 ${primaryEditor.label} 中打开${lineSuffix}`,
        icon: primaryEditor.icon || 'editor',
        disabled: false,
        payload: {
          action: 'openInTarget',
          targetId: primaryEditor.id,
          path: item.path,
          line: item.line,
          column: item.column,
        },
      });
    }

    // 3. 打开方式 ▸ (二级子菜单)
    rows.push({
      type: 'submenu',
      label: '打开方式',
      icon: 'openWith',
      items: submenuItems,
    });

    // 如果是明显无后缀目录，再在主菜单提供直达终端快捷项（与 Codex 文件夹右键一致）
    if (!hasDot && primaryTerminal) {
      rows.push({
        type: 'action',
        label: `在${primaryTerminal.label}中打开`,
        icon: 'terminal',
        disabled: false,
        payload: { action: 'openInTarget', targetId: primaryTerminal.id, path: item.path },
      });
    }

    rows.push({ type: 'sep' });

    // 4. 另存为…
    if (hasDot) {
      rows.push({
        type: 'action',
        label: '另存为…',
        icon: 'save',
        disabled: false,
        payload: { action: 'save', path: item.path },
      });
    }

    // 5. 复制路径
    rows.push({
      type: 'action',
      label: '复制路径',
      icon: 'copyPath',
      disabled: false,
      payload: { action: 'copyPath', path: item.path },
    });

    // 6. 复制文件内容
    if (canCopy || !hasDot) {
      rows.push({
        type: 'action',
        label: '复制文件内容',
        icon: 'copyContent',
        disabled: !canCopy,
        disabledHint: '此文件类型不支持按纯文本复制内容',
        payload: { action: 'copyContent', path: item.path },
      });
    }

    rows.push({ type: 'sep' });

    // 7. 在文件资源管理器中显示（Codex 官方中文文案）
    rows.push({
      type: 'action',
      label: '在文件资源管理器中显示',
      icon: 'reveal',
      disabled: false,
      payload: { action: 'reveal', path: item.path },
    });

    return {
      headerIcon: hasDot ? 'file' : 'reveal',
      headerName: baseName,
      headerTitle: item.path,
      lineBadge: item.line ? `L${item.line}` : null,
      rows,
    };
  }

  function buildWebMenuModel(item) {
    let hostLabel = item.url;
    try {
      const u = new URL(item.url);
      hostLabel = u.hostname + (u.pathname !== '/' ? u.pathname : '');
    } catch {}
    const rows = [
      {
        type: 'action',
        label: '在默认浏览器中打开',
        icon: 'globe',
        disabled: false,
        payload: { action: 'openUrl', url: item.url },
      },
      { type: 'sep' },
      {
        type: 'action',
        label: '复制链接地址',
        icon: 'copyPath',
        disabled: false,
        payload: { action: 'copyText', text: item.url, notice: '已复制链接地址' },
      },
    ];
    if (item.linkText && item.linkText !== item.url) {
      rows.push({
        type: 'action',
        label: '复制链接文本',
        icon: 'copyContent',
        disabled: false,
        payload: { action: 'copyText', text: item.linkText, notice: '已复制链接文本' },
      });
    }
    return {
      headerIcon: 'globe',
      headerName: hostLabel,
      headerTitle: item.url,
      lineBadge: null,
      rows,
    };
  }

  function positionBox(box, x, y) {
    const pad = 6;
    const left = Math.max(pad, Math.min(x, window.innerWidth - box.offsetWidth - pad));
    const top = Math.max(pad, Math.min(y, window.innerHeight - box.offsetHeight - pad));
    box.style.left = `${left}px`;
    box.style.top = `${top}px`;
  }

  function openMenu(event) {
    if (!event.isTrusted || Date.now() > expiry) return;
    if (menu && event.composedPath().includes(menu.host)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    const found = targetAt(event.composedPath()[0]);
    const submit = globalThis[options.binding];
    dismiss();
    if (!found || typeof submit !== 'function') return;

    const model = found.kind === 'web' ? buildWebMenuModel(found) : buildLocalMenuModel(found);
    const { host, root } = createLayer(true);
    menu = { host, hit: found.hit };

    const panel = document.createElement('div');
    panel.className = 'panel';
    panel.role = 'menu';
    panel.setAttribute('aria-label', '上下文操作菜单');

    const header = document.createElement('div');
    header.className = 'header';
    header.title = model.headerTitle;
    header.append(makeIcon(model.headerIcon));
    const headerName = document.createElement('span');
    headerName.className = 'header-name';
    headerName.textContent = model.headerName;
    header.append(headerName);
    if (model.lineBadge) {
      const badge = document.createElement('span');
      badge.className = 'line-badge';
      badge.textContent = model.lineBadge;
      header.append(badge);
    }
    panel.append(header);

    let activeSubmenu = null;
    let activeTrigger = null;
    let hideSubTimer = null;

    function closeSubmenu() {
      clearTimeout(hideSubTimer);
      activeSubmenu?.remove();
      activeSubmenu = null;
      if (activeTrigger) {
        activeTrigger.classList.remove('open');
        activeTrigger = null;
      }
    }

    function sendPayload(payload) {
      dismiss(true);
      submit(JSON.stringify({ id: ++serial, ...payload }));
    }

    function openSubmenuFor(triggerBtn, items, focusFirst = false) {
      clearTimeout(hideSubTimer);
      if (activeTrigger === triggerBtn && activeSubmenu) {
        if (focusFirst) activeSubmenu.querySelector('button.item:not(:disabled)')?.focus({ preventScroll: true });
        return;
      }
      closeSubmenu();
      activeTrigger = triggerBtn;
      triggerBtn.classList.add('open');

      const sub = document.createElement('div');
      sub.className = 'submenu';
      sub.role = 'menu';
      const subButtons = [];

      for (const entry of items) {
        if (entry.type === 'sep') {
          const s = document.createElement('div');
          s.className = 'sep';
          sub.append(s);
          continue;
        }
        if (entry.type === 'label') {
          const l = document.createElement('div');
          l.className = 'section-label';
          l.textContent = entry.text;
          sub.append(l);
          continue;
        }
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'item';
        btn.role = 'menuitem';
        btn.tabIndex = -1;
        btn.disabled = Boolean(entry.disabled);
        if (btn.disabled && entry.disabledHint) btn.title = entry.disabledHint;

        const lbl = document.createElement('span');
        lbl.className = 'label';
        lbl.textContent = entry.label;
        btn.append(makeIcon(entry.icon), lbl);

        if (entry.checked) {
          const right = document.createElement('span');
          right.className = 'right check';
          right.textContent = '✓';
          btn.append(right);
        }

        if (!btn.disabled) subButtons.push(btn);
        btn.addEventListener('click', click => {
          if (!click.isTrusted || Date.now() > expiry) return;
          sendPayload(entry.payload);
        });
        sub.append(btn);
      }

      sub.addEventListener('pointerenter', () => clearTimeout(hideSubTimer));
      sub.addEventListener('keydown', key => {
        const idx = subButtons.indexOf(root.activeElement);
        if (key.key === 'Escape') {
          key.stopPropagation();
          key.preventDefault();
          dismiss(true);
        } else if (key.key === 'ArrowLeft') {
          key.stopPropagation();
          key.preventDefault();
          const trg = activeTrigger;
          closeSubmenu();
          trg?.focus({ preventScroll: true });
        } else if (subButtons.length) {
          const next = {
            ArrowDown: (idx + 1) % subButtons.length,
            ArrowUp: (idx + subButtons.length - 1) % subButtons.length,
            Home: 0,
            End: subButtons.length - 1,
          }[key.key];
          if (next !== undefined) {
            key.stopPropagation();
            key.preventDefault();
            subButtons[next]?.focus({ preventScroll: true });
          }
        }
      });

      root.append(sub);
      activeSubmenu = sub;

      const tRect = triggerBtn.getBoundingClientRect();
      const pad = 6;
      let left = tRect.right + 4;
      if (left + sub.offsetWidth > window.innerWidth - pad) {
        left = Math.max(pad, tRect.left - sub.offsetWidth - 4);
      }
      const top = Math.max(pad, Math.min(tRect.top - 4, window.innerHeight - sub.offsetHeight - pad));
      sub.style.left = `${left}px`;
      sub.style.top = `${top}px`;

      if (focusFirst) subButtons[0]?.focus({ preventScroll: true });
    }

    const mainButtons = [];
    for (const row of model.rows) {
      if (row.type === 'sep') {
        const sep = document.createElement('div');
        sep.className = 'sep';
        panel.append(sep);
        continue;
      }

      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'item';
      button.role = 'menuitem';
      button.tabIndex = -1;
      button.disabled = Boolean(row.disabled);
      if (button.disabled && row.disabledHint) button.title = row.disabledHint;

      const labelSpan = document.createElement('span');
      labelSpan.className = 'label';
      labelSpan.textContent = row.label;
      button.append(makeIcon(row.icon), labelSpan);

      if (row.type === 'submenu') {
        button.setAttribute('aria-haspopup', 'menu');
        const right = document.createElement('span');
        right.className = 'right';
        right.innerHTML = ICONS.chevron;
        button.append(right);
        button._submenuItems = row.items;

        button.addEventListener('pointerenter', () => openSubmenuFor(button, row.items, false));
        button.addEventListener('pointerleave', () => {
          clearTimeout(hideSubTimer);
          hideSubTimer = setTimeout(() => closeSubmenu(), 160);
        });
        button.addEventListener('click', click => {
          if (!click.isTrusted) return;
          openSubmenuFor(button, row.items, true);
        });
      } else {
        button.addEventListener('pointerenter', () => {
          if (activeSubmenu) {
            clearTimeout(hideSubTimer);
            hideSubTimer = setTimeout(() => closeSubmenu(), 100);
          }
        });
        button.addEventListener('click', click => {
          if (!click.isTrusted || Date.now() > expiry) return;
          sendPayload(row.payload);
        });
      }

      if (!button.disabled) mainButtons.push(button);
      panel.append(button);
    }

    root.append(panel);

    panel.addEventListener('keydown', key => {
      const active = root.activeElement;
      const index = mainButtons.indexOf(active);
      if (key.key === 'Escape' || key.key === 'Tab') {
        key.stopPropagation();
        if (key.key === 'Escape') key.preventDefault();
        dismiss(true);
      } else if (key.key === 'ArrowRight' && active?._submenuItems) {
        key.stopPropagation();
        key.preventDefault();
        openSubmenuFor(active, active._submenuItems, true);
      } else if (mainButtons.length) {
        const next = {
          ArrowDown: (index + 1) % mainButtons.length,
          ArrowUp: (index + mainButtons.length - 1) % mainButtons.length,
          Home: 0,
          End: mainButtons.length - 1,
        }[key.key];
        if (next !== undefined) {
          key.stopPropagation();
          key.preventDefault();
          closeSubmenu();
          mainButtons[next]?.focus({ preventScroll: true });
        }
      }
    });

    const rect = found.hit.getBoundingClientRect();
    const keyboard = event.clientX === 0 && event.clientY === 0;
    const x = keyboard ? rect.left : event.clientX;
    const y = keyboard ? rect.bottom + 2 : event.clientY;
    positionBox(panel, x, y);
    event.preventDefault();
    event.stopImmediatePropagation();
    mainButtons[0]?.focus({ preventScroll: true });
  }

  const capture = { capture: true, signal: lifetime.signal };
  window.addEventListener('contextmenu', openMenu, capture);
  window.addEventListener('keydown', event => {
    if (!menu || event.key !== 'Escape' || !event.isTrusted) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    dismiss(true);
  }, capture);
  window.addEventListener('pointerdown', event => {
    if (menu && !event.composedPath().includes(menu.host)) dismiss();
  }, capture);
  window.addEventListener('blur', () => dismiss(), { signal: lifetime.signal });
  window.addEventListener('resize', () => dismiss(), capture);
  const watchdog = setInterval(() => {
    if (Date.now() > expiry) dismiss();
  }, 2500);

  globalThis.agyFileMenu = {
    instance: options.instance,
    alive() {
      expiry = Date.now() + 15000;
    },
    setTargets(nextTargets) {
      if (nextTargets && typeof nextTargets === 'object') targetConfig = nextTargets;
    },
    notify,
    dispose() {
      lifetime.abort();
      clearInterval(watchdog);
      dismiss();
      toast?.remove();
      delete globalThis.agyFileMenu;
    },
  };
}
