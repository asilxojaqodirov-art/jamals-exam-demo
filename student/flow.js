export const codePattern = /^(?:[0-9]{8}|[A-HJ-NP-Z2-9]{8})$/;
const minutes = { eng1: 32, eng2: 32, break: 10, math1: 35 };

export function remaining(module, started, now = Date.now()) {
  return Math.max(0, Math.ceil((Date.parse(started) + minutes[module] * 60000 - now) / 1000));
}

export function positionForRpc(displayPosition) {
  if (!Number.isInteger(displayPosition) || displayPosition < 1 || displayPosition > 40) {
    throw new RangeError('Invalid question position');
  }
  return displayPosition - 1;
}
// Show the choice at once and save it. After a failure show nothing: the server may have saved it and only the reply was lost.
export async function saveOptimistically({ show, next, save }) {
  show(next);
  try { await save(); }
  catch (error) { show(null); throw error; }
}
