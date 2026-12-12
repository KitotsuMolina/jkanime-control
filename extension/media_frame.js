(() => {
  if (globalThis.__jkAnimeMediaFrameInjected) return;
  globalThis.__jkAnimeMediaFrameInjected = true;

  const activeVideo = () => {
    const videos = Array.from(document.querySelectorAll('video'));
    return videos.find(video => !video.paused && video.getClientRects().length) ||
      videos.find(video => video.readyState > 0 && video.getClientRects().length) ||
      videos.find(video => video.getClientRects().length) || videos[0];
  };
  const play = async video => {
    if (!video.paused) return;
    let timer;
    try {
      await Promise.race([
        video.play(),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('El vídeo aún no está listo. Espera unos segundos y vuelve a pulsar Reproducir.')), 4000);
        })
      ]);
    } finally { clearTimeout(timer); }
  };
  const report = () => {
    const video = activeVideo();
    if (!video) return;
    const duration = Number.isFinite(video.duration) ? video.duration : 0;
    const state = {available: true, paused: video.paused,
      time: Number.isFinite(video.currentTime) ? video.currentTime : 0,
      duration, volume: video.volume, muted: video.muted,
      rate: video.playbackRate, seekable: video.seekable.length > 0,
      host: location.hostname};
    try { chrome.runtime.sendMessage({type: 'JK_MEDIA_STATE', state}).catch(() => {}); }
    catch (_) {}
  };
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message.type !== 'JK_PLAYER_COMMAND') return;
    const video = activeVideo();
    if (!video) { sendResponse({ok: false, missing: true, error: 'No se encontró un vídeo en este servidor.'}); return; }
    (async () => {
      const {action, value} = message.command || {};
      const amount = Number(value);
      if (action === 'play' || (action === 'toggle' && video.paused)) {
        await play(video);
      } else if (action === 'pause' || action === 'toggle') {
        video.pause();
      } else if (action === 'seek' && Number.isFinite(amount)) {
        video.currentTime = Math.max(0, Math.min(Number.isFinite(video.duration) ? video.duration : amount, amount));
      } else if (action === 'skip' && Number.isFinite(amount)) {
        video.currentTime = Math.max(0, Math.min(Number.isFinite(video.duration) ? video.duration : Infinity, video.currentTime + amount));
      } else if (action === 'volume' && Number.isFinite(amount)) {
        video.volume = Math.max(0, Math.min(1, amount));
        if (amount > 0) video.muted = false;
      } else if (action === 'mute') {
        video.muted = !video.muted;
      } else if (action === 'rate' && Number.isFinite(amount)) {
        video.playbackRate = Math.max(0.25, Math.min(4, amount));
      } else throw new Error('Acción del reproductor no válida.');
      report();
      sendResponse({ok: true});
    })().catch(error => sendResponse({ok: false, name: error.name, error: error.message || String(error)}));
    return true;
  });
  for (const event of ['play', 'playing', 'pause', 'timeupdate', 'durationchange', 'volumechange', 'ratechange', 'loadedmetadata', 'loadeddata', 'canplay']) {
    document.addEventListener(event, report, true);
  }
  report();
  setInterval(report, 1000);
})();
