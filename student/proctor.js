// Soft proctoring signals: fullscreen, microphone level and network state.
// None of these ever abort an attempt. They log best-effort PROCTOR_EVENT rows
// (staging/proctoring-next-level.sql) and show thin top banners.

export const FULLSCREEN_WARNING_AFTER = 3;
export const MIC_SILENT_MS = 30000;
export const MIC_SILENT_LEVEL = 0.02;

export function fullscreenPolicy(exits) {
  return { exits, warn: exits > FULLSCREEN_WARNING_AFTER };
}

export function micState(level, silentSince, now) {
  if (level >= MIC_SILENT_LEVEL) return { silentSince: null, silent: false };
  const since = silentSince ?? now;
  return { silentSince: since, silent: now - since >= MIC_SILENT_MS };
}

function banner(id) {
  let node = document.getElementById(id);
  if (!node) {
    node = document.createElement('aside');
    node.id = id;
    node.hidden = true;
    node.setAttribute('role', 'status');
    document.body.append(node);
  }
  return node;
}

export function proctoring({ active, log, native = false }) {
  let exits = 0, micContext, analyser, samples, micSilentSince = null, micFlagged = false, micTimer;
  const fsBanner = banner('fs-banner');

  const inFullscreen = () => !!document.fullscreenElement;
  function requestFullscreen() {
    if (native || inFullscreen() || !document.documentElement.requestFullscreen) return Promise.resolve();
    return document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
  }
  function showFullscreenBanner() {
    fsBanner.replaceChildren();
    const text = document.createElement('span');
    const policy = fullscreenPolicy(exits);
    text.textContent = policy.warn
      ? 'Warning: you left fullscreen ' + exits + ' times. This is reported to your proctor.'
      : 'Fullscreen is required during the exam.';
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = 'Return to fullscreen';
    button.onclick = () => requestFullscreen();
    fsBanner.append(text, button);
    fsBanner.hidden = false;
  }
  document.addEventListener('fullscreenchange', () => {
    if (inFullscreen()) { fsBanner.hidden = true; return; }
    if (native || !active()) return;
    exits += 1;
    const policy = fullscreenPolicy(exits);
    log('FULLSCREEN_EXIT', { count: exits });
    if (policy.warn) log('FULLSCREEN_WARNING', { count: exits });
    showFullscreenBanner();
  });

  function attachMic(stream) {
    try {
      micContext ??= new AudioContext();
      micContext.resume().catch(() => {});
      const source = micContext.createMediaStreamSource(stream);
      analyser = micContext.createAnalyser();
      analyser.fftSize = 512;
      samples = new Uint8Array(analyser.fftSize);
      source.connect(analyser);
    } catch { analyser = undefined; }
  }
  function level() {
    if (!analyser) return 0;
    analyser.getByteTimeDomainData(samples);
    let peak = 0;
    for (const value of samples) peak = Math.max(peak, Math.abs(value - 128) / 128);
    return peak;
  }
  function tick() {
    const value = level();
    const now = performance.now();
    const state = micState(value, micSilentSince, now);
    micSilentSince = state.silentSince;
    for (const meter of document.querySelectorAll('.mic-meter,.mic-indicator')) {
      meter.dataset.silent = String(state.silent);
      const fill = meter.querySelector('.meter span');
      if (fill) fill.style.width = Math.min(100, Math.round(value * 250)) + '%';
      const label = meter.querySelector('.mic-label');
      if (label) label.textContent = !analyser ? 'Mic: not connected' : state.silent ? 'Mic: no sound' : 'Mic: picking up';
    }
    if (active() && state.silent && !micFlagged) { micFlagged = true; log('MIC_SILENT', { seconds: Math.round(MIC_SILENT_MS / 1000) }); }
    if (!state.silent && micFlagged) { micFlagged = false; if (active()) log('MIC_RESTORED', {}); }
  }
  function startMeter() { clearInterval(micTimer); micTimer = setInterval(tick, 150); }

  return {
    requestFullscreen,
    attachMic(stream) { attachMic(stream); startMeter(); },
    get exits() { return exits; },
    stop() {
      clearInterval(micTimer);
      fsBanner.hidden = true;
      micContext?.close().catch(() => {});
      micContext = analyser = undefined;
      if (inFullscreen()) document.exitFullscreen().catch(() => {});
    },
  };
}

export function micMeter(kind = 'mic-meter') {
  const root = document.createElement('div');
  root.className = kind;
  const label = document.createElement('span');
  label.className = 'mic-label';
  label.textContent = 'Mic: checking…';
  const meter = document.createElement('span');
  meter.className = 'meter';
  meter.append(document.createElement('span'));
  meter.setAttribute('aria-hidden', 'true');
  root.append(label, meter);
  return root;
}

// Network: pause on drop, resume automatically when the connection returns.
export function networkWatch({ onDrop, onRestore, probe }) {
  const netBanner = banner('net-banner');
  let down = false, droppedAt = 0, failures = 0, restoring;
  function drop() {
    if (down) return;
    down = true; droppedAt = Date.now();
    netBanner.textContent = 'Connection lost — exam paused. It resumes automatically when you are back online.';
    netBanner.hidden = false;
    onDrop();
  }
  async function restore() {
    if (!down || restoring) return;
    restoring = (async () => {
      for (let attempt = 0; attempt < 30 && down; attempt++) {
        try {
          await probe();
          down = false; failures = 0;
          netBanner.hidden = true;
          await onRestore(Date.now() - droppedAt);
          return;
        } catch { await new Promise(resolve => setTimeout(resolve, 2000)); }
      }
    })().finally(() => { restoring = undefined; });
  }
  window.addEventListener('offline', drop);
  window.addEventListener('online', restore);
  return {
    get down() { return down; },
    heartbeatFailed() { failures += 1; if (failures >= 2) drop(); },
    heartbeatOk() { failures = 0; if (down) restore(); },
    reset() { down = false; failures = 0; netBanner.hidden = true; },
  };
}
