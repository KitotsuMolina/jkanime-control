// Runs only after the user grants the optional debugger permission in the popup.
globalThis.remotePlayWithGesture = async (tabId, frameId) => {
  let frame;
  try { frame = await chrome.webNavigation.getFrame({tabId, frameId}); }
  catch (_) { /* The player may have navigated. */ }
  const frameUrl = frame?.url;
  if (!frameUrl || !/^https?:\/\//.test(frameUrl))
    return {ok: false, error: 'El reproductor cambió de página. Espera un momento y vuelve a pulsar Reproducir.'};

  const root = {tabId};
  const contexts = [];
  const enabling = [];
  const onEvent = (source, method, params) => {
    if (source.tabId !== tabId) return;
    if (method === 'Runtime.executionContextCreated' && params?.context?.auxData?.isDefault) {
      contexts.push({sessionId: source.sessionId, contextId: params.context.id});
    } else if (method === 'Target.attachedToTarget' && params?.sessionId && params.targetInfo?.type === 'iframe') {
      const child = {tabId, sessionId: params.sessionId};
      enabling.push((async () => {
        await chrome.debugger.sendCommand(child, 'Runtime.enable');
        await chrome.debugger.sendCommand(child, 'Target.setAutoAttach', {
          autoAttach: true, waitForDebuggerOnStart: false, flatten: true,
          filter: [{type: 'iframe', exclude: false}]
        });
      })().catch(() => {}));
    }
  };
  chrome.debugger.onEvent.addListener(onEvent);
  let attached = false;
  try {
    await chrome.debugger.attach(root, '1.3');
    attached = true;
    await chrome.debugger.sendCommand(root, 'Target.setAutoAttach',
      {autoAttach: true, waitForDebuggerOnStart: false, flatten: true,
        filter: [{type: 'iframe', exclude: false}]});
    await chrome.debugger.sendCommand(root, 'Runtime.enable');
    await new Promise(resolve => setTimeout(resolve, 250));
    let processed = 0;
    for (let depth = 0; depth < 10; depth++) {
      const batch = enabling.slice(processed);
      processed = enabling.length;
      await Promise.allSettled(batch);
      await new Promise(resolve => setTimeout(resolve, 50));
      if (enabling.length === processed) break;
    }

    const expression = `
      (async () => {
        if (typeof document === 'undefined' || location.href.split('#')[0] !== ${JSON.stringify(frameUrl.split('#')[0])})
          return {status: 'other'};
        const videos = Array.from(document.querySelectorAll('video'));
        const video = videos.find(v => !v.paused && v.getClientRects().length) ||
          videos.find(v => v.readyState > 0 && v.getClientRects().length) ||
          videos.find(v => v.getClientRects().length) || videos[0];
        if (!video) return {status: 'missing'};
        if (!video.paused) return {status: 'playing'};
        let timer;
        try {
          await Promise.race([video.play(), new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error('El vídeo aún no está listo.')), 4000);
          })]);
          return {status: video.paused ? 'paused' : 'playing'};
        } catch (error) {
          return {status: 'error', error: error.message || String(error)};
        } finally { clearTimeout(timer); }
      })()
    `;
    let lastError = '';
    for (const context of contexts) {
      try {
        const target = context.sessionId ? {tabId, sessionId: context.sessionId} : root;
        const result = await chrome.debugger.sendCommand(target, 'Runtime.evaluate', {
          expression, contextId: context.contextId, userGesture: true,
          awaitPromise: true, returnByValue: true
        });
        const value = result.result?.value;
        if (value?.status === 'playing') return {ok: true};
        if (value?.status === 'error') lastError = value.error;
      } catch (_) { /* A frame may navigate while the command is in flight. */ }
    }
    return {ok: false, error: lastError || 'No se pudo iniciar el vídeo en el servidor actual.'};
  } catch (error) {
    return {ok: false, error: 'El navegador no permitió activar la pestaña: ' + (error.message || String(error))};
  } finally {
    if (attached) await chrome.debugger.detach(root).catch(() => {});
    chrome.debugger.onEvent.removeListener(onEvent);
  }
};
