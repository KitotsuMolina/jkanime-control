importScripts('remote_play.js');
let targetTabId = null;
let inFlight = false;
const mediaByTab = new Map();
const playerErrors = new Map();
const noticeErrors = new Map();
const isJk = url => /^https:\/\/jkanime\.(net|ro)\//.test(url || '');
const fullscreenKey = tabId => 'fullscreen_' + tabId;
async function restoreWindow(tabId) {
  const key = fullscreenKey(tabId);
  const saved = (await chrome.storage.session.get(key))[key];
  if (!saved) return;
  try {
    const current = await chrome.windows.get(saved.windowId);
    if (current.state === 'fullscreen')
      await chrome.windows.update(saved.windowId, {state: saved.previousState});
  } catch (_) {}
  await chrome.storage.session.remove(key);
}
async function setPlayerFullscreen(tabId, enabled) {
  const tab = await chrome.tabs.get(tabId);
  if (!isJk(tab.url)) return;
  const key = fullscreenKey(tabId);
  if (!enabled) {
    try { await chrome.tabs.sendMessage(tabId, {type: 'JK_COMMAND', command: {type: 'player', action: 'fullscreen', value: false}}, {frameId: 0}); }
    catch (_) {}
    await restoreWindow(tabId);
    return;
  }
  const reply = await chrome.tabs.sendMessage(tabId,
    {type: 'JK_COMMAND', command: {type: 'player', action: 'fullscreen', value: true}}, {frameId: 0});
  if (!reply?.ok) return;
  const current = await chrome.windows.get(tab.windowId);
  if (current.state === 'fullscreen') return;
  try {
    await chrome.storage.session.set({[key]: {windowId: tab.windowId, previousState: current.state}});
    await chrome.windows.update(tab.windowId, {state: 'fullscreen'});
  } catch (error) {
    await restoreWindow(tabId);
    try { await chrome.tabs.sendMessage(tabId, {type: 'JK_COMMAND', command: {type: 'player', action: 'fullscreen', value: false}}, {frameId: 0}); }
    catch (_) {}
    throw error;
  }
}
const mediaFor = tabId => {
  const frames = mediaByTab.get(tabId);
  if (!frames) return null;
  return Array.from(frames.entries())
    .filter(([, item]) => Date.now() - item.seen < 3500)
    .sort((a, b) => (Number(a[1].state.paused) - Number(b[1].state.paused)) ||
      (Number(b[0] !== 0) - Number(a[0] !== 0)) || (b[1].seen - a[1].seen))[0] || null;
};
async function waitForMedia(tabId) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const media = mediaFor(tabId);
    if (media) return media;
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  return mediaFor(tabId);
}
async function activateExistingTabs() {
  const tabs = await chrome.tabs.query({url: ['https://jkanime.net/*', 'https://jkanime.ro/*']});
  for (const tab of tabs) {
    try {
      await chrome.scripting.executeScript({target: {tabId: tab.id}, files: ['content.js']});
      const frames = await chrome.webNavigation.getAllFrames({tabId: tab.id}) || [];
      for (const frame of frames) {
        try { await chrome.scripting.executeScript({target: {tabId: tab.id, frameIds: [frame.frameId]}, files: ['media_frame.js']}); }
        catch (_) {}
      }
    }
    catch (_) {}
  }
}
chrome.runtime.onInstalled.addListener(() => { activateExistingTabs().catch(() => {}); });
chrome.runtime.onStartup.addListener(() => { activateExistingTabs().catch(() => {}); });
chrome.tabs.onActivated.addListener(async ({tabId}) => {
  try {
    const tab = await chrome.tabs.get(tabId);
    if (tab.url && /^https:\/\/jkanime\.(net|ro)\//.test(tab.url)) targetTabId = tabId;
  } catch (_) {}
});
chrome.tabs.onRemoved.addListener(tabId => {
  if (targetTabId === tabId) targetTabId = null;
  mediaByTab.delete(tabId);
  playerErrors.delete(tabId);
  noticeErrors.delete(tabId);
  restoreWindow(tabId).catch(() => {});
});
chrome.webNavigation.onCommitted.addListener(details => {
  const frames = mediaByTab.get(details.tabId);
  if (details.frameId === 0) {
    mediaByTab.delete(details.tabId);
    playerErrors.delete(details.tabId);
    noticeErrors.delete(details.tabId);
    restoreWindow(details.tabId).catch(() => {});
  }
  else frames?.delete(details.frameId);
});
chrome.webNavigation.onCompleted.addListener(async details => {
  if (!details.frameId || !/^https?:\/\//.test(details.url)) return;
  try {
    const tab = await chrome.tabs.get(details.tabId);
    if (!isJk(tab.url)) return;
    const origin = new URL(details.url).origin + '/*';
    if (!await chrome.permissions.contains({origins: [origin]})) return;
    await chrome.scripting.executeScript({target: {tabId: details.tabId, frameIds: [details.frameId]}, files: ['media_frame.js']});
  } catch (_) {}
});
chrome.runtime.onMessage.addListener((message, sender) => {
  if (!sender.tab || !isJk(sender.tab.url)) return;
  if (message.type === 'JK_FULLSCREEN_EXIT' && sender.frameId === 0) {
    restoreWindow(sender.tab.id).catch(() => {});
    return;
  }
  if (message.type === 'JK_MEDIA_STATE') {
    const frames = mediaByTab.get(sender.tab.id) || new Map();
    frames.set(sender.frameId, {state: message.state, seen: Date.now()});
    mediaByTab.set(sender.tab.id, frames);
    if (!message.state.paused ||
        playerErrors.get(sender.tab.id) === 'Este servidor no permite controlar el reproductor desde la extensión.')
      playerErrors.delete(sender.tab.id);
    return;
  }
  if (message.type !== 'JK_STATE' || sender.frameId !== 0 || inFlight) return;
  const tabId = sender.tab.id;
  if (targetTabId === null || sender.tab.active) targetTabId = tabId;
  if (tabId !== targetTabId) return;
  inFlight = true;
  sync(message.state, tabId).finally(() => { inFlight = false; });
});
async function sync(state, tabId) {
  const {address, token} = await chrome.storage.local.get(['address', 'token']);
  if (!address || !token) return;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3000);
  try {
    const media = mediaFor(tabId);
    if (media) state.player = media[1].state;
    if (media && state.error === 'Este servidor no permite controlar el reproductor desde la extensión.') state.error = '';
    if (playerErrors.has(tabId)) state.error = playerErrors.get(tabId);
    const noticeError = noticeErrors.get(tabId);
    if (noticeError && noticeError.expires > Date.now()) state.error = noticeError.text;
    else noticeErrors.delete(tabId);
    const response = await fetch('http://' + address + '/sync', {
      method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({token, state}), signal: controller.signal
    });
    if (!response.ok) return;
    const result = await response.json();
    for (const command of result.commands || []) {
      try {
        if (command.type === 'playerNotice' && command.action === 'accept') {
          const tab = await chrome.tabs.get(tabId);
          const reply = isJk(tab.url) ? await dismissPlayerNotice(tabId) :
            {ok: false, error: 'Abre un episodio de JKAnime para aceptar el aviso.'};
          if (reply.ok) noticeErrors.delete(tabId);
          else noticeErrors.set(tabId, {text: reply.error || 'No se pudo cerrar el aviso.', expires: Date.now() + 8000});
          continue;
        }
        if (command.type === 'player' && command.action === 'fullscreen') {
          await setPlayerFullscreen(tabId, Boolean(command.value));
          continue;
        }
        if (command.type === 'player') {
          const starting = command.action === 'play' || command.action === 'toggle';
          const currentMedia = mediaFor(tabId) || (starting ? await waitForMedia(tabId) : null);
          if (currentMedia) {
            const [frameId, item] = currentMedia;
            let reply;
            try { reply = await chrome.tabs.sendMessage(tabId, {type: 'JK_PLAYER_COMMAND', command}, {frameId}); }
            catch (_) { /* The frame may have navigated. Try the JKAnime page below. */ }
            if (reply?.ok) { playerErrors.delete(tabId); continue; }
            if (reply && !reply.missing) {
              if (command.action === 'play' || (command.action === 'toggle' && item.state.paused)) {
                const started = await remotePlayWithGesture(tabId, frameId);
                if (started.ok) { playerErrors.delete(tabId); continue; }
                reply = started;
              }
              const host = item.state.host || 'este servidor';
              playerErrors.set(tabId, reply.error || `No se pudo controlar el reproductor en ${host}.`);
              continue;
            }
          }
          const fallback = await chrome.tabs.sendMessage(tabId, {type: 'JK_COMMAND', command}, {frameId: 0});
          if (fallback?.ok) playerErrors.delete(tabId);
          else if ((command.action === 'play' || command.action === 'toggle') &&
                   fallback?.error !== 'Este servidor no permite controlar el reproductor desde la extensión.') {
            const started = await remotePlayWithGesture(tabId, 0);
            if (started.ok) playerErrors.delete(tabId);
            else playerErrors.set(tabId, started.error);
          } else playerErrors.set(tabId, fallback?.error || 'No se pudo iniciar el reproductor.');
          continue;
        }
        await chrome.tabs.sendMessage(tabId, {type: 'JK_COMMAND', command}, {frameId: 0});
      }
      catch (_) { break; }
    }
  } catch (_) { /* Mobile may be offline. The next heartbeat retries. */ }
  finally { clearTimeout(timeout); }
}
