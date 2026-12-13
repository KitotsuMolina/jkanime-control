const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '../extension/remote_play.js'), 'utf8');

test('el aviso se acepta solo con su texto y botón exactos', () => {
  const context = vm.createContext({});
  vm.runInContext(source, context);
  const expression = vm.runInContext('noticeExpression', context);
  const tryNotice = (message, label) => {
    let clicked = false;
    const body = {innerText: message};
    const modal = {textContent: message + ' ' + label, parentElement: body};
    const button = {
      tagName: 'BUTTON', textContent: label, parentElement: modal,
      getClientRects: () => [1], click: () => { clicked = true; }
    };
    const document = {body, querySelectorAll: () => [button],
      defaultView: {getComputedStyle: () => ({visibility: 'visible'})}};
    button.ownerDocument = document;
    const result = vm.runInNewContext(expression, {document});
    return {clicked, status: result.status};
  };
  const warning = 'Este reproductor contiene publicidad y ventanas emergentes ajenas a nosotros.';
  assert.deepEqual(tryNotice(warning, 'Aceptar y Continuar'), {clicked: true, status: 'clicked'});
  assert.deepEqual(tryNotice('Acepta las condiciones de pago.', 'Aceptar y Continuar'),
    {clicked: false, status: 'other'});
  assert.deepEqual(tryNotice(warning, 'Aceptar todas las cookies'),
    {clicked: false, status: 'other'});
});

test('el botón del móvil busca el aviso también en un marco externo', async () => {
  const listeners = new Set();
  let detached = false;
  const emit = (sessionId, method, params) => {
    for (const listener of listeners) listener({tabId: 7, sessionId}, method, params);
  };
  const context = vm.createContext({chrome: {
    debugger: {
      onEvent: {addListener: listener => listeners.add(listener), removeListener: listener => listeners.delete(listener)},
      attach: async () => {}, detach: async () => { detached = true; },
      sendCommand: async (target, method, params) => {
        if (method === 'Target.setAutoAttach' && !target.sessionId)
          emit(undefined, 'Target.attachedToTarget', {sessionId: 'player', targetInfo: {type: 'iframe'}});
        if (method === 'Runtime.enable')
          emit(target.sessionId, 'Runtime.executionContextCreated', {
            context: {id: target.sessionId ? 2 : 1, auxData: {isDefault: true}}
          });
        if (method === 'Runtime.evaluate') {
          assert.equal(params.userGesture, true);
          assert.match(params.expression, /aceptar y continuar/);
          return {result: {value: {status: target.sessionId ? 'clicked' : 'other'}}};
        }
        return {};
      }
    },
    webNavigation: {getFrame: async () => { throw Error('No debe buscar un marco concreto.'); }}
  }, setTimeout, clearTimeout});
  vm.runInContext(source, context);
  assert.equal((await context.dismissPlayerNotice(7)).ok, true);
  assert.equal(detached, true);
  assert.equal(listeners.size, 0);
});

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
