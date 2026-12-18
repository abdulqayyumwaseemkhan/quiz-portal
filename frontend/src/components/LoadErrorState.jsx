import React from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';

/**
 * Reusable inline error state with a retry button for failed data loads.
 */
const LoadErrorState = ({ message, onRetry, retrying = false, className = '' }) => {
  if (!message) return null;
  return (
    <div
      role="alert"
      className={`card border-[var(--status-danger)]/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 ${className}`}
    >
      <div className="flex items-start gap-2.5 min-w-0">
        <AlertCircle size={18} className="text-[var(--status-danger)] shrink-0 mt-0.5" />
        <div className="min-w-0">
          <p className="text-sm font-semibold text-[var(--text-primary)]">Data could not be loaded</p>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5 break-words">{message}</p>
        </div>
      </div>
      {typeof onRetry === 'function' && (
        <button
          type="button"
          onClick={onRetry}
          disabled={retrying}
          className="btn-secondary text-xs px-3 py-2 flex items-center justify-center gap-1.5 shrink-0 disabled:opacity-60"
        >
          <RefreshCw size={14} className={retrying ? 'animate-spin' : ''} />
          {retrying ? 'Retrying...' : 'Retry'}
        </button>
      )}
    </div>
  );
};

export default LoadErrorState;
