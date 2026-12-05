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
