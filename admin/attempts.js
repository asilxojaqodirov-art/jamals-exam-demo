export function statusLabel(attempt) {
  if (attempt.banned) return 'BANNED';
  return attempt.status === 'abandoned' ? 'ABANDONED' : attempt.result ?? attempt.status;
}
export function matchesAttempt(attempt, term, status) {
  const search = term.trim().toLowerCase();
  const code = attempt.code_label?.toLowerCase();
  return (!status || statusLabel(attempt) === status) &&
    (!search || attempt.student_name.toLowerCase().includes(search) ||
      (!!code && (code.includes(search) || (search.length === 8 && search.endsWith(code)))));
}
export function csvCell(value) {
  const text = String(value ?? '');
  const safe = typeof value === 'string' && /^[\s]*[=+\-@]|^[\t\r\n]/.test(text) ? "'" + text : text;
  return '"' + safe.replaceAll('"','""') + '"';
}
export function sectionScore(pct, size) {
  return Number.isFinite(pct) ? pct+'% ('+Math.round(pct*size/100)+'/'+size+')' : '—';
}
