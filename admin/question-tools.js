// Pure helpers for the Question Bank (CSV import, copy, search, section counts).
export const SECTIONS = ['Reading','Writing','Math'];
export const PER_SECTION = 30;
export const CSV_HEADER = ['section','prompt','passage','option_a','option_b','option_c','option_d','correct'];

export function parseCsv(text) {
  const rows = [];
  let row = [], field = '', quoted = false;
  const source = String(text).replace(/^﻿/, '');
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (quoted) {
      if (char === '"' && source[i+1] === '"') { field += '"'; i++; }
      else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') quoted = true;
    else if (char === ',') { row.push(field); field = ''; }
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && source[i+1] === '\n') i++;
      row.push(field); field = '';
      if (row.some(cell => cell.trim() !== '')) rows.push(row);
      row = [];
    } else field += char;
  }
  row.push(field);
  if (row.some(cell => cell.trim() !== '')) rows.push(row);
  return rows;
}

function correctIndex(value) {
  const text = String(value ?? '').trim().toUpperCase();
  if (/^[A-D]$/.test(text)) return 'ABCD'.indexOf(text);
  if (/^[1-4]$/.test(text)) return Number(text) - 1;
  return -1;
}

export function csvToQuestions(text) {
  const rows = parseCsv(text);
  const errors = [], questions = [];
  if (!rows.length) return { questions, errors: ['The file is empty.'] };
  const header = rows[0].map(cell => cell.trim().toLowerCase().replaceAll(' ', '_'));
  const index = name => header.indexOf(name);
  for (const name of ['section','prompt','option_a','option_b','option_c','option_d','correct'])
    if (index(name) < 0) errors.push('Missing column: ' + name + ' (the first row must be the header: ' + CSV_HEADER.join(',') + ')');
  if (errors.length) return { questions, errors };
  rows.slice(1).forEach((cells, offset) => {
    const line = offset + 2;
    const get = name => (cells[index(name)] ?? '').trim();
    const section = SECTIONS.find(item => item.toLowerCase() === get('section').toLowerCase());
    const options = ['option_a','option_b','option_c','option_d'].map(get);
    const correct = correctIndex(get('correct'));
    const problems = [];
    if (!section) problems.push('section must be Reading, Writing or Math');
    if (!get('prompt')) problems.push('prompt is empty');
    if (options.some(option => !option)) problems.push('all four options are required');
    if (correct < 0) problems.push('correct must be A-D (or 1-4)');
    if (problems.length) { errors.push('Row ' + line + ': ' + problems.join('; ')); return; }
    const question = { section, prompt: get('prompt'), options, correct };
    if (index('passage') >= 0 && get('passage')) question.passage = get('passage');
    questions.push(question);
  });
  return { questions, errors };
}

export function questionsToCsv(bank) {
  const cell = value => '"' + String(value ?? '').replaceAll('"','""') + '"';
  return [CSV_HEADER.join(','), ...bank.map(q => [q.section,q.prompt,q.passage ?? '',...(q.options ?? []),'ABCD'[q.correct] ?? ''].map(cell).join(','))].join('\r\n');
}

// Strip ids so import_exam_questions creates new rows in the target exam.
export function copyPayload(bank) {
  return bank.map(({ section, prompt, passage, options, correct }) => {
    const question = { section, prompt, options: [...options], correct };
    if (passage) question.passage = passage;
    return question;
  });
}
export function duplicatePayload(q) {
  return { id: null, section: q.section, prompt: q.prompt, passage: q.passage ?? '', options: [...q.options], correct: q.correct };
}

export function chunk(list, size = 200) {
  const parts = [];
  for (let i = 0; i < list.length; i += size) parts.push(list.slice(i, i + size));
  return parts;
}

export function sectionCounts(bank) {
  return Object.fromEntries(SECTIONS.map(section => [section, bank.filter(q => q.section === section).length]));
}

export function searchQuestions(bank, term = '', section = '') {
  const words = term.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return bank.filter(q => (!section || q.section === section) && words.every(word =>
    [q.prompt, q.passage, ...(q.options ?? [])].some(text => String(text ?? '').toLowerCase().includes(word))));
}
