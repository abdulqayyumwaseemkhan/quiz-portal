// Browser-native Prettier v3 Formatter for HTML, CSS, JavaScript, React JSX, JSON & Markdown
// Lazy-loads Prettier standalone & parser plugins so initial IDE load stays fast.

let prettierCache = null;

async function loadPrettierBundle() {
  if (prettierCache) return prettierCache;

  const [
    prettierStandalone,
    babelPlugin,
    estreePlugin,
    htmlPlugin,
    postcssPlugin,
    markdownPlugin,
  ] = await Promise.all([
    import('prettier/standalone'),
    import('prettier/plugins/babel'),
    import('prettier/plugins/estree'),
    import('prettier/plugins/html'),
    import('prettier/plugins/postcss'),
    import('prettier/plugins/markdown'),
  ]);

  prettierCache = {
    format: prettierStandalone.format || prettierStandalone.default?.format,
    plugins: [
      babelPlugin.default || babelPlugin,
      estreePlugin.default || estreePlugin,
      htmlPlugin.default || htmlPlugin,
      postcssPlugin.default || postcssPlugin,
      markdownPlugin.default || markdownPlugin,
    ],
  };

  return prettierCache;
}

export function getPrettierParserForFile(filePath = '', fallbackLanguage = '') {
  const lower = String(filePath).split('/').pop()?.toLowerCase() || '';
  const ext = lower.includes('.') ? lower.split('.').pop() : '';

  if (ext === 'html' || ext === 'htm' || fallbackLanguage === 'html') return 'html';
  if (ext === 'css' || fallbackLanguage === 'css') return 'css';
  if (ext === 'json' || fallbackLanguage === 'json') return 'json';
  if (ext === 'md' || fallbackLanguage === 'markdown') return 'markdown';
  if (
    ['js', 'jsx', 'mjs', 'cjs', 'ts', 'tsx'].includes(ext) ||
    fallbackLanguage === 'javascript' ||
    fallbackLanguage === 'javascriptreact'
  ) {
    return 'babel';
  }
  if (ext === 'py' || fallbackLanguage === 'python') {
    return 'python';
  }
  return null;
}

function formatPythonSource(code = '') {
  const lines = String(code).replace(/\r\n/g, '\n').split('\n');
  const cleaned = lines.map((ln) => ln.replace(/\t/g, '    ').replace(/[ \t]+$/, ''));

  // Collapse 4+ consecutive blank lines down to at most 2 blank lines (PEP 8)
  const collapsed = [];
  let blankRun = 0;
  for (const ln of cleaned) {
    if (ln === '') {
      blankRun++;
      if (blankRun <= 2) collapsed.push(ln);
    } else {
      blankRun = 0;
      collapsed.push(ln);
    }
  }

  while (collapsed.length > 0 && collapsed[collapsed.length - 1] === '') {
    collapsed.pop();
  }
  return collapsed.join('\n') + '\n';
}

export async function formatCodeWithPrettier(code = '', filePath = '', language = '') {
  const parser = getPrettierParserForFile(filePath, language);
  if (!parser) {
    return { formatted: code, changed: false, unsupported: true };
  }

  if (parser === 'python') {
    const formattedPy = formatPythonSource(code);
    return {
      formatted: formattedPy,
      changed: formattedPy !== code,
      unsupported: false,
    };
  }

  const { format, plugins } = await loadPrettierBundle();
  const formatted = await format(String(code), {
    parser,
    plugins,
    semi: true,
    singleQuote: parser === 'babel',
    jsxSingleQuote: false,
    tabWidth: 2,
    useTabs: false,
    trailingComma: 'es5',
    printWidth: 88,
    bracketSpacing: true,
    arrowParens: 'always',
  });

  return {
    formatted,
    changed: formatted !== code,
    unsupported: false,
  };
}

let formattingProvidersRegistered = false;

export function registerPrettierFormatterWithMonaco(monaco) {
  if (formattingProvidersRegistered || !monaco?.languages) return;
  formattingProvidersRegistered = true;

  const targetLanguages = ['javascript', 'typescript', 'html', 'css', 'json', 'markdown', 'python'];

  targetLanguages.forEach((lang) => {
    monaco.languages.registerDocumentFormattingEditProvider(lang, {
      provideDocumentFormattingEdits: async (model) => {
        try {
          const source = model.getValue();
          const uriPath = model.uri?.path || '';
          const { formatted, changed } = await formatCodeWithPrettier(source, uriPath, lang);
          if (!changed) return [];
          return [
            {
              range: model.getFullModelRange(),
              text: formatted,
            },
          ];
        } catch (err) {
          console.warn('Prettier formatting error:', err.message);
          return [];
        }
      },
    });
  });
}
