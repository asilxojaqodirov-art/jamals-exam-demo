// Admin Logs: every guard / proctoring / staff audit row, filterable by group, student, event and date.
export const proctorKinds = ['TAB_SWITCH','FULLSCREEN_EXIT','FULLSCREEN_WARNING','COPY_PASTE_BLOCKED','RIGHT_CLICK_BLOCKED',
  'BLOCKED_SHORTCUT','NETWORK_DROP','MIC_SILENT','MIC_RESTORED','FACE_CHECK_MISSING','FACE_CHECK_UNAVAILABLE',
  'SCREEN_RECORDING_DETECTED','APP_SWITCH','ALT_F4','QUIT_ATTEMPT'];
const tones = {
  bad:['SCREEN_RECORDING_DETECTED','GUARD_PAUSED','DEVICE_AUTO_SUBMIT','FULLSCREEN_WARNING','DEVICES_DROPPED','ALT_F4','QUIT_ATTEMPT'],
  warn:['TAB_SWITCH','FULLSCREEN_EXIT','COPY_PASTE_BLOCKED','RIGHT_CLICK_BLOCKED','BLOCKED_SHORTCUT','NETWORK_DROP','MIC_SILENT','FACE_CHECK_MISSING','FACE_CHECK_UNAVAILABLE','APP_SWITCH'],
  good:['GUARD_RESUMED','DEVICES_READY','MIC_RESTORED','GUARD_PROCTOR_RELEASE'],
};

export function logKind(entry) {
  return ['GUARD_WARNING','PROCTOR_EVENT'].includes(entry.action) ? entry.reason : entry.action;
}
export function logTone(kind) {
  return Object.entries(tones).find(([,list]) => list.includes(kind))?.[0] ?? '';
}
export function logDetail(entry) {
  const data = entry.new_scores && typeof entry.new_scores === 'object' ? entry.new_scores : {};
  if (entry.action === 'PROCTOR_EVENT') {
    if (data.seconds != null) return (entry.reason === 'NETWORK_DROP' ? 'Offline ' : 'Silent ') + data.seconds + 's';
    if (data.count != null) return 'Exit #' + data.count;
    if (data.type) return 'Blocked ' + data.type + (data.key ? ' (Ctrl+' + data.key.toUpperCase() + ')' : '');
    return '';
  }
  if (['GUARD_WARNING','PROCTOR_EVENT'].includes(entry.action)) return 'Warning logged';
  return entry.reason ?? '';
}
export function filterLogs(entries, { kind = '', student = '' }) {
  const term = student.trim().toLowerCase();
  return entries.filter(entry => (!kind || (kind === 'STAFF' ? !entry.attempt_id : logKind(entry) === kind)) &&
    (!term || (entry.student_name ?? '').toLowerCase().includes(term)));
}

export async function showLogs(body, { table, groups, groupExamIds, isCurrent }, { element, action, rows, saveCsv }) {
  const filters = element('div',null,body);
  filters.className = 'qb-toolbar';
  const groupField = element('select',null,element('label','Group ',filters));
  element('option','All groups',groupField).value = '';
  for (const group of groups) element('option',group.name,groupField).value = group.id;
  const studentField = element('input',null,element('label','Student ',filters));
  studentField.type = 'search';
  studentField.setAttribute('aria-label','Filter logs by student name');
  const kindField = element('select',null,element('label','Event ',filters));
  element('option','All events',kindField).value = '';
  for (const kind of proctorKinds) element('option',kind.replaceAll('_',' '),kindField).value = kind;
  for (const [value,label] of [['GUARD_PAUSED','GUARD PAUSED'],['GUARD_RESUMED','GUARD RESUMED'],['DEVICES_DROPPED','DEVICES DROPPED'],['STAFF','Staff actions']])
    element('option',label,kindField).value = value;
  const dateField = element('input',null,element('label','Date ',filters));
  dateField.type = 'date';
  const summary = element('div',null,body);
  summary.className = 'metric-grid';
  const output = element('div',null,body);
  let visible = [], version = 0;

  async function load() {
    const request = ++version;
    const group = groups.find(item => item.id === groupField.value);
    const day = dateField.value;
    const range = day ? '&at=gte.'+encodeURIComponent(day+'T00:00:00+05:00')+'&at=lte.'+encodeURIComponent(day+'T23:59:59.999999+05:00') : '';
    let attempts = [];
    if (group) {
      const ids = groupExamIds(group);
      attempts = ids.length ? await table('attempts','select=id,student_name,exam_id&exam_id=in.('+ids.join(',')+')&order=started_at.desc&limit=200') : [];
    }
    const scope = group ? (attempts.length ? '&attempt_id=in.('+attempts.map(a=>a.id).join(',')+')' : null) : '';
    const data = scope === null ? [] : await table('audit','select=at,action,reason,attempt_id,new_scores,old_result,new_result&order=at.desc&limit=500'+range+scope);
    if (!group) {
      const missing = [...new Set(data.map(entry=>entry.attempt_id).filter(Boolean))];
      for (let i = 0; i < missing.length; i += 150) {
        attempts.push(...await table('attempts','select=id,student_name,exam_id&id=in.('+missing.slice(i,i+150).join(',')+')'));
      }
    }
    if (request !== version || !isCurrent()) return;
    const byAttempt = new Map(attempts.map(a=>[a.id,a]));
    const groupByExam = new Map(groups.flatMap(g=>groupExamIds(g).map(id=>[id,g.name])));
    const enriched = data.map(entry => {
      const attempt = byAttempt.get(entry.attempt_id);
      return {...entry,student_name:attempt?.student_name,group_name:attempt?groupByExam.get(attempt.exam_id):null};
    });
    render(enriched);
  }
  let loaded = [];
  function render(entries = loaded) {
    loaded = entries;
    visible = filterLogs(entries,{kind:kindField.value,student:studentField.value});
    summary.replaceChildren();
    const count = kind => visible.filter(entry => logKind(entry) === kind).length;
    for (const [label,value,tone] of [['Events shown',visible.length,''],['Tab switches',count('TAB_SWITCH'),'warn'],
      ['Fullscreen exits',count('FULLSCREEN_EXIT'),'warn'],['Network drops',count('NETWORK_DROP'),'warn'],['Pauses',count('GUARD_PAUSED'),'bad']]) {
      const metric = element('div',null,summary);
      if (tone && value) metric.dataset.tone = tone;
      element('strong',value,metric);element('span',label,metric);
    }
    output.replaceChildren();
    rows(output,['Time','Student','Group','Event','Detail','Result change'],visible.map(entry => {
      const kind = logKind(entry);
      const badge = element('span',kind?.replaceAll('_',' ') ?? '—');
      badge.className = 'log-kind';
      const tone = logTone(kind);
      if (tone) badge.dataset.tone = tone;
      return [new Date(entry.at).toLocaleString('en-GB',{timeZone:'Asia/Tashkent'}),entry.student_name ?? (entry.attempt_id ? '—' : 'Staff'),
        entry.group_name ?? '—',badge,logDetail(entry),entry.new_result ? (entry.old_result ?? '—')+' → '+entry.new_result : '—'];
    }));
  }
  action('Export logs CSV',filters,()=>saveCsv(['Time','Student','Group','Event','Detail'],
    visible.map(entry=>[entry.at,entry.student_name ?? '',entry.group_name ?? '',logKind(entry),logDetail(entry)]),'jamals-logs.csv'));
  groupField.onchange = dateField.onchange = () => load().catch(()=>{output.textContent='Could not load logs. Please try again.';});
  kindField.onchange = studentField.oninput = () => render();
  await load();
}
