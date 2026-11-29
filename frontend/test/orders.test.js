import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { JSDOM } from 'jsdom';
import { act, createElement } from 'react';
import { transformWithOxc } from 'vite';
import { createDemoOrder, getDemoOrders, updateDemoOrderStatus } from '../src/orders/mockOrdersApi.js';
import { updateOrderStatus } from '../src/orders/ordersApi.js';

const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost' });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const { createRoot } = await import('react-dom/client');
const source = new URL('../src/', import.meta.url);
const jsxFiles = (await readdir(source, { recursive: true })).filter((name) => name.endsWith('.jsx'));
const modules = new Map(await Promise.all(jsxFiles.map(async (name) => {
  const file = join(fileURLToPath(source), name);
  const { code } = await transformWithOxc(await readFile(file, 'utf8'), file, { jsx: { runtime: 'automatic' } });
  return [pathToFileURL(file).href, code];
})));
const jsxLoader = registerHooks({
  load(url, context, nextLoad) {
    if (modules.has(url)) return { format: 'module', shortCircuit: true, source: modules.get(url) };
    return nextLoad(url, context);
  },
});
const { default: App } = await import('../src/App.jsx');
jsxLoader.deregister();

const sample = {
  id: 1, status: 'waiting', plate: 'ABC001', customerName: 'Ana', serviceName: 'Lavado',
  createdAt: '2026-11-02T03:00:00.000Z', updatedAt: '2026-11-02T14:30:00.000Z',
};

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

const data = (value) => Response.json({ data: value });
const failure = (status, code) => Response.json({ error: { code, message: code, details: [] } }, { status });
const button = (name) => [...document.querySelectorAll('button')].find((item) => item.textContent.trim() === name);
const click = (name) => act(() => {
  assert.ok(button(name), `Botón visible: ${name}`);
  button(name).click();
});
const count = () => document.querySelector('.active-orders-counter strong').textContent;

async function mount(t, handler) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (path, options) => {
    if (path === '/api/auth/me') return data({ id: 1, name: 'Operador' });
    if (path === '/api/services') return data([]);
    return handler(path, options);
  };
  const root = createRoot(document.getElementById('root'));
  t.after(async () => {
    await act(() => root.unmount());
    globalThis.fetch = originalFetch;
  });
  await act(() => root.render(createElement(App)));
}

test('React changes each status once, ignores an older query and updates dates and count', async (t) => {
  let order = { ...sample };
  let nextRead;
  let nextPatch = deferred();
  const payloads = [];
  await mount(t, async (_path, options) => {
    if (options.method === 'PATCH') {
      const payload = JSON.parse(options.body);
      payloads.push(payload);
      if (nextPatch) {
        const pending = nextPatch;
        nextPatch = null;
        await pending.promise;
      }
      order = { ...order, status: payload.status };
      return data(order);
    }
    if (nextRead) {
      const pending = nextRead;
      nextRead = null;
      return pending.promise;
    }
    return data(order.status === 'delivered' ? [] : [order]);
  });

  assert.equal(count(), '1');
  assert.match(document.querySelector('.order-dates').textContent, /1\/11\/26.*22:00.*2\/11\/26.*09:30/);
  assert.ok(button('Cancelar'));
  assert.equal(button('Marcar como listo'), undefined);
  const patch = nextPatch;
  await act(() => {
    button('Iniciar lavado').click();
    button('Iniciar lavado').click();
  });
  assert.equal(payloads.length, 1);
  assert.match(document.body.textContent, /Procesando/);
  const oldRead = deferred();
  nextRead = oldRead;
  await click('Actualizar');
  await act(() => patch.resolve());
  await act(() => oldRead.resolve(data([sample])));
  assert.equal(button('Cancelar'), undefined);
  assert.match(document.body.textContent, /Lavado iniciado/);

  await click('Marcar como listo');
  assert.equal(button('Marcar como listo'), undefined);
  await click('Marcar como entregado');
  assert.equal(count(), '0');
  assert.equal(document.querySelectorAll('tbody tr').length, 0);
  assert.deepEqual(payloads, [
    { expectedStatus: 'waiting', status: 'washing' },
    { expectedStatus: 'washing', status: 'ready' },
    { expectedStatus: 'ready', status: 'delivered' },
  ]);
});

