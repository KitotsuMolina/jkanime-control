const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('el marco informa del vídeo y ejecuta los controles', async () => {
  const video = {
    paused: true, readyState: 4, currentTime: 30, duration: 120,
    volume: 1, muted: false, playbackRate: 1, seekable: {length: 1},
    getClientRects: () => [1],
    play: async function () { this.paused = false; },
    pause: function () { this.paused = true; }
  };
  let listener;
  const reports = [];
  const context = {
    document: {querySelectorAll: () => [video], addEventListener: () => {}},
    location: {hostname: 'player.example'},
    chrome: {runtime: {
      onMessage: {addListener: callback => { listener = callback; }},
      sendMessage: async message => { reports.push(message); }
    }},
    setInterval: () => {}, setTimeout, clearTimeout
  };
  vm.runInNewContext(fs.readFileSync(__dirname + '/media_frame.js', 'utf8'), context);
  const command = data => new Promise(resolve => listener({type: 'JK_PLAYER_COMMAND', command: data}, {}, resolve));
  assert.equal(reports[0].state.time, 30);
  assert.equal((await command({action: 'toggle'})).ok, true);
  assert.equal(video.paused, false);
  assert.equal((await command({action: 'pause'})).ok, true);
  assert.equal(video.paused, true);
  assert.equal((await command({action: 'play'})).ok, true);
  assert.equal(video.paused, false);
  await command({action: 'seek', value: 73});
  await command({action: 'skip', value: -10});
  assert.equal(video.currentTime, 63);
  await command({action: 'volume', value: 0.4});
  await command({action: 'mute'});
  await command({action: 'rate', value: 1.5});
  assert.equal(video.volume, 0.4);
  assert.equal(video.muted, true);
  assert.equal(video.playbackRate, 1.5);
});

test('el rechazo de Play se devuelve al fondo para activar el inicio remoto', async () => {
  const video = {
    paused: true, readyState: 4, currentTime: 0, duration: 120,
    volume: 1, muted: false, playbackRate: 1, seekable: {length: 1},
    getClientRects: () => [1],
    play: async () => { const error = Error('El navegador bloqueó la reproducción.'); error.name = 'NotAllowedError'; throw error; }
  };
  let listener;
  vm.runInNewContext(fs.readFileSync(__dirname + '/media_frame.js', 'utf8'), {
    document: {querySelectorAll: () => [video], addEventListener: () => {}},
    location: {hostname: 'player.example'},
    chrome: {runtime: {onMessage: {addListener: callback => { listener = callback; }},
      sendMessage: async () => {}}},
    setInterval: () => {}, setTimeout, clearTimeout
  });
  const result = await new Promise(resolve => listener({type: 'JK_PLAYER_COMMAND', command: {action: 'play'}}, {}, resolve));
  assert.equal(result.ok, false);
  assert.equal(result.name, 'NotAllowedError');
});

test('el estado y las órdenes del móvil llegan al marco del vídeo', async () => {
  let onMessage;
  let sentState;
  const delivered = [];
  const event = () => ({addListener: () => {}});
  const chrome = {
    runtime: {onInstalled: event(), onStartup: event(), onMessage: {addListener: callback => { onMessage = callback; }}},
    tabs: {onActivated: event(), onRemoved: event(), sendMessage: async (...args) => { delivered.push(args); return {ok: true}; }},
    webNavigation: {onCommitted: event(), onCompleted: event()},
    storage: {local: {get: async () => ({address: '192.168.1.2:8765', token: 'test'})}}
  };
  const context = {chrome, AbortController, setTimeout, clearTimeout, URL, importScripts: () => {},
    fetch: async (_url, options) => {
      sentState = JSON.parse(options.body).state;
      return {ok: true, json: async () => ({commands: [{type: 'player', action: 'seek', value: 73}]})};
    }};
  vm.runInNewContext(fs.readFileSync(__dirname + '/background.js', 'utf8'), context);
  const sender = {tab: {id: 7, url: 'https://jkanime.net/serie/1/', active: true}, frameId: 2};
  onMessage({type: 'JK_MEDIA_STATE', state: {available: true, time: 30, paused: false}}, sender);
  onMessage({type: 'JK_STATE', state: {player: {available: false}}}, {...sender, frameId: 0});
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(sentState.player.time, 30);
  assert.equal(delivered.length, 1);
  assert.equal(delivered[0][2].frameId, 2);
  assert.equal(delivered[0][1].command.value, 73);
});

test('el primer Play usa el gesto remoto y comunica un fallo al móvil', async () => {
  let onMessage;
  let commandPending = true;
  let lastState;
  let gestureFrame;
  const event = () => ({addListener: () => {}});
  const chrome = {
    runtime: {onInstalled: event(), onStartup: event(), onMessage: {addListener: callback => { onMessage = callback; }}},
    tabs: {onActivated: event(), onRemoved: event(), sendMessage: async () =>
      ({ok: false, name: 'NotAllowedError', error: 'Autoplay bloqueado'})},
    webNavigation: {onCommitted: event(), onCompleted: event()},
    permissions: {contains: async () => true},
    storage: {local: {get: async () => ({address: '192.168.1.2:8765', token: 'test'})}}
  };
  const context = {chrome, AbortController, setTimeout, clearTimeout, URL, importScripts: () => {},
    remotePlayWithGesture: async (_tabId, frameId) => {
      gestureFrame = frameId;
      return {ok: false, error: 'El reproductor rechazó el inicio.'};
    },
    fetch: async (_url, options) => {
      lastState = JSON.parse(options.body).state;
      const commands = commandPending ? [{type: 'player', action: 'play'}] : [];
      commandPending = false;
      return {ok: true, json: async () => ({commands})};
    }};
  vm.runInNewContext(fs.readFileSync(__dirname + '/background.js', 'utf8'), context);
  const sender = {tab: {id: 7, url: 'https://jkanime.net/serie/1/', active: true}, frameId: 2};
  onMessage({type: 'JK_MEDIA_STATE', state: {available: true, paused: true, host: 'player.example'}}, sender);
  onMessage({type: 'JK_STATE', state: {player: {available: false}}}, {...sender, frameId: 0});
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(gestureFrame, 2);
  onMessage({type: 'JK_STATE', state: {player: {available: false}}}, {...sender, frameId: 0});
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(lastState.error, 'El reproductor rechazó el inicio.');
});

