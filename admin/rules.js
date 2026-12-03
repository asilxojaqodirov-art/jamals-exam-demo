export function borderline(attempt) {
  const { status, result, warnings, reading_pct, writing_pct, math_pct } = attempt;
  if (status !== 'submitted' || result !== 'BORDERLINE' || warnings >= 3 ||
      ![reading_pct,writing_pct,math_pct].every(Number.isFinite)) return false;
  const english = (reading_pct+writing_pct)/2;
  return (english >= 58 && english < 60 && math_pct >= 60) ||
    (math_pct >= 58 && math_pct < 60 && english >= 60);
}

export function online(attempt, now = Date.now()) {
  return attempt.status === 'in_progress' && now-Date.parse(attempt.last_seen) < 15000;
}

export const placeholders = Array.from({ length: 40 }, (_, index) => 'Placeholder Q'+(index+1));