async function enterReason(value) {
  const field = document.querySelector('textarea');
  await act(() => {
    Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set.call(field, value);
    field.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
}

test('React validates and confirms a cancellation, preserving success when the reload fails', async (t) => {
  const payloads = [];
  let failRead = false;
  await mount(t, async (_path, options) => {
    if (options.method === 'PATCH') {
      payloads.push(JSON.parse(options.body));
      failRead = true;
      return data({ ...sample, status: 'cancelled' });
    }
    return failRead ? failure(503, 'TEMPORARILY_UNAVAILABLE') : data([sample]);
  });
  await click('Cancelar');
  await click('Volver');
  assert.equal(payloads.length, 0);
  await click('Cancelar');
  await click('Confirmar cancelación');
  assert.match(document.querySelector('.order-action-error').textContent, /255 caracteres/);
  await enterReason('x'.repeat(256));
  await click('Confirmar cancelación');
  assert.equal(payloads.length, 0);
  await enterReason('  El cliente se retira.  ');
  await click('Confirmar cancelación');
  assert.deepEqual(payloads, [{ expectedStatus: 'waiting', status: 'cancelled', reason: 'El cliente se retira.' }]);
  assert.equal(count(), '0');
  assert.match(document.body.textContent, /Orden cancelada/);
  assert.match(document.body.textContent, /No se pudo actualizar el listado/);
  assert.ok(button('Volver a intentar'));
});

test('React refreshes after a 409 without repeating PATCH and returns to login on a 401', async (t) => {
  let patches = 0;
  await mount(t, async (_path, options) => {
    if (options.method === 'PATCH') {
      patches += 1;
      return patches === 1 ? failure(409, 'ORDER_STATUS_CONFLICT') : failure(401, 'AUTHENTICATION_REQUIRED');
    }
    return data([{ ...sample, status: patches ? 'washing' : 'waiting' }]);
  });
  await click('Iniciar lavado');
  assert.equal(patches, 1);
  assert.match(document.body.textContent, /Revisa el estado actual/);
  assert.ok(button('Marcar como listo'));
  await click('Marcar como listo');
  assert.match(document.body.textContent, /Tu sesión terminó/);
  assert.ok(button('Iniciar sesión'));
});

test('HTTP client preserves PATCH error status, code and details', async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async (path, options) => {
    assert.equal(path, '/api/orders/1/status');
    assert.equal(options.method, 'PATCH');
    assert.equal(options.credentials, 'same-origin');
    const details = [{ field: 'reason', message: 'Motivo requerido' }];
    return Response.json({ error: { code: 'VALIDATION_ERROR', details } }, { status: 422 });
  };
  await assert.rejects(updateOrderStatus(1, { expectedStatus: 'waiting', status: 'cancelled' }), {
    status: 422, code: 'VALIDATION_ERROR', details: [{ field: 'reason', message: 'Motivo requerido' }],
  });
});

test('demo validates transitions, detects stale state and preserves terminal orders locally', async () => {
  window.localStorage.clear();
  const first = await createDemoOrder({ plate: 'ABC001', customerName: 'Ana', serviceId: 1 });
  const second = await createDemoOrder({ plate: 'ABC002', customerName: 'Ana', serviceId: 1 });
  const change = (order, expectedStatus, status, reason) =>
    updateDemoOrderStatus(order.id, { expectedStatus, status, reason });
  await assert.rejects(change(first, 'waiting', 'delivered'), { status: 409, code: 'INVALID_STATUS_TRANSITION' });
  await assert.rejects(change(second, 'waiting', 'cancelled', '  '), { status: 422 });
  const washing = await change(first, 'waiting', 'washing');
  assert.equal(washing.status, 'washing');
  assert.ok(washing.updatedAt > first.updatedAt);
  assert.equal(washing.createdAt, first.createdAt);
  await assert.rejects(change(first, 'waiting', 'washing'), { status: 409, code: 'ORDER_STATUS_CONFLICT' });
  await change(first, 'washing', 'ready');
  await change(first, 'ready', 'delivered');
  await change(second, 'waiting', 'cancelled', '  Retiro  ');
  assert.deepEqual(await getDemoOrders(), []);
  const saved = JSON.parse(window.localStorage.getItem('autospa.prototype.orders.v1'));
  assert.deepEqual(saved.map(({ status }) => status), ['delivered', 'cancelled']);
  assert.equal(saved[1].cancellationReason, 'Retiro');
});

test.after(() => dom.window.close());
