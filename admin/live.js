import { Room, RoomEvent, Track, VideoQuality } from './livekit.mjs';
import { DEFAULT_LIVE_PAGE, levelPercent, livePageSize, selectLive, tilePlan } from './monitoring.js';

// Staff live wall. Every student has its own LiveKit room (exam-<attempt>),
// so staff open one connection per live tile. Only students chosen by
// selectLive (focused > flagged > on-screen, ONLINE only, capped by page
// size) get a connection; everyone else stays on the status/snapshot tile.
export function wall(credentials, widgets, { pageSize = DEFAULT_LIVE_PAGE } = {}) {
  const visible = new Set();
  const connections = new Map();
  let stopped = false, size = livePageSize(pageSize);
  const intersection = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const id = entry.target.dataset.attempt;
      if (entry.isIntersecting) visible.add(id);
      else visible.delete(id);
    }
    reconcile();
  }, { threshold: 0.15 });

  function reconcile() {
    let order = 0;
    const selected = stopped ? [] : selectLive([...widgets].map(([id, widget]) => ({
      id, online: widget.online, flagged: widget.flagged, focused: widget.focused,
      visible: visible.has(id), order: order++,
    })), size);
    for (const [id, connection] of connections) {
      if (!selected.includes(id)) {
        connections.delete(id);
        connection.stop(widgets.get(id)?.online ? 'Snapshot only · live slots full' : 'OFFLINE · showing last snapshot');
      }
    }
    for (const id of selected) {
      if (!connections.has(id)) connections.set(id, listen(id));
      connections.get(id).apply();
    }
  }

  function listen(id) {
    const widget = widgets.get(id);
    let room, ended = false, retry;
    const sources = new Map();
    const element = source => source === Track.Source.Camera ? widget.camera
      : source === Track.Source.ScreenShare ? widget.screen : audioElement();
    // Listening is an explicit state. LiveKit's attach() unmutes the element
    // by itself, so the element is always re-synced from this state instead
    // of being toggled, which is what made the button need extra clicks.
    function syncListen() {
      if (!widget.audio) return;
      widget.audio.muted = !widget.listening;
      widget.listen.textContent = widget.listening ? 'Mute' : 'Listen';
      widget.listen.setAttribute('aria-pressed', String(Boolean(widget.listening)));
      if (widget.listening) widget.audio.play().catch(() => {});
    }
    function audioElement() {
      if (!widget.audio) {
        widget.listening = false;
        widget.audio = document.createElement('audio');
        widget.audio.muted = true;
        widget.audio.autoplay = true;
        widget.listen = document.createElement('button');
        widget.listen.type = 'button';
        widget.listen.className = 'camera-listen';
        widget.listen.hidden = true;
        widget.listen.onclick = () => { widget.listening = !widget.listening; syncListen(); };
        widget.card.append(widget.audio, widget.listen);
        syncListen();
      }
      return widget.audio;
    }
    // Volume bar from the level LiveKit sends for each participant; works on
    // grid tiles too because it does not need the audio track downloaded.
    function meter() {
      if (!widget.meter) {
        widget.meter = document.createElement('div');
        widget.meter.className = 'camera-level';
        widget.meter.setAttribute('role', 'meter');
        widget.meter.setAttribute('aria-label', 'Student microphone level');
        widget.meter.setAttribute('aria-valuemin', '0');
        widget.meter.setAttribute('aria-valuemax', '100');
        widget.meter.append(document.createElement('span'));
        widget.card.append(widget.meter);
      }
      return widget.meter;
    }
    let levelTimer;
    function showLevel() {
      const bar = meter();
      const peer = room && [...room.remoteParticipants.values()][0];
      const hasMic = Boolean(peer && [...peer.audioTrackPublications.values()].length);
      bar.hidden = !hasMic;
      const value = hasMic ? levelPercent(peer.audioLevel) : 0;
      bar.firstChild.style.width = value + '%';
      bar.setAttribute('aria-valuenow', String(value));
    }
    function label(text, state) {
      widget.live.textContent = text;
      widget.live.dataset.video = state;
    }
    // Never leave a frozen frame on screen: any time video is not flowing,
    // hide the <video> and show the snapshot tile with the reason.
    function fallback(text) {
      label(text, 'fallback');
      widget.camera.hidden = true;
      widget.screen.hidden = true;
    }
    function detach(source) {
      const track = sources.get(source);
      const node = element(source);
      track?.detach(node);
      sources.delete(source);
      node.hidden = true;
      if (source === Track.Source.Microphone && widget.listen) {
        widget.listen.hidden = true;
        widget.listening = false;
        syncListen();
      }
    }
    function showLive() {
      const camera = sources.get(Track.Source.Camera);
      if (!camera || camera.isMuted) return fallback(camera ? 'Camera paused · showing last snapshot' : 'Waiting for camera · snapshot shown');
      widget.camera.hidden = false;
      widget.screen.hidden = !sources.has(Track.Source.ScreenShare);
      label(widget.focused ? 'Live video · focus quality' : 'Live video', 'live');
    }
    // Subscribe only what this tile needs, at the layer it needs.
    function apply() {
      if (!room || ended) return;
      const plan = tilePlan(widget.focused, widget.layout);
      for (const peer of room.remoteParticipants.values()) {
        for (const publication of peer.trackPublications.values()) {
          const want = publication.source === Track.Source.Camera ? true
            : publication.source === Track.Source.ScreenShare ? plan.screen
            : publication.source === Track.Source.Microphone ? plan.audio : false;
          if (publication.isSubscribed !== want) publication.setSubscribed(want);
          if (want && publication.source === Track.Source.Camera && publication.isSubscribed)
            publication.setVideoQuality(plan.camera === 'high' ? VideoQuality.HIGH : VideoQuality.LOW);
        }
      }
    }
    async function connect() {
      if (ended) return;
      const channel = new Room({ adaptiveStream: true });
      room = channel;
      channel.on(RoomEvent.TrackPublished, () => apply())
        .on(RoomEvent.TrackSubscribed, (track, publication) => {
          if (ended) return;
          const source = publication.source;
          if (![Track.Source.Camera, Track.Source.ScreenShare, Track.Source.Microphone].includes(source)) return;
          detach(source);
          const node = element(source);
          track.attach(node);
          sources.set(source, track);
          if (source === Track.Source.Microphone) { widget.listen.hidden = false; syncListen(); }
          else node.hidden = false;
          apply();
          showLive();
        })
        .on(RoomEvent.TrackUnsubscribed, (_track, publication) => { detach(publication.source); showLive(); })
        .on(RoomEvent.TrackMuted, () => showLive())
        .on(RoomEvent.TrackUnmuted, () => showLive())
        .on(RoomEvent.ParticipantDisconnected, () => {
          for (const source of [...sources.keys()]) detach(source);
          fallback('Student video offline · showing last snapshot');
        })
        .on(RoomEvent.Reconnecting, () => fallback('Reconnecting… · showing last snapshot'))
        .on(RoomEvent.Reconnected, () => { apply(); showLive(); })
        .on(RoomEvent.Disconnected, () => { if (!ended && room === channel) schedule(); });
      try {
        const { url, token } = await credentials(id);
        if (ended || room !== channel) return;
        await channel.connect(url, token, { autoSubscribe: false });
        if (ended) return channel.disconnect();
        apply();
        clearInterval(levelTimer);
        levelTimer = setInterval(showLevel, 250);
        if (!channel.remoteParticipants.size) fallback('Waiting for student video · snapshot shown');
      } catch {
        await channel.disconnect();
        if (!ended && room === channel) schedule();
      }
    }
    function schedule() {
      for (const source of [...sources.keys()]) detach(source);
      fallback('Reconnecting… · showing last snapshot');
      clearTimeout(retry);
      retry = setTimeout(connect, 5000);
    }
    fallback('Connecting… · snapshot shown');
    connect();
    return {
      apply,
      stop(text = 'Snapshot only') {
        ended = true;
        clearTimeout(retry);
        clearInterval(levelTimer);
        if (widget.meter) widget.meter.hidden = true;
        for (const source of [...sources.keys()]) detach(source);
        fallback(text);
        room?.disconnect().catch(() => {});
      },
    };
  }

  return {
    observe: node => intersection.observe(node),
    remove(node) { intersection.unobserve(node); visible.delete(node.dataset.attempt); reconcile(); },
    update: reconcile,
    setPageSize(value) { size = livePageSize(value); reconcile(); },
    get pageSize() { return size; },
    liveCount: () => connections.size,
    stop() { stopped = true; visible.clear(); intersection.disconnect(); reconcile(); },
  };
}
