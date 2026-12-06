// Virtual ES Module & JSX/TSX Bundler for Vite React, Create React App (CRA), and WebIDE Projects
// Supports nested folders inside src/, default & named imports/exports, relative paths (./, ../),
// @/ alias -> /src/, CSS/SCSS imports, Tailwind CSS, SVG & image imports, JSON imports,
// dynamic external npm package loading via esm.sh, and Blob-safe React Router!

function escapeScriptTag(str = '') {
  return String(str).replace(/<\/script>/gi, '<\\/script>');
}

function svgToDataUri(svgContent = '') {
  const trimmed = String(svgContent).trim();
  if (trimmed.startsWith('data:image/')) return trimmed;
  return `data:image/svg+xml;utf8,${encodeURIComponent(trimmed)}`;
}

const DEFAULT_VITE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="6" fill="#526F91"/><path d="M10 16l4 4 8-8" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round"/></svg>`;

export function buildReactPreviewHtml(files = {}) {
  const virtualFiles = {};
  const imageMap = {};
  let usesTailwind = false;

  // Check package.json dependencies for tailwindcss & package hints
  let pkgDependencies = {};
  if (files['package.json']?.content && !files['package.json']?.isEducational) {
    try {
      const parsedPkg = JSON.parse(files['package.json'].content);
      pkgDependencies = {
        ...(parsedPkg.dependencies || {}),
        ...(parsedPkg.devDependencies || {}),
      };
      if (pkgDependencies.tailwindcss || pkgDependencies['@tailwindcss/vite']) {
        usesTailwind = true;
      }
    } catch {
      // ignore malformed package.json
    }
  }

  Object.entries(files).forEach(([rawPath, fileObj]) => {
    if (!fileObj || fileObj.isFolderKeep) return;
    const normPath = '/' + rawPath.replace(/^\/+/, '');
    if (normPath.startsWith('/node_modules/')) return;

    if (fileObj.isImage && fileObj.url) {
      imageMap[rawPath] = fileObj.url;
      imageMap[normPath] = fileObj.url;
      const leaf = rawPath.split('/').pop();
      if (leaf) imageMap[leaf] = fileObj.url;
      if (normPath.startsWith('/public/')) {
        const rootPublicAlias = normPath.slice('/public'.length);
        imageMap[rootPublicAlias] = fileObj.url;
        virtualFiles[rootPublicAlias] = { type: 'image', url: fileObj.url };
      }
      virtualFiles[normPath] = {
        type: 'image',
        url: fileObj.url,
      };
      return;
    }

    // Handle .svg files as importable image URLs (just like Vite `import reactLogo from './assets/react.svg'`)
    if (normPath.toLowerCase().endsWith('.svg')) {
      const dataUrl = svgToDataUri(fileObj.content || DEFAULT_VITE_SVG);
      imageMap[rawPath] = dataUrl;
      imageMap[normPath] = dataUrl;
      if (normPath.startsWith('/public/')) {
        const rootPublicAlias = normPath.slice('/public'.length);
        imageMap[rootPublicAlias] = dataUrl;
        virtualFiles[rootPublicAlias] = { type: 'image', url: dataUrl };
      }
      virtualFiles[normPath] = {
        type: 'image',
        url: dataUrl,
      };
      return;
    }

    // Skip purely educational config files from runtime module bundle (except index.html shell)
    if (
      fileObj.isEducational &&
      normPath !== '/index.html' &&
      !normPath.startsWith('/public/')
    ) {
      return;
    }

    const content = fileObj.content || '';
    if (
      (normPath.endsWith('.css') || normPath.endsWith('.scss')) &&
      (content.includes('@tailwind') || content.includes('tailwindcss'))
    ) {
      usesTailwind = true;
    }

    virtualFiles[normPath] = {
      type: 'code',
      content,
    };
  });

  // Fallback /vite.svg if referenced by default Vite starter projects
  if (!virtualFiles['/vite.svg']) {
    const fallbackSvgUrl = svgToDataUri(DEFAULT_VITE_SVG);
    virtualFiles['/vite.svg'] = { type: 'image', url: fallbackSvgUrl };
    imageMap['/vite.svg'] = fallbackSvgUrl;
  }

  // Prepare HTML shell (strip Vite/CRA module script tags since our virtual bundler boots entry)
  let rawHtml =
    files['index.html']?.content ||
    files['public/index.html']?.content ||
    '<!DOCTYPE html><html><head><meta charset="UTF-8" /></head><body><div id="root"></div></body></html>';

  rawHtml = rawHtml
    .replace(/%PUBLIC_URL%/g, '')
    .replace(
      /<script\b[^>]*src=['"][^'"]*(?:main|index)\.(?:jsx|tsx|js|ts)['"][^>]*>\s*<\/script>/gi,
      ''
    );

  // Ensure a #root mount point exists in rawHtml
  if (!/id=['"]root['"]/i.test(rawHtml)) {
    if (/<\/body>/i.test(rawHtml)) {
      rawHtml = rawHtml.replace(/<\/body>/i, '<div id="root"></div></body>');
    } else {
      rawHtml += '<div id="root"></div>';
    }
  }

  // Determine entry module (supports Vite JSX/TSX, Create React App src/index.js, and legacy flat projects)
  const entryCandidates = [
    '/src/main.jsx',
    '/src/main.tsx',
    '/src/index.jsx',
    '/src/index.tsx',
    '/src/index.js',
    '/src/main.js',
    '/index.jsx',
    '/main.jsx',
    '/index.js',
    '/src/App.jsx',
    '/src/App.tsx',
    '/src/App.js',
    '/App.jsx',
  ];
  const entryPath =
    entryCandidates.find((c) => Boolean(virtualFiles[c])) ||
    Object.keys(virtualFiles).find((k) => /\.(jsx|tsx|js|ts)$/.test(k)) ||
    '/src/main.jsx';

  const legacyGlobalCss =
    (!virtualFiles['/src/main.jsx'] &&
      !virtualFiles['/src/index.js'] &&
      (files['style.css']?.content || files['styles.css']?.content)) ||
    '';

  const serializedFs = escapeScriptTag(JSON.stringify(virtualFiles));
  const serializedImages = escapeScriptTag(JSON.stringify(imageMap));
  const serializedPkgDeps = escapeScriptTag(JSON.stringify(pkgDependencies));

  const tailwindTag = usesTailwind
    ? '<script src="https://cdn.tailwindcss.com"></script>'
    : '';

  return `${rawHtml}
${tailwindTag}
<style id="__legacy_global_css__">${legacyGlobalCss}</style>
<style>
  #__ide_error_overlay__ {
    display: none;
    position: fixed;
    inset: 12px;
    z-index: 99999;
    background: rgba(23, 31, 41, 0.98);
    color: #e6ebf1;
    border: 1px solid #cf7e7c;
    border-radius: 8px;
    padding: 18px 20px;
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    overflow: auto;
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.35);
  }
  #__ide_error_overlay__ h3 {
    color: #f87171;
    margin: 0 0 8px 0;
    font-size: 14px;
    font-family: system-ui, sans-serif;
  }
  #__ide_error_overlay__ pre {
    margin: 0;
    font-size: 12px;
    line-height: 1.6;
    white-space: pre-wrap;
    word-break: break-word;
    color: #fecaca;
  }
</style>
<div id="__ide_error_overlay__">
  <h3 id="__ide_error_title__">Compile / Runtime Error</h3>
  <pre id="__ide_error_body__"></pre>
</div>

<script type="importmap">
{
  "imports": {
    "react": "https://esm.sh/react@18.3.1",
    "react-dom": "https://esm.sh/react-dom@18.3.1",
    "react-dom/client": "https://esm.sh/react-dom@18.3.1/client",
    "react/jsx-runtime": "https://esm.sh/react@18.3.1/jsx-runtime"
  }
}
</script>

<script src="https://unpkg.com/@babel/standalone/babel.min.js"></script>

<script>
  (function() {
    const sendConsole = (level, args) => {
      try {
        const formatted = Array.from(args).map((item) => {
          if (item instanceof Error) return item.stack || item.message;
          if (typeof item === 'object' && item !== null) {
            try { return JSON.stringify(item, null, 2); } catch { return String(item); }
          }
          return String(item);
        });
        window.parent.postMessage({ type: 'IDE_CONSOLE', level, messages: formatted }, '*');
      } catch (_) {}
    };

    ['log', 'info', 'warn', 'error'].forEach((lvl) => {
      const orig = console[lvl];
      console[lvl] = function(...args) {
        sendConsole(lvl, args);
        orig.apply(console, args);
      };
    });

    window.__showIdeError = function(title, err) {
      const box = document.getElementById('__ide_error_overlay__');
      const t = document.getElementById('__ide_error_title__');
      const b = document.getElementById('__ide_error_body__');
      const msg = err instanceof Error ? (err.message + (err.stack ? '\\n\\n' + err.stack : '')) : String(err);
      if (box && t && b) {
        t.textContent = title || 'Runtime Error';
        b.textContent = msg;
        box.style.display = 'block';
      }
      sendConsole('error', [title + ': ' + (err?.message || err)]);
    };

    window.addEventListener('error', (e) => {
      window.__showIdeError('Runtime Error', e.error || e.message);
    });
    window.addEventListener('unhandledrejection', (e) => {
      window.__showIdeError('Unhandled Promise Rejection', e.reason);
    });
  })();
</script>

<script type="module">
  import * as ReactPkg from 'react';
  import * as ReactDOMPkg from 'react-dom';
  import * as ReactDOMClientPkg from 'react-dom/client';

  const React = ReactPkg.default || ReactPkg;
  window.React = React;
  window.process = window.process || { env: { NODE_ENV: 'development', PUBLIC_URL: '' } };

  const VFS = ${serializedFs};
  const IMAGES = ${serializedImages};
  const PKG_DEPS = ${serializedPkgDeps};
  const ENTRY = ${JSON.stringify(entryPath)};

  const externalRegistry = {
    'react': ReactPkg.default ? { ...ReactPkg, __esModule: true, default: ReactPkg.default } : { ...ReactPkg, __esModule: true, default: ReactPkg },
    'react-dom': ReactDOMPkg.default ? { ...ReactDOMPkg, __esModule: true, default: ReactDOMPkg.default } : { ...ReactDOMPkg, __esModule: true, default: ReactDOMPkg },
    'react-dom/client': ReactDOMClientPkg,
  };

  // Scan student source files for bare external npm imports (e.g. axios, lucide-react, react-icons/fa, framer-motion, react-router-dom)
  // so extracted ZIP projects without node_modules automatically resolve their npm packages from esm.sh!
  const discoveredSpecs = new Set();
  const importRegex = /(?:import\\s+(?:[^'"]+\\s+from\\s+)?|export\\s+[^'"]+\\s+from\\s+|require\\s*\\(\\s*)['"]([^'"]+)['"]/g;

  Object.entries(VFS).forEach(([filePath, fileEntry]) => {
    if (fileEntry.type !== 'code' || !/\\.(jsx?|tsx?|mjs|cjs)$/.test(filePath)) return;
    let match;
    while ((match = importRegex.exec(fileEntry.content)) !== null) {
      const spec = match[1].trim();
      if (
        !spec ||
        spec.startsWith('./') ||
        spec.startsWith('../') ||
        spec.startsWith('/') ||
        spec.startsWith('@/') ||
        spec.endsWith('.css') ||
        spec.endsWith('.scss') ||
        spec.endsWith('.svg') ||
        spec.endsWith('.png') ||
        spec.endsWith('.jpg') ||
        spec.endsWith('.jpeg') ||
        spec.endsWith('.webp') ||
        externalRegistry[spec]
      ) {
        continue;
      }
      discoveredSpecs.add(spec);
    }
  });

  if (discoveredSpecs.size > 0) {
    await Promise.all(
      Array.from(discoveredSpecs).map(async (spec) => {
        try {
          // Determine root package name (e.g. '@mui/material/Button' -> '@mui/material', 'react-icons/fa' -> 'react-icons')
          const parts = spec.split('/');
          const pkgName = spec.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
          const subPath = spec.slice(pkgName.length);
          const rawVer = PKG_DEPS[pkgName] ? String(PKG_DEPS[pkgName]).replace(/^[~^>=<\\s]+/, '') : '';
          const versionSegment = rawVer && /^\\d/.test(rawVer) ? '@' + rawVer : '';
          const cdnUrl = \`https://esm.sh/\${pkgName}\${versionSegment}\${subPath}?deps=react@18.3.1,react-dom@18.3.1\`;

          const mod = await import(cdnUrl);
          if (spec === 'react-router-dom' && (window.location.protocol === 'blob:' || window.location.protocol === 'about:')) {
            // Inside a Blob URL iframe, pathname is a UUID rather than '/', so BrowserRouter won't match <Route path="/" />.
            // Transparently aliasing BrowserRouter to MemoryRouter ensures multi-page React Router student apps render '/' out-of-the-box!
            externalRegistry[spec] = {
              ...mod,
              BrowserRouter: mod.MemoryRouter || mod.BrowserRouter,
              __esModule: true,
              default: mod.default || mod,
            };
          } else {
            externalRegistry[spec] = mod.default
              ? { ...mod, __esModule: true, default: mod.default }
              : { ...mod, __esModule: true, default: mod };
          }
        } catch (cdnErr) {
          console.warn(\`Could not load external package "\${spec}" from CDN:\`, cdnErr.message);
        }
      })
    );
  }

  function normalizePath(parts) {
    const stack = [];
    for (const part of parts) {
      if (!part || part === '.') continue;
      if (part === '..') stack.pop();
      else stack.push(part);
    }
    return '/' + stack.join('/');
  }

  function resolveModulePath(fromFile, request) {
    let basePath = request.trim();
    if (basePath.startsWith('@/')) {
      basePath = '/src/' + basePath.slice(2);
    } else if (basePath.startsWith('/')) {
      basePath = normalizePath(basePath.split('/'));
    } else if (basePath.startsWith('./') || basePath.startsWith('../')) {
      const dirParts = fromFile.split('/').slice(0, -1);
      basePath = normalizePath([...dirParts, ...basePath.split('/')]);
    } else {
      return { external: true, id: basePath };
    }

    const candidates = [
      basePath,
      basePath + '.jsx',
      basePath + '.tsx',
      basePath + '.js',
      basePath + '.ts',
      basePath + '.json',
      basePath + '.css',
      basePath + '.scss',
      basePath + '.svg',
      basePath + '/index.jsx',
      basePath + '/index.tsx',
      basePath + '/index.js',
      basePath + '/index.ts',
      '/public' + basePath,
    ];

    for (const c of candidates) {
      if (VFS[c]) return { external: false, id: c };
    }
    throw new Error(\`Cannot find module "\${request}" imported from "\${fromFile.slice(1)}"\`);
  }

  const moduleCache = {};
  const injectedStyles = new Set();

  function cleanTailwindDirectives(cssText = '') {
    return cssText
      .replace(/@tailwind\\s+(?:base|components|utilities)\\s*;/g, '')
      .replace(/@import\\s+['"]tailwindcss['"]\\s*;/g, '');
  }

  function requireVirtual(fromFile, request) {
    if (externalRegistry[request]) {
      return externalRegistry[request];
    }

    const resolved = resolveModulePath(fromFile, request);
    if (resolved.external) {
      throw new Error(
        \`External package "\${resolved.id}" could not be loaded. Check package spelling or internet connection.\`
      );
    }

    const targetPath = resolved.id;
    if (moduleCache[targetPath]) {
      return moduleCache[targetPath].exports;
    }

    const entry = VFS[targetPath];
    if (entry.type === 'image') {
      const mod = { exports: { __esModule: true, default: entry.url } };
      moduleCache[targetPath] = mod;
      return mod.exports;
    }

    if (targetPath.endsWith('.css') || targetPath.endsWith('.scss')) {
      if (!injectedStyles.has(targetPath)) {
        const styleEl = document.createElement('style');
        styleEl.setAttribute('data-file', targetPath);
        styleEl.textContent = cleanTailwindDirectives(entry.content);
        document.head.appendChild(styleEl);
        injectedStyles.add(targetPath);
      }
      const mod = { exports: {} };
      moduleCache[targetPath] = mod;
      return mod.exports;
    }

    if (targetPath.endsWith('.json')) {
      const parsed = JSON.parse(entry.content || '{}');
      const mod = { exports: { __esModule: true, default: parsed, ...parsed } };
      moduleCache[targetPath] = mod;
      return mod.exports;
    }

    let compiledCode = '';
    try {
      const preprocessed = entry.content.replace(
        /import\\.meta\\.env/g,
        '({ MODE: "development", DEV: true, PROD: false, BASE_URL: "/", VITE_APP_NAME: "React App" })'
      );
      const isTs = targetPath.endsWith('.ts') || targetPath.endsWith('.tsx');
      const presets = [
        ['react', { runtime: 'classic' }],
        ['env', { modules: 'commonjs' }],
      ];
      if (isTs) {
        presets.unshift(['typescript', { isTSX: targetPath.endsWith('.tsx'), allExtensions: true }]);
      }
      compiledCode = window.Babel.transform(preprocessed, {
        filename: targetPath.slice(1),
        presets,
      }).code;
    } catch (compileErr) {
      compileErr.message = \`[\${targetPath.slice(1)}] \\n\` + compileErr.message;
      throw compileErr;
    }

    const mod = { exports: {} };
    moduleCache[targetPath] = mod;

    const localRequire = (req) => requireVirtual(targetPath, req);
    const fn = new Function('module', 'exports', 'require', 'React', compiledCode);
    fn(mod, mod.exports, localRequire, React);
    return mod.exports;
  }

  try {
    // Legacy flat React assignment compatibility: if /index.jsx doesn't import App, expose global App
    if (ENTRY === '/index.jsx' && VFS['/App.jsx'] && !/import\\s+.*App/.test(VFS['/index.jsx'].content)) {
      const appMod = requireVirtual('/', './App.jsx');
      window.App = appMod.default || appMod.App || appMod;
    }

    const entryExports = requireVirtual('/', '.' + ENTRY);

    // If project only had App.jsx/App.tsx/App.js without main.jsx/index.js, mount it automatically
    if (/App\\.(jsx?|tsx?)$/.test(ENTRY) && document.getElementById('root')?.innerHTML === '') {
      const RootComp = entryExports.default || entryExports.App;
      if (typeof RootComp === 'function') {
        ReactDOMClientPkg.createRoot(document.getElementById('root')).render(React.createElement(RootComp));
      }
    }
  } catch (err) {
    window.__showIdeError('React Build / Runtime Error', err);
  }
</script>`;
}
