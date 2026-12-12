let targetTabId = null;
let inFlight = false;
const mediaByTab = new Map();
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
  restoreWindow(tabId).catch(() => {});
});
chrome.webNavigation.onCommitted.addListener(details => {
  const frames = mediaByTab.get(details.tabId);
  if (details.frameId === 0) {
    mediaByTab.delete(details.tabId);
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
    const response = await fetch('http://' + address + '/sync', {
      method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({token, state}), signal: controller.signal
    });
    if (!response.ok) return;
    const result = await response.json();
    for (const command of result.commands || []) {
      try {
        if (command.type === 'player' && command.action === 'fullscreen') {
          await setPlayerFullscreen(tabId, Boolean(command.value));
          continue;
        }
        if (command.type === 'player' && mediaFor(tabId)) {
          const [frameId] = mediaFor(tabId);
          const reply = await chrome.tabs.sendMessage(tabId, {type: 'JK_PLAYER_COMMAND', command}, {frameId});
          if (reply?.ok) continue;
        }
        await chrome.tabs.sendMessage(tabId, {type: 'JK_COMMAND', command}, {frameId: 0});
      }
      catch (_) { break; }
    }
  } catch (_) { /* Mobile may be offline. The next heartbeat retries. */ }
  finally { clearTimeout(timeout); }
}
