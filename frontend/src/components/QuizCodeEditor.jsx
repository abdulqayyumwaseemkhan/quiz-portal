import React, { useEffect, useMemo, useRef } from 'react';
import Editor from '@monaco-editor/react';
import { useTheme } from '../context/ThemeContext';
import { registerMonacoSnippets, setupAutoCloseTags } from './WebIDE/monacoSnippets';

const LANGUAGE_CONFIG = {
  html_css: {
    label: 'index.html',
    monacoLanguage: 'html',
    hint: 'HTML tags, boilerplate & CSS suggestions',
  },
  react: {
    label: 'App.jsx',
    monacoLanguage: 'javascript',
    hint: 'React JSX tags, component & hook snippets',
  },
  javascript: {
    label: 'script.js',
    monacoLanguage: 'javascript',
    hint: 'JavaScript ES7+ snippets & suggestions',
  },
};

/**
 * Embedded VS Code–style code editor for quiz coding questions.
 * Includes Monaco IntelliSense, Emmet/HTML tag snippets, React/JS snippets,
 * auto-closing tags, bracket pair colorization and Ctrl+Space suggestions.
 */
export default function QuizCodeEditor({
  value = '',
  onChange,
  language = 'html_css',
  questionId = 'question',
  fillHeight = false,
}) {
  const { theme } = useTheme();
  const monacoTheme = theme === 'dark' ? 'vs-dark' : 'vs';
  const cleanupRef = useRef(null);

  const cfg = LANGUAGE_CONFIG[language] || LANGUAGE_CONFIG.html_css;

  const modelPath = useMemo(
    () => `quiz_${questionId}/${cfg.label}`,
    [questionId, cfg.label]
  );

  useEffect(() => {
    return () => {
      if (cleanupRef.current) {
        cleanupRef.current();
        cleanupRef.current = null;
      }
    };
  }, []);

  const handleBeforeMount = (monaco) => {
    registerMonacoSnippets(monaco);
  };

  const handleMount = (editor, monaco) => {
    registerMonacoSnippets(monaco);
    if (cleanupRef.current) {
      cleanupRef.current();
      cleanupRef.current = null;
    }
    cleanupRef.current = setupAutoCloseTags(editor, monaco);

    // Focus editor so students can start typing/suggestions immediately
    setTimeout(() => {
      try {
        editor.focus();
      } catch {
        // ignore focus failure
      }
    }, 50);
  };

  return (
    <div
      className={`bg-[var(--bg-surface)] overflow-hidden ${
        fillHeight ? 'flex-1 min-h-0 w-full flex flex-col rounded-none border-0' : 'rounded-xl border border-[var(--border)] shadow-sm'
      }`}
    >
      <div className="px-3 py-2 bg-[var(--bg-muted)] border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="flex gap-1 shrink-0">
            <span className="w-2.5 h-2.5 rounded-full bg-rose-400/80" />
            <span className="w-2.5 h-2.5 rounded-full bg-amber-400/80" />
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-400/80" />
          </span>
          <span className="text-xs font-mono font-semibold text-[var(--text-primary)] truncate">
            {cfg.label}
          </span>
        </div>
        <span className="text-[10px] sm:text-[11px] text-[var(--text-secondary)] font-medium">
          {cfg.hint} · Ctrl+Space
        </span>
      </div>

      <div className={fillHeight ? 'flex-1 min-h-0 w-full' : 'h-[340px] sm:h-[380px] w-full'}>
        <Editor
          height="100%"
          theme={monacoTheme}
          path={modelPath}
          language={cfg.monacoLanguage}
          value={value || ''}
          onChange={(nextVal) => onChange?.(nextVal ?? '')}
          beforeMount={handleBeforeMount}
          onMount={handleMount}
          options={{
            readOnly: false,
            minimap: { enabled: false },
            fontSize: 13,
            fontFamily:
              "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
            fontLigatures: true,
            lineHeight: 21,
            wordWrap: 'on',
            padding: { top: 12, bottom: 14 },
            tabSize: 2,
            insertSpaces: true,
            autoClosingBrackets: 'always',
            autoClosingQuotes: 'always',
            autoClosingTags: true,
            autoIndent: 'full',
            formatOnPaste: true,
            formatOnType: true,
            tabCompletion: 'on',
            quickSuggestions: { other: true, comments: false, strings: true },
            quickSuggestionsDelay: 120,
            suggestOnTriggerCharacters: true,
            acceptSuggestionOnEnter: 'on',
            suggest: {
              snippetsPreventQuickSuggestions: false,
              showSnippets: true,
              showWords: true,
            },
            snippetSuggestions: 'top',
            parameterHints: { enabled: true },
            automaticLayout: true,
            lineNumbersMinChars: 3,
            scrollBeyondLastLine: false,
            smoothScrolling: true,
            cursorSmoothCaretAnimation: 'on',
            bracketPairColorization: { enabled: true },
            guides: { bracketPairs: true, indentation: true },
            fixedOverflowWidgets: true,
            scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8 },
          }}
        />
      </div>
    </div>
  );
}
