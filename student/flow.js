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
