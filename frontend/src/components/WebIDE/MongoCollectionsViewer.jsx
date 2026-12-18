import React, { useState } from 'react';
import { Database, Plus, Trash2, RefreshCw, RotateCcw, FileJson } from 'lucide-react';
import toast from 'react-hot-toast';

export default function MongoCollectionsViewer({
  snapshot = {},
  onRefresh,
  onInsertDoc,
  onDeleteDoc,
  onClearCollection,
  onResetDb,
  readOnly = false,
}) {
  const collectionNames = Object.keys(snapshot || {});
  const [selectedCol, setSelectedCol] = useState(collectionNames[0] || 'tasks');
  const [showInsertBox, setShowInsertBox] = useState(false);
  const [newCollectionName, setNewCollectionName] = useState('');
  const [jsonDraft, setJsonDraft] = useState('{\n  "title": "Sample MERN Document",\n  "completed": false\n}');

  const activeCol = collectionNames.includes(selectedCol)
    ? selectedCol
    : collectionNames[0] || '';
  const docs = activeCol ? snapshot[activeCol] || [] : [];

  const handleInsert = (e) => {
    e.preventDefault();
    const targetCol = (newCollectionName.trim() || activeCol || 'tasks').toLowerCase();
    try {
      const parsed = JSON.parse(jsonDraft);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        toast.error('Please enter a valid JSON object {}');
        return;
      }
      if (onInsertDoc) onInsertDoc(targetCol, parsed);
      setSelectedCol(targetCol);
      setNewCollectionName('');
      setShowInsertBox(false);
      toast.success(`Inserted document into "${targetCol}"`);
    } catch {
      toast.error('Invalid JSON syntax — check quotes and commas');
    }
  };

  return (
    <div className="flex flex-col h-full bg-[var(--bg-surface)] text-[var(--text-primary)] select-text">
      {/* Top MongoDB Compass Header */}
      <div className="px-3 py-2 border-b border-[var(--border)] bg-[var(--bg-muted)] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2">
          <Database size={14} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span className="text-xs font-bold">MongoDB Explorer</span>
          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border)] text-[var(--text-secondary)]">
            127.0.0.1:27017
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {!readOnly && (
            <button
              type="button"
              onClick={() => setShowInsertBox((v) => !v)}
              className="btn-primary py-1 px-2.5 text-[11px] flex items-center gap-1 cursor-pointer"
            >
              <Plus size={12} />
              <span>Insert Document</span>
            </button>
          )}
          <button
            type="button"
            onClick={onRefresh}
            className="p-1.5 rounded border border-[var(--border)] bg-[var(--bg-surface)] hover:bg-[var(--bg-muted)] text-[var(--text-secondary)] cursor-pointer"
            title="Refresh collections"
          >
            <RefreshCw size={12} />
          </button>
          {!readOnly && (
            <button
              type="button"
              onClick={() => {
                if (window.confirm('Clear all documents in every MongoDB collection for this workspace?')) {
                  if (onResetDb) onResetDb();
                  toast.success('MongoDB database cleared');
                }
              }}
              className="p-1.5 rounded border border-[var(--border)] bg-[var(--bg-surface)] hover:bg-[var(--bg-muted)] text-[var(--text-secondary)] cursor-pointer"
              title="Reset all MongoDB collections"
            >
              <RotateCcw size={12} />
            </button>
          )}
        </div>
      </div>

      {/* Collection Selector Bar */}
      <div className="px-3 py-2 border-b border-[var(--border)] flex items-center justify-between gap-2 overflow-x-auto no-scrollbar shrink-0">
        <div className="flex items-center gap-1.5">
          {collectionNames.length === 0 ? (
            <span className="text-[11px] text-[var(--text-secondary)]">
              No collections initialized yet — define a <code className="font-mono">mongoose.model()</code> or insert a document.
            </span>
          ) : (
            collectionNames.map((col) => {
              const count = (snapshot[col] || []).length;
              const isSelected = col === activeCol;
              return (
                <button
                  key={col}
                  type="button"
                  onClick={() => setSelectedCol(col)}
                  className={`px-2.5 py-1 rounded text-xs font-mono transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                    isSelected
                      ? 'bg-[var(--accent)] text-[var(--btn-primary-text)] font-semibold'
                      : 'bg-[var(--bg-muted)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border)]'
                  }`}
                >
                  <span>{col}</span>
                  <span
                    className={`text-[10px] px-1.5 py-0.2 rounded ${
                      isSelected ? 'bg-white/20 text-white' : 'bg-[var(--bg-surface)]'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })
          )}
        </div>

        {activeCol && docs.length > 0 && !readOnly && (
          <button
            type="button"
            onClick={() => {
              if (onClearCollection) onClearCollection(activeCol);
              toast.success(`Cleared "${activeCol}" collection`);
            }}
            className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:underline shrink-0 cursor-pointer"
          >
            Empty {activeCol}
          </button>
        )}
      </div>

      {/* Optional Insert JSON Drawer */}
      {showInsertBox && !readOnly && (
        <form
          onSubmit={handleInsert}
          className="p-3 border-b border-[var(--border)] bg-[var(--bg-primary)] space-y-2 shrink-0"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
              Insert JSON Document
            </span>
            <input
              type="text"
              value={newCollectionName}
              onChange={(e) => setNewCollectionName(e.target.value)}
              placeholder={`Collection (default: ${activeCol || 'tasks'})`}
              className="input-field py-1 px-2 text-xs w-48 font-mono"
            />
          </div>
          <textarea
            rows={4}
            value={jsonDraft}
            onChange={(e) => setJsonDraft(e.target.value)}
            className="input-field font-mono text-xs py-1.5 px-2.5"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowInsertBox(false)}
              className="btn-secondary py-1 px-2.5 text-xs cursor-pointer"
            >
              Cancel
            </button>
            <button type="submit" className="btn-primary py-1 px-3 text-xs cursor-pointer">
              Insert into MongoDB
            </button>
          </div>
        </form>
      )}

      {/* Documents List */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2.5 bg-[var(--bg-primary)]">
        {docs.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center p-6 text-[var(--text-secondary)]">
            <FileJson size={28} className="mb-2 opacity-50" />
            <p className="text-xs font-semibold text-[var(--text-primary)]">
              {activeCol ? `Collection "${activeCol}" is empty` : 'No documents yet'}
            </p>
            <p className="text-[11px] mt-1 max-w-xs">
              Send a <code className="font-mono">POST</code> request from your React frontend or API Tester, or click &ldquo;Insert Document&rdquo; above.
            </p>
          </div>
        ) : (
          docs.map((doc, idx) => (
            <div
              key={doc._id || idx}
              className="rounded-md border border-[var(--border)] bg-[var(--bg-surface)] overflow-hidden"
            >
              <div className="px-3 py-1.5 bg-[var(--bg-muted)] border-b border-[var(--border)] flex items-center justify-between gap-2 text-[11px]">
                <span className="font-mono text-[var(--text-secondary)] truncate">
                  _id: <strong className="text-[var(--text-primary)]">{String(doc._id)}</strong>
                </span>
                {!readOnly && doc._id && (
                  <button
                    type="button"
                    onClick={() => onDeleteDoc && onDeleteDoc(activeCol, doc._id)}
                    className="text-rose-500 hover:text-rose-600 p-0.5 cursor-pointer"
                    title="Delete document"
                  >
                    <Trash2 size={12} />
                  </button>
                )}
              </div>
              <pre className="p-2.5 text-[11px] font-mono overflow-x-auto leading-relaxed text-[var(--text-primary)]">
                {JSON.stringify(doc, null, 2)}
              </pre>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
