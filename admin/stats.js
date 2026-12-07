// Pure result/dashboard statistics (no DOM, no network).
export const tashkentDay = value => new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tashkent'}).format(new Date(value));
const normal = name => String(name ?? '').trim().toLowerCase();
const finished = attempt => ['submitted','abandoned'].includes(attempt.status);
const round = value => Math.round(value*10)/10;

export function passRate(attempts) {
  const graded = attempts.filter(a => a.status === 'submitted' || a.status === 'abandoned');
  if (!graded.length) return null;
  return round(100*graded.filter(a => a.result === 'PASS').length/graded.length);
}

export function sectionAverages(attempts) {
  const graded = attempts.filter(a => a.status === 'submitted');
  const average = key => {
    const values = graded.map(a => a[key]).filter(Number.isFinite);
    return values.length ? round(values.reduce((sum,v)=>sum+v,0)/values.length) : null;
  };
  return { Reading: average('reading_pct'), Writing: average('writing_pct'), Math: average('math_pct') };
}

// Today's attendance for one group's roster: Ready = in progress today, Finished = submitted/abandoned today,
// Absent = everyone on the roster without an attempt today.
export function todayAttendance(roster, attempts, now = Date.now()) {
  const today = tashkentDay(now);
  const todays = attempts.filter(a => a.started_at && tashkentDay(a.started_at) === today);
  const ready = new Set(todays.filter(a => a.status === 'in_progress').map(a => normal(a.student_name)));
  const done = new Set(todays.filter(finished).map(a => normal(a.student_name)));
  for (const name of done) ready.delete(name);
  const names = roster.map(person => normal(person.student_name));
  return {
    total: roster.length,
    ready: names.filter(name => ready.has(name)).length,
    finished: names.filter(name => done.has(name)).length,
    absent: names.filter(name => !ready.has(name) && !done.has(name)).length,
  };
}

export function groupRates(groups, attempts, examIdsFor) {
  return groups.map(group => {
    const ids = new Set(examIdsFor(group));
    const list = attempts.filter(a => ids.has(a.exam_id));
    return { label: group.name, rate: passRate(list), count: list.filter(finished).length };
  }).filter(row => row.count);
}

export function examRates(exams, attempts) {
  return exams.map(exam => {
    const list = attempts.filter(a => a.exam_id === exam.id);
    return { label: exam.title + (exam.group_name ? ' · ' + exam.group_name : ''), rate: passRate(list), count: list.filter(finished).length };
  }).filter(row => row.count);
}

// Names on the roster who have not finished yet (for X/Y + pending names on Rankings).
export function pendingNames(roster, attempts) {
  const done = new Set(attempts.filter(finished).map(a => normal(a.student_name)));
  return roster.filter(person => !person.banned && !done.has(normal(person.student_name))).map(person => person.student_name);
}

export function resultFilter(attempt, { exam = '', result = '' }) {
  if (exam && attempt.exam_id !== exam) return false;
  if (result && attempt.result !== result && !(result === 'ABANDONED' && attempt.status === 'abandoned')) return false;
  return true;
}
