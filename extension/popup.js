const addressInput = document.getElementById('address');
const tokenInput = document.getElementById('token');
const status = document.getElementById('status');
const qrPanel = document.getElementById('qrPanel');
const qrHint = document.getElementById('qrHint');
let qrTimer;
chrome.storage.local.get(['address', 'token'], value => {
  addressInput.value = value.address || '';
  tokenInput.value = value.token || '';
});
async function showQr() {
  try {
    const response = await fetch('http://127.0.0.1:8766/session', {cache: 'no-store'});
    if (!response.ok) throw new Error('helper unavailable');
    const data = await response.json();
    const code = qrcode(0, 'M');
    code.addData(data.uri);
    code.make();
    document.getElementById('qr').innerHTML = code.createSvgTag({cellSize: 5, margin: 4});
    qrPanel.hidden = false;
    status.textContent = '';
    if (qrTimer) clearInterval(qrTimer);
    const check = async () => {
      try {
        const reply = await fetch('http://127.0.0.1:8766/result', {cache: 'no-store'});
        const result = await reply.json();
        if (result.pair?.address && result.pair?.token) {
          addressInput.value = result.pair.address;
          tokenInput.value = result.pair.token;
          qrHint.textContent = 'Móvil detectado. Pulsa «Conectar» para terminar.';
          clearInterval(qrTimer);
        }
      } catch (_) {}
    };
    await check();
    if (!data.paired) qrTimer = setInterval(check, 1200);
  } catch (_) {
    status.textContent = 'Inicia run-pairing.sh en el portátil y vuelve a pulsar «Mostrar QR».';
  }
}
document.getElementById('showQr').addEventListener('click', showQr);
document.getElementById('newQr').addEventListener('click', async () => {
  try {
    await fetch('http://127.0.0.1:8766/reset', {method: 'POST'});
    qrHint.textContent = 'Esperando al móvil…';
    await showQr();
  } catch (_) { status.textContent = 'No se pudo generar otro QR.'; }
});
document.getElementById('save').addEventListener('click', async () => {
  const rawAddress = addressInput.value.trim();
  const address = rawAddress.includes(':') ? rawAddress : rawAddress + ':8765';
  const token = tokenInput.value.trim();
  const match = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?::\d{2,5})?$/.test(address);
  if (!match || !token) { status.textContent = 'Revisa la dirección y el código.'; return; }
  const origin = 'http://' + address.split(':')[0] + '/*';
  const granted = await chrome.permissions.request({origins: [origin]});
  if (!granted) { status.textContent = 'Chrome no concedió acceso al móvil.'; return; }
  status.textContent = 'Probando la conexión…';
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch('http://' + address + '/pair', {
      method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({token}), signal: controller.signal
    });
    if (!response.ok) {
      status.textContent = response.status === 401 ? 'El código no coincide con la app.' : 'El móvil rechazó la conexión.';
      return;
    }
    await chrome.storage.local.set({address, token});
    const tabs = await chrome.tabs.query({url: ['https://jkanime.net/*', 'https://jkanime.ro/*']});
    let activated = 0;
    for (const tab of tabs) {
      try {
        await chrome.scripting.executeScript({target: {tabId: tab.id}, files: ['content.js']});
        const frames = await chrome.webNavigation.getAllFrames({tabId: tab.id}) || [];
        for (const frame of frames) {
          try { await chrome.scripting.executeScript({target: {tabId: tab.id, frameIds: [frame.frameId]}, files: ['media_frame.js']}); }
          catch (_) {}
        }
        activated++;
      } catch (_) {}
    }
    status.textContent = activated ? 'Emparejado. Pestaña de JKAnime activada.' :
      tabs.length ? 'Emparejado. Recarga la pestaña de JKAnime.' :
      'Emparejado. Abre JKAnime en este navegador.';
  } catch (_) {
    status.textContent = 'Sin conexión. Revisa la Wi‑Fi, la IP y los permisos de red local de Chrome.';
  } finally { clearTimeout(timeout); }
});
document.getElementById('enableExternal').addEventListener('click', async () => {
  try {
    const tabs = await chrome.tabs.query({active: true, currentWindow: true});
    const tab = tabs.find(item => /^https:\/\/jkanime\.(net|ro)\//.test(item.url || ''));
    if (!tab) { status.textContent = 'Abre el episodio de JKAnime antes de activar el servidor.'; return; }
    const frames = (await chrome.webNavigation.getAllFrames({tabId: tab.id}) || [])
      .filter(frame => frame.frameId !== 0 && /^https:\/\//.test(frame.url));
    const origins = [...new Set(frames.map(frame => new URL(frame.url).origin)
      .filter(origin => !/^https:\/\/jkanime\.(net|ro)$/.test(origin)))];
    if (!origins.length) {
      status.textContent = 'El servidor actual es de JKAnime. Recarga el episodio para activar sus controles.';
      return;
    }
    const granted = await chrome.permissions.request({origins: origins.map(origin => origin + '/*')});
    if (!granted) { status.textContent = 'No se concedió acceso al reproductor externo.'; return; }
    let injected = 0;
    for (const frame of frames) {
      if (!origins.includes(new URL(frame.url).origin)) continue;
      try {
        await chrome.scripting.executeScript({target: {tabId: tab.id, frameIds: [frame.frameId]}, files: ['media_frame.js']});
        injected++;
      } catch (_) {}
    }
    status.textContent = injected ? 'Controles activados. Abre la app para manejar el vídeo.' :
      'Permiso guardado. Recarga el episodio para activar el vídeo.';
  } catch (error) {
    status.textContent = 'No se pudo acceder al servidor actual: ' + (error.message || String(error));
  }
});
const remotePlayButton = document.getElementById('enableRemotePlay');
chrome.permissions.contains({permissions: ['debugger']}).then(enabled => {
  if (enabled) { remotePlayButton.textContent = 'Inicio remoto activado'; remotePlayButton.disabled = true; }
});
remotePlayButton.addEventListener('click', async () => {
  try {
    const granted = await chrome.permissions.request({permissions: ['debugger']});
    if (!granted) { status.textContent = 'No se concedió el permiso de inicio remoto.'; return; }
    remotePlayButton.textContent = 'Inicio remoto activado';
    remotePlayButton.disabled = true;
    status.textContent = 'Listo. Si Brave bloquea el primer Play, la extensión intentará iniciarlo desde el móvil.';
  } catch (error) {
    status.textContent = 'No se pudo activar el inicio remoto: ' + (error.message || String(error));
  }
});
