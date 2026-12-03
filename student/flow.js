export const codePattern = /^[A-HJ-NP-Z2-9]{8}$/;
export const modules = ['eng1', 'eng2', 'break', 'math1', 'math2'];
export const labels = {
  eng1: 'English 1', eng2: 'English 2', break: 'Break', math1: 'Math 1', math2: 'Math 2',
};
const minutes = { eng1: 32, eng2: 32, break: 10, math1: 35, math2: 35 };

export function remaining(module, started, now = Date.now()) {
  return Math.max(0, Math.ceil((Date.parse(started) + minutes[module] * 60000 - now) / 1000));
}

export function positionForRpc(displayPosition) {
  if (!Number.isInteger(displayPosition) || displayPosition < 1 || displayPosition > 40) {
    throw new RangeError('Invalid question position');
  }
  return displayPosition - 1;
}

export const demoQuestions = {
  eng1: { prompt: 'What is one way to practice reading comprehension?', options: [
    'Summarize a short passage', 'Count the pages', 'Copy the title', 'Skip the last paragraph',
  ] },
  eng2: { prompt: 'Which sentence uses a comma after an introductory phrase?', options: [
    'After the lesson we left.', 'After the lesson, we left.', 'After, the lesson we left.', 'After the lesson we, left.',
  ] },
  math1: { prompt: 'Find x if 3x + 2 = 17.', options: ['3', '4', '5', '6'] },
  math2: { prompt: 'What is the area of a rectangle with sides 4 and 7?', options: ['11', '14', '22', '28'] },
};
