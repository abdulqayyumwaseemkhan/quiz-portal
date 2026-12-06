import React, { useState, useRef, useEffect } from 'react';
import { Play, Square, Trash2, Terminal, CornerDownLeft, FileCode, ArrowLeft } from 'lucide-react';

export default function PythonTerminalPane({
  pythonFiles = ['main.py'],
  selectedEntry = 'main.py',
  onSelectEntry,
  isRunning = false,
  statusMessage = '',
  segments = [],
  awaitingPrompt = null,
  lastDurationMs = null,
  onRun,
  onStop,
  onSubmitInput,
  onClear,
  onBackToCodeMobile,
}) {
  const [inputValue, setInputValue] = useState('');
  const bottomRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [segments, awaitingPrompt, statusMessage]);

  useEffect(() => {
    if (awaitingPrompt !== null) {
      setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [awaitingPrompt]);

  const handleInputSubmit = (e) => {
    e.preventDefault();
    if (awaitingPrompt === null) return;
    const val = inputValue;
    setInputValue('');
    if (onSubmitInput) onSubmitInput(val);
  };

  return (
    <div className="flex flex-col h-full bg-[#151b23] text-[#e6ebf1] select-text">
      {/* Top Python Execution Toolbar */}
      <div className="px-3 py-2 bg-[#1b222b] border-b border-[#2d3846] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          {onBackToCodeMobile && (
            <button
              type="button"
              onClick={onBackToCodeMobile}
              className="md:hidden flex items-center gap-1 text-[#e6ebf1] text-xs font-semibold py-1 px-2 bg-[#252e39] rounded border border-[#35414e]"
            >
              <ArrowLeft size={12} />
              <span>Code</span>
            </button>
          )}
          <Terminal size={14} className="text-[#829dbb] shrink-0" />
          <span className="text-xs font-bold tracking-wide text-[#e6ebf1]">Python 3.11 Console</span>

          {pythonFiles.length > 0 && (
            <div className="flex items-center gap-1 ml-1 bg-[#252e39] border border-[#35414e] rounded px-2 py-0.5">
              <FileCode size={12} className="text-[#a0b5c8] shrink-0" />
              <select
                value={selectedEntry}
                onChange={(e) => onSelectEntry && onSelectEntry(e.target.value)}
                disabled={isRunning}
                className="bg-transparent text-[11px] font-mono text-[#e6ebf1] focus:outline-none cursor-pointer"
                title="Select Python file to execute"
              >
                {pythonFiles.map((f) => (
                  <option key={f} value={f} className="bg-[#1b222b] text-[#e6ebf1]">
                    {f}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {lastDurationMs !== null && !isRunning && awaitingPrompt === null && (
            <span className="text-[11px] font-mono text-[#8499ae] mr-1 hidden sm:inline">
              Finished in {lastDurationMs}ms
            </span>
          )}

          {isRunning ? (
            <button
              type="button"
              onClick={onStop}
              className="px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
              title="Stop running Python script"
            >
              <Square size={12} fill="currentColor" />
              <span>Stop</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onRun}
              className="px-3 py-1 rounded bg-[#526f91] hover:bg-[#445e7c] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
              title="Run Python file"
            >
              <Play size={12} fill="currentColor" />
              <span>Run {selectedEntry.split('/').pop()}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onClear}
            disabled={isRunning}
            className="p-1.5 rounded hover:bg-[#252e39] text-[#a4afbc] hover:text-white transition-colors cursor-pointer disabled:opacity-40"
            title="Clear terminal output"
          >
            <Trash2 size={13} />
          </button>
        </div>
      </div>

      {/* Status Banner while loading Pyodide WASM or packages */}
      {statusMessage && (
        <div className="px-3 py-1.5 bg-[#202a36] border-b border-[#2d3846] text-[11px] font-mono text-[#a0b5c8] flex items-center gap-2 shrink-0">
          <span className="w-2 h-2 rounded-full bg-[#829dbb] animate-pulse shrink-0" />
          <span className="truncate">{statusMessage}</span>
        </div>
      )}

      {/* Terminal Output Stream */}
      <div className="flex-1 overflow-y-auto p-3.5 font-mono text-xs sm:text-[13px] leading-relaxed">
        {segments.length === 0 && awaitingPrompt === null && !isRunning ? (
          <div className="h-full flex flex-col items-center justify-center text-center text-[#71869e] px-4">
            <Terminal size={28} className="mb-2 opacity-60" />
            <p className="text-xs font-sans font-medium text-[#a4afbc]">
              Click &ldquo;Run {selectedEntry.split('/').pop()}&rdquo; to execute your Python code
            </p>
            <p className="text-[11px] font-sans text-[#71869e] mt-1 max-w-xs">
              Supports standard library modules, multi-file imports, file I/O, and interactive <code className="font-mono">input()</code> prompts.
            </p>
          </div>
        ) : (
          <div className="whitespace-pre-wrap break-words">
            <div className="text-[11px] text-[#71869e] mb-2 select-none">
              $ python3 {selectedEntry}
            </div>

            {segments.map((seg, idx) => (
              <span
                key={idx}
                className={
                  seg.stream === 'stderr'
                    ? 'text-rose-400'
                    : seg.stream === 'system'
                    ? 'text-[#829dbb]'
                    : 'text-[#e6ebf1]'
                }
              >
                {seg.text}
              </span>
            ))}

            {/* Inline Interactive input() Prompt */}
            {awaitingPrompt !== null && (
              <form onSubmit={handleInputSubmit} className="mt-1 flex flex-wrap items-center gap-1.5">
                {awaitingPrompt && (
                  <span className="text-[#e6ebf1]">{awaitingPrompt}</span>
                )}
                <div className="inline-flex items-center gap-1.5 flex-1 min-w-[180px] bg-[#252e39] border border-[#526f91] rounded px-2 py-1">
                  <input
                    ref={inputRef}
                    type="text"
                    value={inputValue}
                    onChange={(e) => setInputValue(e.target.value)}
                    placeholder="Type input and press Enter..."
                    className="flex-1 bg-transparent text-[#e6ebf1] text-xs font-mono focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="px-2 py-0.5 rounded bg-[#526f91] hover:bg-[#445e7c] text-white text-[10px] font-sans font-semibold flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <span>Enter</span>
                    <CornerDownLeft size={10} />
                  </button>
                </div>
              </form>
            )}

            <div ref={bottomRef} />
          </div>
        )}
      </div>
    </div>
  );
}
