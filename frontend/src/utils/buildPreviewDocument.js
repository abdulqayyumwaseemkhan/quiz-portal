// Builds self-contained HTML documents for the Live Code Preview iframe.
// Used during quiz attempts (QuizAttemptPage) and in the admin grading studio (AdminResultsPage).
//
// React preview notes:
// - Handles single-line & multi-line `import ... from '...'` statements.
// - Handles `export default function App`, `export default App`, `export default () => ...`, etc.
// - Exposes common React hooks (useState, useEffect, ...) as globals so destructured
//   named imports such as `import { useState } from 'react'` keep working after stripping.
// - Compiles with Babel inside a try/catch and renders errors in an overlay instead of a blank iframe.

const REACT_GLOBAL_HELPERS = [
  'useState',
  'useEffect',
  'useLayoutEffect',
  'useRef',
  'useMemo',
  'useCallback',
  'useReducer',
  'useContext',
  'createContext',
  'useId',
  'useTransition',
  'useDeferredValue',
  'useSyncExternalStore',
  'useImperativeHandle',
  'useInsertionEffect',
  'startTransition',
  'Fragment',
  'StrictMode',
  'Suspense',
  'lazy',
  'memo',
  'forwardRef',
  'createElement',
  'cloneElement',
  'isValidElement',
  'Component',
  'PureComponent',
];

