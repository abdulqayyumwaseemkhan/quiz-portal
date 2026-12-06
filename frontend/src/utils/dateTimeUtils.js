// Timezone-safe local Date & Time utilities across Admin and Student Portals.
// Prevents 5-hour UTC shifts when sending local dates/times from browsers (e.g. PKT UTC+5)
// to Vercel Serverless (UTC+0), and eliminates browser <input type="datetime-local"> quirks.

function pad2(n) {
  return String(n).padStart(2, '0');
}

/**
 * Returns 'YYYY-MM-DD' in the user's LOCAL timezone (never UTC-shifted at midnight!).
 * Optionally adds `daysOffset` days (e.g., 7 for 1 week from today).
 */
export function getLocalDateInputValue(daysOffset = 0, baseDate = new Date()) {
  const d = new Date(baseDate.getTime());
  if (daysOffset) {
    d.setDate(d.getDate() + Number(daysOffset));
  }
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/**
 * Converts a stored ISO/UTC date string (or Date) into local { date: 'YYYY-MM-DD', time: 'HH:mm' }
 * for separate <input type="date"> and <input type="time"> controls.
 */
export function splitIsoToLocalDateAndTime(isoVal, fallbackTime = '23:59') {
  if (!isoVal) return { date: '', time: fallbackTime };
  const d = new Date(isoVal);
  if (Number.isNaN(d.getTime())) return { date: '', time: fallbackTime };
  return {
    date: `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`,
    time: `${pad2(d.getHours())}:${pad2(d.getMinutes())}`,
  };
}

/**
 * Combines local 'YYYY-MM-DD' and 'HH:mm' explicitly in the user's local timezone
 * and converts to an unambiguous UTC ISO-8601 string ('...Z') for the backend.
 */
export function combineLocalDateAndTimeToIso(dateStr, timeStr = '23:59') {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const dateParts = dateStr.trim().split('-').map(Number);
  if (dateParts.length !== 3 || dateParts.some((n) => Number.isNaN(n))) return null;

  const cleanTime = (timeStr && timeStr.trim()) || '23:59';
  const timeParts = cleanTime.split(':').map(Number);
  const hours = Number.isNaN(timeParts[0]) ? 23 : timeParts[0];
  const minutes = Number.isNaN(timeParts[1]) ? 59 : timeParts[1];
  const seconds = hours === 23 && minutes === 59 ? 59 : 0;

  const localDate = new Date(
    dateParts[0],
    dateParts[1] - 1,
    dateParts[2],
    hours,
    minutes,
    seconds,
    0
  );

  if (Number.isNaN(localDate.getTime())) return null;
  return localDate.toISOString();
}

/**
 * Formats an ISO timestamp in the viewer's local timezone with 12-hour AM/PM time:
 * e.g. "Dec 10, 2026 · 11:59 PM"
 */
export function formatDateTimeDisplay(isoVal) {
  if (!isoVal) return '—';
  const d = new Date(isoVal);
  if (Number.isNaN(d.getTime())) return '—';

  const datePart = d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  const timePart = d.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
  return `${datePart} · ${timePart}`;
}

/**
 * Formats a calendar date ('YYYY-MM-DD' or ISO timestamp) cleanly as "Dec 10, 2026"
 * without timezone day-rollback on date-only strings.
 */
export function formatDateOnlyDisplay(val) {
  if (!val) return '—';
  if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val.trim())) {
    const [y, m, day] = val.trim().split('-').map(Number);
    const local = new Date(y, m - 1, day, 12, 0, 0);
    return local.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  }
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

/**
 * Returns a concise human-friendly relative countdown or overdue label for due dates.
 */
export function getDueRelativeLabel(isoVal, nowMs = Date.now()) {
  if (!isoVal) return '';
  const dueMs = new Date(isoVal).getTime();
  if (Number.isNaN(dueMs)) return '';

  const diffMs = dueMs - nowMs;
  if (diffMs <= 0) {
    return 'Past Due';
  }

  const totalMins = Math.floor(diffMs / 60000);
  if (totalMins < 60) {
    return `${Math.max(1, totalMins)}m left`;
  }
  const totalHours = Math.floor(totalMins / 60);
  if (totalHours < 24) {
    const remMins = totalMins % 60;
    return remMins > 0 ? `${totalHours}h ${remMins}m left` : `${totalHours}h left`;
  }
  const days = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;
  if (days <= 7 && remHours > 0) {
    return `${days}d ${remHours}h left`;
  }
  return `${days}d left`;
}
