/**
 * 除 Node 端使用的 parseLocalPath 外，这些函数经 `.toString()` 注入浏览器，
 * 函数体须自包含，不能引用模块级常量或辅助函数。
 */

export function parseLocalTarget(input, hint = undefined) {
  function parseLineAndColumn(rawLine, rawCol, zeroBased = false) {
    if (rawLine == null || rawLine === '' || rawLine === 'undefined') return null;
    const parsedLine = Number.parseInt(String(rawLine), 10);
    if (!Number.isInteger(parsedLine) || parsedLine < (zeroBased ? 0 : 1)) return null;
    const line = zeroBased ? parsedLine + 1 : parsedLine;
    const parsedCol =
      rawCol != null && rawCol !== '' && rawCol !== 'undefined' ? Number.parseInt(String(rawCol), 10) : 1;
    const column = Number.isInteger(parsedCol) && parsedCol >= 1 ? parsedCol : 1;
    return { line, column };
  }

  function extractHashLocation(hash, zeroBasedHint = false) {
    if (!hash) return null;
    const clean = hash.replace(/^#/, '');
    const m = clean.match(/^L(\d+)(?:C(\d+))?(?:-L?\d+(?:C\d+)?)?$/i);
    if (!m) return null;
    const rawLine = Number.parseInt(m[1], 10);
    const isZero = zeroBasedHint || rawLine === 0;
    return parseLineAndColumn(rawLine, m[2], isZero);
  }

  if (typeof input !== 'string' || input.length > 4096 || /[\u0000-\u001f]/.test(input)) return null;
  let raw = input.trim();
  if (!raw) return null;

  let location = parseLineAndColumn(hint?.startLine, hint?.column, false);

  try {
    if (/^file:\/\//i.test(raw)) {
      if (/[\\/](?:\.|%2e){1,2}(?=[\\/]|$)/i.test(raw.split(/[?#]/, 1)[0])) return null;
      const url = new URL(raw);
      if (url.hostname) return null;
      if (/%2f|%5c/i.test(url.pathname)) return null;
      if (!location && url.hash) {
        const encodedDrive = /^\/[a-z]%3a\//i.test(url.pathname);
        location = extractHashLocation(
          decodeURIComponent(url.hash),
          encodedDrive && /^#L0(?:\D|$)/i.test(url.hash),
        );
      }
      raw = decodeURIComponent(url.pathname).replace(/^\/(?=[a-z]:[\\/])/i, '');
    } else if (/^(?:sidecar|plugin):\/\//i.test(raw)) {
      const url = new URL(raw);
      const office =
        url.protocol === 'sidecar:' && url.hostname === 'office-viewer' && url.pathname === '/viewer/ui.html';
      const officePane =
        url.protocol === 'plugin:' &&
        /^office-viewer--viewer-\d+$/.test(url.hostname) &&
        url.pathname === '/ui.html';
      if (!office && !officePane) return null;
      raw = url.searchParams.get('path') || '';
    } else if (/^https?:\/\/127\.0\.0\.1:19821\/go\?/i.test(raw)) {
      const url = new URL(raw);
      raw = url.searchParams.get('p') || '';
    }
  } catch {
    return null;
  }

  const hashIdx = raw.indexOf('#L');
  if (hashIdx > 2 && /^[a-z]:[\\/]/i.test(raw)) {
    const hashPart = raw.slice(hashIdx);
    if (/^#L\d+(?:C\d+)?(?:-L?\d+(?:C\d+)?)?$/i.test(hashPart)) {
      if (!location) location = extractHashLocation(hashPart, false);
      raw = raw.slice(0, hashIdx);
    }
  }

  if (!/^[a-z]:[\\/]/i.test(raw)) return null;
  const drive = raw.slice(0, 2).toUpperCase();
  let tail = raw.slice(2);

  const locSuffix = tail.match(/:(\d+)(?::(\d+))?$/);
  if (locSuffix) {
    if (!location) location = parseLineAndColumn(locSuffix[1], locSuffix[2], false);
    tail = tail.slice(0, -locSuffix[0].length);
  }

  tail = tail.replace(/\//g, '\\');
  if (/[\u0000-\u001f<>:"|?*]/.test(tail)) return null;

  const isRootOnly = /^\\+$/.test(tail);
  const parts = tail.split('\\').filter(Boolean);
  if (!isRootOnly && parts.length === 0) return null;

  for (const part of parts) {
    if (part === '.' || part === '..') return null;
    if (/[. ]$/.test(part)) return null;
    if (/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:[ .]|$)/i.test(part)) return null;
  }

  const normalizedPath = isRootOnly ? `${drive}\\` : `${drive}\\${parts.join('\\')}`;
  return {
    path: normalizedPath,
    line: location?.line ?? null,
    column: location?.column ?? null,
  };
}

export function parseLocalPath(input) {
  return parseLocalTarget(input)?.path ?? null;
}

export function parseExternalWebUrl(input) {
  if (typeof input !== 'string' || input.length > 4096 || /[\u0000-\u001f]/.test(input)) return null;
  const trimmed = input.trim();
  if (!/^https?:\/\//i.test(trimmed)) return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    const host = url.hostname.toLowerCase();
    if (!host || host === '127.0.0.1' || host === 'localhost' || host === '[::1]') return null;
    return url.href;
  } catch {
    return null;
  }
}

export function canOpenByAssociation(filePath) {
  const BLOCKED_OPEN_EXT =
    /\.(?:exe|msi|msp|mst|bat|cmd|com|scr|pif|vbs|vbe|js|jse|wsf|wsh|ps1|psm1|psd1|hta|cpl|jar|lnk|url|reg|inf|scf|dll|sys|drv)$/i;
  if (typeof filePath !== 'string' || !filePath) return false;
  if (BLOCKED_OPEN_EXT.test(filePath)) return false;
  const base = filePath.split('\\').filter(Boolean).at(-1) || '';
  return base.includes('.');
}

export function canCopyText(filePath) {
  const TEXT_COPY_EXT =
    /\.(?:docx|txt|log|md|markdown|rst|adoc|csv|tsv|jsonl?|ndjson|xml|plist|ya?ml|toml|ini|cfg|conf|env|properties|html?|htm|xhtml|css|scss|sass|less|jsx?|tsx?|mjs|cjs|vue|svelte|astro|py|pyi|ipynb|ps1|psm1|sh|bash|zsh|fish|bat|cmd|go|mod|sum|rs|java|kt|kts|scala|groovy|gradle|c|h|cc|cpp|cxx|hpp|hxx|inl|cs|fs|vb|rb|erb|php|lua|pl|pm|sql|r|rmd|jl|m|mlx|swift|dart|zig|nim|v|ex|exs|erl|hrl|hs|clj|lisp|el|vim|proto|graphql|gql|prisma|tf|hcl|cmake|mk|svg|tex|sty|cls|bib)$/i;
  const TEXT_COPY_BASENAME =
    /(?:^|\\)(?:makefile|gnumakefile|dockerfile|containerfile|vagrantfile|jenkinsfile|procfile|gemfile|rakefile|podfile|justfile|cmakelists\.txt|readme|license|copying|changelog|authors|notice|\.gitignore|\.gitattributes|\.gitmodules|\.editorconfig|\.npmrc|\.nvmrc|\.prettierrc|\.eslintrc|\.babelrc)$/i;
  if (typeof filePath !== 'string' || !filePath) return false;
  return TEXT_COPY_EXT.test(filePath) || TEXT_COPY_BASENAME.test(filePath);
}