function safeJsonForScript(value) {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

function prepareReactSource(rawCode) {
  let code = String(rawCode || '').replace(/\r\n?/g, '\n');
  const candidateNames = [];
  let usedAnonymousDefault = false;

  const addCandidate = (name) => {
    if (name && !candidateNames.includes(name)) candidateNames.push(name);
  };

  // Side-effect imports: import './styles.css';
  code = code.replace(/^[ \t]*import\s+['"][^'"]+['"]\s*;?[ \t]*$/gm, '');

  // Standard imports, both single-line and multi-line:
  // import React, { useState, useEffect } from 'react';
  // import React, {
  //   useState
  // } from 'react';
  code = code.replace(
    /^[ \t]*import\s+(?:[\w*{}\s,$]+?\s+from\s+)?['"][^'"]+['"]\s*;?[ \t]*$/gm,
    ''
  );

  // export default function App / class App / async function App
  code = code.replace(
    /export\s+default\s+(async\s+function|function|class)\s+([A-Za-z_$][\w$]*)/g,
    (_m, kw, name) => {
      addCandidate(name);
      return `${kw} ${name}`;
    }
  );

  // export default function ( ... anonymous
  code = code.replace(/export\s+default\s+(async\s+function|function)\s*\(/g, (_m, kw) => {
    usedAnonymousDefault = true;
    return `const __PreviewDefaultExport__ = ${kw}(`;
  });

  // export default class { ... anonymous
  code = code.replace(/export\s+default\s+class\s*\{/g, () => {
    usedAnonymousDefault = true;
    return 'const __PreviewDefaultExport__ = class {';
  });

  // export default App; (identifier)
  code = code.replace(
    /export\s+default\s+([A-Za-z_$][\w$]*)(?![.\w$])\s*;?/g,
    (_m, name) => {
      addCandidate(name);
      return '';
    }
  );

  // Remaining: export default <expression> (arrow / call / JSX)
  if (/export\s+default\s+/.test(code)) {
    usedAnonymousDefault = true;
    code = code.replace(/export\s+default\s+/, 'const __PreviewDefaultExport__ = ');
  }

  // Named export lists: export { App };
  code = code.replace(
    /^[ \t]*export\s*\{[^}]*\}\s*(?:from\s*['"][^'"]+['"])?\s*;?[ \t]*$/gm,
    ''
  );

  // Re-exports: export * from '...';
  code = code.replace(
    /^[ \t]*export\s*\*\s*(?:as\s+[A-Za-z_$][\w$]*\s*)?from\s*['"][^'"]+['"]\s*;?[ \t]*$/gm,
    ''
  );

  // Inline named exports: export const / function / class ...
  code = code.replace(
    /^[ \t]*export\s+(?=(?:const|let|var|function|class|async\s+function)\b)/gm,
    ''
  );

  // Always allow the conventional `App` component as a fallback candidate.
  addCandidate('App');

  return { code, candidateNames, usedAnonymousDefault };
}

function buildReactDocument(rawCode) {
  const { code: userCode, candidateNames, usedAnonymousDefault } = prepareReactSource(rawCode);
  const hasOwnMount = /ReactDOM\s*\.\s*(?:createRoot|render)\s*\(/.test(userCode);

  const resolveCandidates = candidateNames
    .map((name) => `if (typeof ${name} !== 'undefined') return ${name};`)
    .join('\n        ');
  const anonymousCandidate = usedAnonymousDefault
    ? 'if (typeof __PreviewDefaultExport__ !== "undefined") return __PreviewDefaultExport__;'
    : '';

  const mountSnippet = hasOwnMount
    ? ''
    : `
      var __resolvePreviewRoot = function () {
        ${resolveCandidates}
        ${anonymousCandidate}
        return null;
      };
      var __PreviewRootComp = __resolvePreviewRoot();
      if (__PreviewRootComp) {
        var __previewMountEl = document.getElementById('root');
        if (__previewMountEl) {
          ReactDOM.createRoot(__previewMountEl).render(
            React.createElement(__PreviewErrorBoundary, null, React.createElement(__PreviewRootComp))
          );
        }
      } else {
        window.__previewShowError(
          'Preview Error',
          new Error('No React component found. Define a component named App or use export default.')
        );
      }`;

  const fullSource = `(function () {
  var React = window.React;
  var ReactDOM = window.ReactDOM;
  var HOOKS = ${JSON.stringify(REACT_GLOBAL_HELPERS)};
  for (var i = 0; i < HOOKS.length; i++) {
    var hookName = HOOKS[i];
    if (React && typeof React[hookName] !== 'undefined') {
      window[hookName] = React[hookName];
    }
  }

  class __PreviewErrorBoundary extends React.Component {
    constructor(props) {
      super(props);
      this.state = { error: null };
    }
    static getDerivedStateFromError(error) {
      return { error: error };
    }
    componentDidCatch(error) {
      window.__previewShowError('Runtime Error', error);
    }
    render() {
      if (this.state && this.state.error) {
        return React.createElement(
          'div',
          {
            style: {
              color: '#b91c1c',
              fontFamily: 'ui-monospace, Menlo, Consolas, monospace',
              fontSize: '12px',
              padding: '10px',
              whiteSpace: 'pre-wrap',
            },
          },
          'Runtime Error: ' + (this.state.error.message || String(this.state.error))
        );
      }
      return this.props.children;
    }
  }

  try {
    ${userCode}
    ${mountSnippet}
  } catch (e) {
    window.__previewShowError('Runtime Error', e);
  }
})();`;

  return `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <script src="https://unpkg.com/react@18.3.1/umd/react.production.min.js"></script>
    <script src="https://unpkg.com/react-dom@18.3.1/umd/react-dom.production.min.js"></script>
    <script src="https://unpkg.com/@babel/standalone@7.26.4/babel.min.js"></script>
    <script src="https://cdn.tailwindcss.com/3.4.17"></script>
    <style>
      body { font-family: sans-serif; padding: 12px; margin: 0; background: #fff; color: #111; }
      #__preview_error__ {
        position: fixed; inset: 0; z-index: 99999; display: none; overflow: auto; padding: 14px;
        background: #fff5f5; color: #b91c1c; border: 2px solid #f87171; box-sizing: border-box;
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        font-size: 12px; line-height: 1.5; white-space: pre-wrap;
      }
    </style>
  </head>
  <body>
    <div id="root"></div>
    <div id="__preview_error__"></div>
    <script>
      window.__previewShowError = function (title, err) {
        var box = document.getElementById('__preview_error__');
        var msg;
        try {
          msg = err && err.message
            ? err.message + (err.stack ? '\\n\\n' + err.stack : '')
            : String(err);
        } catch (e) {
          msg = String(err);
        }
        if (box) {
          box.textContent = title + ': ' + msg;
          box.style.display = 'block';
        }
      };
      window.addEventListener('error', function (e) {
        if (e && (e.error || e.message)) {
          window.__previewShowError('Runtime Error', e.error || e.message);
        }
      });
      window.addEventListener('unhandledrejection', function (e) {
        window.__previewShowError('Unhandled Promise Rejection', e.reason);
      });
    </script>
    <script type="application/json" id="__preview_source__">${safeJsonForScript(fullSource)}</script>
    <script>
      (function bootPreview() {
        if (typeof React === 'undefined' || typeof ReactDOM === 'undefined') {
          window.__previewShowError(
            'Preview Unavailable',
            new Error('React could not be loaded. Check your internet connection and try again.')
          );
          return;
        }
        if (typeof Babel === 'undefined') {
          window.__previewShowError(
            'Preview Unavailable',
            new Error('Babel compiler could not be loaded. Check your internet connection and try again.')
          );
          return;
        }

        var sourceEl = document.getElementById('__preview_source__');
        var fullSource = '';
        try {
          fullSource = JSON.parse(sourceEl ? sourceEl.textContent || '""' : '""');
        } catch (e) {
          window.__previewShowError('Preview Error', e);
          return;
        }

        var compiled = '';
        try {
          compiled = Babel.transform(fullSource, {
            presets: [['react', { runtime: 'classic' }], 'env'],
            sourceType: 'script',
          }).code;
        } catch (e) {
          window.__previewShowError('Compile Error', e);
          return;
        }

        var scriptEl = document.createElement('script');
        scriptEl.textContent = compiled;
        document.body.appendChild(scriptEl);
      })();
    </script>
  </body>
</html>`;
}

function buildJavaScriptDocument(rawCode) {
  const source = String(rawCode || '');

  return `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <style>
      body {
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        padding: 12px; margin: 0; background: #0f172a; color: #4ade80;
        white-space: pre-wrap; font-size: 13px; line-height: 1.5;
      }
      .line { padding: 1px 0; word-break: break-word; }
      .line-error { color: #f87171; }
      .line-warn { color: #fbbf24; }
      .line-info { color: #93c5fd; }
    </style>
  </head>
  <body>
    <div id="log"></div>
    <script>
      (function () {
        var logEl = document.getElementById('log');

        function escapeHtml(str) {
          return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');
        }

        function formatValue(value) {
          if (typeof value === 'string') return value;
          if (typeof value === 'undefined') return 'undefined';
          if (value === null) return 'null';
          if (value instanceof Error) return value.stack || value.message || String(value);
          if (typeof value === 'object') {
            try {
              return JSON.stringify(value, null, 2);
            } catch (e) {
              return String(value);
            }
          }
          return String(value);
        }

        function write(level, args) {
          var line = document.createElement('div');
          line.className = 'line line-' + level;
          var text = Array.prototype.map.call(args, formatValue).join(' ');
          line.innerHTML = escapeHtml(text) || '&nbsp;';
          logEl.appendChild(line);
        }

        ['log', 'info', 'warn', 'error', 'debug'].forEach(function (level) {
          console[level] = function () {
            write(level === 'debug' ? 'log' : level, arguments);
          };
        });

        window.addEventListener('error', function (e) {
          write('error', [e && (e.error || e.message) ? (e.error || e.message) : 'Script error']);
        });
        window.addEventListener('unhandledrejection', function (e) {
          write('error', ['Unhandled Promise Rejection:', e ? e.reason : 'Unknown error']);
        });
      })();
    </script>
    <script>
      try {
        var __runUserCode__ = new Function(${safeJsonForScript(source)});
        __runUserCode__();
      } catch (e) {
        console.error(e && e.stack ? e.stack : String(e));
      }
    </script>
  </body>
</html>`;
}

export function buildPreviewDocument(code, lang) {
  const normalizedLang = String(lang || 'html_css').toLowerCase();
  const source = String(code || '');

  if (normalizedLang === 'react' || normalizedLang === 'jsx') {
    return buildReactDocument(source);
  }
  if (normalizedLang === 'javascript' || normalizedLang === 'js' || normalizedLang === 'vanilla') {
    return buildJavaScriptDocument(source);
  }

  return `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <style>body { font-family: sans-serif; margin: 0; padding: 12px; box-sizing: border-box; }</style>
  </head>
  <body>
    ${source}
  </body>
</html>`;
}

export default buildPreviewDocument;
