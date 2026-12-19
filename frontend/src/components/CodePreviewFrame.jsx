import React, { useEffect, useMemo, useState } from 'react';
import { buildPreviewDocument } from '../utils/buildPreviewDocument';

/**
 * Sandboxed live preview iframe for coding questions.
 * Debounces document rebuilds so typing doesn't thrash the iframe while keeping
 * the preview responsive. Keeps an opaque origin (no allow-same-origin) so
 * student code cannot touch the quiz page.
 */
export default function CodePreviewFrame({
  code = '',
  language = 'html_css',
  title = 'Live Preview',
  className = '',
  debounceMs = 350,
}) {
  const [previewCode, setPreviewCode] = useState(code);

  useEffect(() => {
    if (!debounceMs) {
      setPreviewCode(code);
      return undefined;
    }
    const timer = setTimeout(() => setPreviewCode(code), debounceMs);
    return () => clearTimeout(timer);
  }, [code, debounceMs]);

  const srcDoc = useMemo(
    () => buildPreviewDocument(previewCode, language),
    [previewCode, language]
  );

  return (
    <iframe
      title={title}
      srcDoc={srcDoc}
      sandbox="allow-scripts allow-modals allow-forms"
      className={`border-0 bg-white ${className}`}
    />
  );
}
