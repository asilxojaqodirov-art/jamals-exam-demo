import { Room, RoomEvent, Track, VideoPreset } from './livekit.mjs';
import { CAMERA, MIC, SCREEN } from './monitoring.js';

// Publish options per device. The student never subscribes to anything
// (autoSubscribe:false here, and the token grants canSubscribe:false).
export function publishOptions(device) {
  if (device === 'Mic') return { source: Track.Source.Microphone, audioPreset: { maxBitrate: MIC.maxBitrate }, dtx: MIC.dtx };
  if (device === 'Screen') return { source: Track.Source.ScreenShare, simulcast: false, screenShareEncoding: SCREEN.encoding };
  const low = CAMERA.low;
  return {
    source: Track.Source.Camera,
    simulcast: true,
    videoCodec: CAMERA.codec,
    videoEncoding: CAMERA.high,
    videoSimulcastLayers: [new VideoPreset(low.width, low.height, low.maxBitrate, low.maxFramerate)],
  };
}

export function captureConstraints(device) {
  const target = device === 'Screen' ? SCREEN.capture : CAMERA.capture;
  return {
    width: { ideal: target.width, max: target.width },
    height: { ideal: target.height, max: target.height },
    frameRate: { ideal: target.frameRate, max: target.frameRate },
  };
}

export function publisher(credentials, streams, active) {
  let room, reconnect, disposed = false, chain = Promise.resolve();
  const queue = callback => {
    chain = chain.then(callback).catch(() => {});
  };
  const devices = ['Camera', 'Mic', 'Screen'];
  async function sync() {
    if (!room || !active() || disposed) return;
    for (const device of devices) {
      const options = publishOptions(device);
      const track = streams[device]?.getTracks()[0];
      const participant = room.localParticipant;
      const previous = participant.getTrackPublication(options.source)?.track;
      if (previous?.mediaStreamTrack === track) continue;
      if (previous) await participant.unpublishTrack(previous, false);
      if (!active() || disposed || track?.readyState !== 'live') continue;
      if (device !== 'Mic') await track.applyConstraints(captureConstraints(device)).catch(() => {});
      await participant.publishTrack(track, options);
    }
  }
  async function connect() {
    if (!active() || disposed || room) return;
    const channel = new Room({ dynacast: true, stopLocalTrackOnUnpublish: false });
    try {
      const { url, token } = await credentials();
      if (!active() || disposed) return;
      room = channel;
      channel.on(RoomEvent.Disconnected, () => {
        if (room !== channel) return;
        room = undefined;
        retry();
      });
      await channel.connect(url, token, { autoSubscribe: false });
      if (!active() || disposed) return channel.disconnect(false);
      await sync();
    } catch {
      if (room === channel) room = undefined;
      await channel.disconnect(false);
      retry();
    }
  }
  function retry() {
    clearTimeout(reconnect);
    if (active() && !disposed) reconnect = setTimeout(() => queue(connect), 5000);
  }
  queue(connect);
  return {
    update: () => queue(sync),
    stop: () => {
      disposed = true;
      clearTimeout(reconnect);
      const channel = room;
      room = undefined;
      channel?.disconnect(false).catch(() => {});
    },
  };
}