test('el primer Play espera al marco nuevo antes de consumir la orden', async () => {
  let onMessage;
  let first = true;
  let lastState;
  const delivered = [];
  const event = () => ({addListener: () => {}});
  const chrome = {
    runtime: {onInstalled: event(), onStartup: event(), onMessage: {addListener: callback => { onMessage = callback; }}},
    tabs: {onActivated: event(), onRemoved: event(), sendMessage: async (...args) => {
      delivered.push(args); return {ok: true};
    }},
    webNavigation: {onCommitted: event(), onCompleted: event()},
    storage: {local: {get: async () => ({address: '192.168.1.2:8765', token: 'test'})}}
  };
  vm.runInNewContext(fs.readFileSync(__dirname + '/background.js', 'utf8'), {
    chrome, AbortController, setTimeout, clearTimeout, URL, importScripts: () => {},
    fetch: async (_url, options) => {
      lastState = JSON.parse(options.body).state;
      const commands = first ? [{type: 'player', action: 'play'}] : [];
      first = false;
      return {ok: true, json: async () => ({commands})};
    }
  });
  const sender = {tab: {id: 7, url: 'https://jkanime.net/serie/2/', active: true}, frameId: 2};
  const pageState = {player: {available: false}, error: 'Este servidor no permite controlar el reproductor desde la extensión.'};
  onMessage({type: 'JK_STATE', state: pageState}, {...sender, frameId: 0});
  setTimeout(() => onMessage({type: 'JK_MEDIA_STATE', state: {available: true, paused: true}}, sender), 50);
  await new Promise(resolve => setTimeout(resolve, 600));
  assert.equal(delivered.length, 1);
  assert.equal(delivered[0][2].frameId, 2);
  onMessage({type: 'JK_STATE', state: pageState}, {...sender, frameId: 0});
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(lastState.error, '');
});

test('la orden de aceptar aviso llega al reproductor desde el móvil', async () => {
  let onMessage;
  let dismissedTab;
  const event = () => ({addListener: () => {}});
  const chrome = {
    runtime: {onInstalled: event(), onStartup: event(), onMessage: {addListener: callback => { onMessage = callback; }}},
    tabs: {onActivated: event(), onRemoved: event(), get: async () => ({url: 'https://jkanime.net/serie/2/'})},
    webNavigation: {onCommitted: event(), onCompleted: event()},
    storage: {local: {get: async () => ({address: '192.168.1.2:8765', token: 'test'})}}
  };
  vm.runInNewContext(fs.readFileSync(__dirname + '/background.js', 'utf8'), {
    chrome, AbortController, setTimeout, clearTimeout, URL, importScripts: () => {},
    dismissPlayerNotice: async tabId => { dismissedTab = tabId; return {ok: true}; },
    fetch: async () => ({ok: true, json: async () =>
      ({commands: [{type: 'playerNotice', action: 'accept'}]})})
  });
  const sender = {tab: {id: 7, url: 'https://jkanime.net/serie/2/', active: true}, frameId: 0};
  onMessage({type: 'JK_STATE', state: {kind: 'episode'}}, sender);
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(dismissedTab, 7);
});

test('pantalla completa amplía el reproductor y restaura la ventana', async () => {
  let onMessage;
  let windowState = 'maximized';
  let nextCommand = {type: 'player', action: 'fullscreen', value: true};
  const saved = {};
  const delivered = [];
  const event = () => ({addListener: () => {}});
  const chrome = {
    runtime: {onInstalled: event(), onStartup: event(), onMessage: {addListener: callback => { onMessage = callback; }}},
    tabs: {onActivated: event(), onRemoved: event(), get: async () => ({url: 'https://jkanime.net/serie/1/', windowId: 3}),
      sendMessage: async (...args) => { delivered.push(args); return {ok: true}; }},
    webNavigation: {onCommitted: event(), onCompleted: event()},
    storage: {
      local: {get: async () => ({address: '192.168.1.2:8765', token: 'test'})},
      session: {get: async key => ({[key]: saved[key]}), set: async items => Object.assign(saved, items),
        remove: async key => { delete saved[key]; }}
    },
    windows: {get: async () => ({state: windowState}), update: async (_id, options) => { windowState = options.state; }}
  };
  vm.runInNewContext(fs.readFileSync(__dirname + '/background.js', 'utf8'),
    {chrome, AbortController, setTimeout, clearTimeout, URL, importScripts: () => {},
      fetch: async () => ({ok: true, json: async () => ({commands: [nextCommand]})})});
  const sender = {tab: {id: 7, url: 'https://jkanime.net/serie/1/', active: true}, frameId: 0};
  onMessage({type: 'JK_STATE', state: {player: {available: true}}}, sender);
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(windowState, 'fullscreen');
  assert.equal(delivered[0][2].frameId, 0);
  nextCommand = {type: 'player', action: 'fullscreen', value: false};
  onMessage({type: 'JK_STATE', state: {player: {available: true}}}, sender);
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(windowState, 'maximized');
  assert.equal(delivered[1][1].command.value, false);
});
