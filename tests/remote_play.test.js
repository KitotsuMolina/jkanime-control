const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '../extension/remote_play.js'), 'utf8');

test('inicio remoto alcanza un vídeo dentro de marcos de otro origen', async () => {
  const listeners = new Set();
  const calls = [];
  const debuggerApi = {
    onEvent: {addListener: listener => listeners.add(listener), removeListener: listener => listeners.delete(listener)},
    attach: async () => { calls.push('attach'); },
    detach: async () => { calls.push('detach'); },
    sendCommand: async (target, method, params) => {
      calls.push(method + ':' + (target.sessionId || 'root'));
      const emit = (sessionId, event, data) => {
        for (const listener of listeners) listener({tabId: 7, sessionId}, event, data);
      };
      if (method === 'Target.setAutoAttach' && !target.sessionId)
        emit(undefined, 'Target.attachedToTarget', {sessionId: 'player', targetInfo: {type: 'iframe'}});
      if (method === 'Runtime.enable')
        emit(target.sessionId, 'Runtime.executionContextCreated', {
          context: {id: target.sessionId ? 2 : 1, auxData: {isDefault: true}}
        });
      if (method === 'Runtime.evaluate') {
        assert.equal(params.userGesture, true);
        assert.equal(params.awaitPromise, true);
        assert.match(params.expression, /video\.play\(\)/);
        return {result: {value: {status: target.sessionId === 'player' ? 'playing' : 'other'}}};
      }
      return {};
    }
  };
  const context = vm.createContext({chrome: {
    debugger: debuggerApi,
    webNavigation: {getFrame: async () => ({url: 'https://player.example/episode'})}
  }, setTimeout, clearTimeout});
  vm.runInContext(source, context);
  assert.equal((await context.remotePlayWithGesture(7, 3)).ok, true);
  assert.ok(calls.includes('Runtime.evaluate:player'));
  assert.equal(calls.at(-1), 'detach');
  assert.equal(listeners.size, 0);
});

test('un fallo al adjuntar el depurador deja la extensión limpia', async () => {
  const listeners = new Set();
  let detached = false;
  const context = vm.createContext({chrome: {
    debugger: {
      onEvent: {addListener: listener => listeners.add(listener), removeListener: listener => listeners.delete(listener)},
      attach: async () => { throw Error('DevTools abierto'); },
      detach: async () => { detached = true; }
    },
    webNavigation: {getFrame: async () => ({url: 'https://player.example/episode'})}
  }, setTimeout, clearTimeout});
  vm.runInContext(source, context);
  const result = await context.remotePlayWithGesture(7, 3);
  assert.equal(result.ok, false);
  assert.match(result.error, /DevTools abierto/);
  assert.equal(detached, false);
  assert.equal(listeners.size, 0);
});
