// Result effects: a short animation and a short generated tone (no music,
// no audio files). Fail is calm and supportive, never mocking.
export const SOUND_KEY = 'jamals-result-sound';

// Notes in Hz, each played for `step` seconds. Pass rises, borderline is
// neutral, fail is one soft low tone (no "sad trombone" descent).
export const RESULT_SOUNDS = Object.freeze({
  pass: { notes: [523.25, 659.25, 783.99], step: 0.13, type: 'triangle', volume: 0.12 },
  borderline: { notes: [523.25, 587.33], step: 0.16, type: 'sine', volume: 0.1 },
  fail: { notes: [392], step: 0.4, type: 'sine', volume: 0.07 },
});

export const FAIL_MESSAGE = 'Not passed this time. Your teacher will go through the results with you and plan the next steps.';

export function resultKind(result) {
  const value = String(result ?? '').toLowerCase();
  return value in RESULT_SOUNDS ? value : null;
}

export function soundEnabled(storage = globalThis.localStorage) {
  try { return storage?.getItem(SOUND_KEY) !== 'off'; } catch { return true; }
}

export function setSoundEnabled(on, storage = globalThis.localStorage) {
  try { storage?.setItem(SOUND_KEY, on ? 'on' : 'off'); } catch { /* private mode: keep default */ }
}

let context;
// Call inside the Submit click: browsers only allow audio that starts from a
// user action, and the result arrives after a network round trip.
export function primeSound() {
  try {
    context ??= new AudioContext();
    if (context.state === 'suspended') context.resume().catch(() => {});
  } catch { context = undefined; }
}

export function playResultSound(result) {
  const plan = RESULT_SOUNDS[resultKind(result)];
  if (!plan || !context || !soundEnabled()) return false;
  const start = context.currentTime + 0.05;
  plan.notes.forEach((frequency, index) => {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const at = start + index * plan.step;
    oscillator.type = plan.type;
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(plan.volume, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + plan.step + 0.25);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(at);
    oscillator.stop(at + plan.step + 0.3);
  });
  return true;
}

// Deterministic confetti positions so the effect is the same every time.
export function confettiPieces(count = 28) {
  return Array.from({ length: count }, (_, i) => ({
    left: (i * 37) % 100,
    delay: ((i * 53) % 40) / 100,
    drift: ((i * 29) % 60) - 30,
    color: i % 3 === 0 ? '#FFFFFF' : i % 3 === 1 ? '#3CB85C' : '#9BE3B0',
  }));
}

// Adds the effect and the sound toggle to the result panel.
export function showResultEffects(panel, result, { fresh = false } = {}) {
  const kind = resultKind(result);
  if (!kind) return;
  panel.dataset.effect = fresh ? 'play' : 'static';
  const summary = panel.querySelector('.result-summary');
  if (kind === 'fail' && summary && !summary.querySelector('.result-support')) {
    const note = document.createElement('p');
    note.className = 'result-support';
    note.textContent = FAIL_MESSAGE;
    summary.append(note);
  }
  if (fresh && kind === 'pass' && summary) {
    const layer = document.createElement('div');
    layer.className = 'result-confetti';
    layer.setAttribute('aria-hidden', 'true');
    for (const piece of confettiPieces()) {
      const dot = document.createElement('i');
      dot.style.left = piece.left + '%';
      dot.style.animationDelay = piece.delay + 's';
      dot.style.setProperty('--drift', piece.drift + 'px');
      dot.style.background = piece.color;
      layer.append(dot);
    }
    summary.append(layer);
    setTimeout(() => layer.remove(), 2600);
  }
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'result-sound';
  const label = () => {
    const on = soundEnabled();
    toggle.textContent = on ? 'Sound: on' : 'Sound: off';
    toggle.setAttribute('aria-pressed', String(on));
  };
  toggle.onclick = () => { setSoundEnabled(!soundEnabled()); label(); };
  label();
  summary?.append(toggle);
  if (fresh) playResultSound(result);
}
