import assert from 'node:assert/strict';
import { test } from 'node:test';
import express from 'express';
import { Op } from 'sequelize';

// No database connection in this suite. Override configuration before model imports.
const allowLocalHttp = process.env.SESSION_ALLOW_LOCAL_HTTP !== 'false';
Object.assign(process.env, {
  DB_HOST: '127.0.0.1', DB_PORT: '3306', DB_NAME: 'autospa_mock_tests',
  DB_USER: 'unused', DB_PASSWORD: '', DB_LOGGING: 'false', PORT: '0',
  SESSION_SECRET: 'test-session-secret-with-more-than-32-characters',
  NODE_ENV: 'production', SESSION_ALLOW_LOCAL_HTTP: String(allowLocalHttp),
});
const { sequelize, Service, Order, OrderStatusChange, User } = await import('../src/models/index.js');
const { presentOrder } = await import('../src/services/order-response.js');
const { hashPassword } = await import('../src/services/password-hash.js');

test('HTTP queries and shared error handler (mocks, without MySQL)', async (t) => {
  const originals = {
    authenticate: sequelize.authenticate, query: sequelize.query,
    services: Service.findAll, orders: Order.findAll, userFindOne: User.findOne,
    userFindByPk: User.findByPk, listen: express.application.listen,
    transaction: sequelize.transaction, orderFindByPk: Order.findByPk, statusChangeCreate: OrderStatusChange.create,
    serviceFindByPk: Service.findByPk, orderCreate: Order.create,
  };
  let server;
  let cookie;
  sequelize.authenticate = async () => {};
  sequelize.query = async () => [[{ version: '8.0.46' }]];
  express.application.listen = function (...args) {
    server = originals.listen.apply(this, args);
    return server;
  };
  t.after(async () => {
    express.application.listen = originals.listen;
    Service.findAll = originals.services;
    Order.findAll = originals.orders;
    User.findOne = originals.userFindOne;
    User.findByPk = originals.userFindByPk;
    sequelize.transaction = originals.transaction;
    Order.findByPk = originals.orderFindByPk;
    OrderStatusChange.create = originals.statusChangeCreate;
    Service.findByPk = originals.serviceFindByPk;
    Order.create = originals.orderCreate;
    sequelize.authenticate = originals.authenticate;
    sequelize.query = originals.query;
    await new Promise((resolve) => server.close(resolve));
    await sequelize.close();
  });
  await import('../src/server.js');
  if (!server.listening) await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  async function get(path) {
    const response = await fetch(base + path, { headers: cookie ? { cookie } : {} });
    return { status: response.status, body: await response.json() };
  }
  async function patch(path, body) {
    const headers = { 'Content-Type': 'application/json' };
    if (cookie) headers.cookie = cookie;
    const response = await fetch(base + path, { method: 'PATCH', headers, body: JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  }

  async function post(path, body, includeCookie = false, extraHeaders = {}) {
    const headers = { 'content-type': 'application/json', ...extraHeaders };
    if (includeCookie && cookie) headers.cookie = cookie;
    return fetch(base + path, { method: 'POST', headers, body: JSON.stringify(body) });
  }

  await t.test('authentication: invalid credentials, login, me, protected route and logout', async () => {
    const unauthenticatedOrder = await post('/orders', {});
    assert.equal(unauthenticatedOrder.status, 401);
    assert.equal((await unauthenticatedOrder.json()).error.code, 'AUTHENTICATION_REQUIRED');

    const password = ' secret ';
    const passwordHash = await hashPassword(password);
    User.findOne = async (options) => {
      assert.equal(options.where.email, 'personal@example.com');
      return {
        id: 1, name: 'Usuario de prueba', email: 'personal@example.com',
        passwordHash, isActive: true,
      };
    };
    User.findByPk = async (id) => {
      assert.equal(id, 1);
      return { id: 1, name: 'Usuario de prueba', email: 'personal@example.com', isActive: true };
    };

    assert.deepEqual(await get('/orders'), {
      status: 401,
      body: { error: { code: 'AUTHENTICATION_REQUIRED', message: 'Inicia sesión para continuar.', details: [] } },
    });

    const invalid = await post('/auth/login', {
      email: ' Personal@Example.com ', password: 'wrong',
    });
    assert.equal(invalid.status, 401);
    assert.equal((await invalid.json()).error.code, 'INVALID_CREDENTIALS');

    User.findOne = async () => ({
      id: 1, name: 'Usuario de prueba', email: 'personal@example.com',
      passwordHash, isActive: false,
    });
    const inactive = await post('/auth/login', {
      email: 'personal@example.com', password,
    });
    assert.equal(inactive.status, 401);
    User.findOne = async () => ({
      id: 1, name: 'Usuario de prueba', email: 'personal@example.com',
      passwordHash, isActive: true,
    });

    const login = await post('/auth/login', {
      email: ' Personal@Example.com ', password,
    });
    assert.equal(login.status, 200);
    assert.deepEqual(await login.json(), {
      data: { id: 1, name: 'Usuario de prueba', email: 'personal@example.com' },
    });
    const setCookie = login.headers.get('set-cookie');
    if (!allowLocalHttp) {
      assert.equal(setCookie, null);
      assert.equal((await get('/orders')).status, 401);
      const forwardedLogin = await post('/auth/login', { email: 'personal@example.com', password }, false, { 'X-Forwarded-Proto': 'https' });
      const forwardedCookie = forwardedLogin.headers.get('set-cookie');
      if (process.env.SESSION_TRUST_PROXY === '127.0.0.1') {
        assert.match(forwardedCookie, /; Secure/i);
        cookie = forwardedCookie.split(';', 1)[0];
        Order.findAll = async () => [];
        assert.equal((await get('/orders')).status, 200);
      } else {
        assert.equal(forwardedCookie, null);
      }
      return;
    }
    assert.match(setCookie, /HttpOnly/i);
    assert.match(setCookie, /SameSite=Lax/i);
    assert.doesNotMatch(setCookie, /; Secure/i);
    cookie = setCookie.split(';', 1)[0];

    assert.deepEqual(await get('/auth/me'), {
      status: 200,
      body: { data: { id: 1, name: 'Usuario de prueba', email: 'personal@example.com' } },
    });
    Order.findAll = async () => [];
    assert.equal((await get('/orders')).status, 200);

    const logout = await post('/auth/logout', null, true);
    assert.equal(logout.status, 200);
    assert.deepEqual(await logout.json(), { data: null });
    assert.equal((await get('/orders')).status, 401);
    const newLogin = await post('/auth/login', {
      email: 'personal@example.com', password,
    });
    assert.equal(newLogin.status, 200);
    cookie = newLogin.headers.get('set-cookie').split(';', 1)[0];
  });

  if (!allowLocalHttp) return;

  await t.test('services: projection, active filter, sort and decimal string', async () => {
    Service.findAll = async (options) => {
      assert.deepEqual(options, {
        attributes: ['id', 'name', 'description', 'price'],
        where: { isActive: true }, order: [['id', 'ASC']], raw: true,
      });
      return [{ id: 2, name: 'Lavado', description: null, price: '20.00' }];
    };
    assert.deepEqual(await get('/services'), {
      status: 200, body: { data: [{ id: 2, name: 'Lavado', description: null, price: '20.00' }] },
    });
  });
  await t.test('orders: real attributes, active states, stable order and historical values', async () => {
    const row = {
      id: 7, plate: 'ABC123', customerName: 'Ana', customerPhone: null,
      serviceId: 2, serviceName: 'Original', servicePrice: '20.00', status: 'ready',
      createdAt: new Date('2026-10-01T10:00:00Z'), updatedAt: new Date('2026-10-01T11:00:00Z'),
    };
    Order.findAll = async (options) => {
      assert.deepEqual(options.where.status[Op.in], ['waiting', 'washing', 'ready']);
      assert.deepEqual(options.order, [['createdAt', 'ASC'], ['id', 'ASC']]);
      assert.deepEqual(options.attributes, Object.keys(row));
      assert.equal(options.include, undefined);
      assert.equal(options.raw, true);
      return [row];
    };
    assert.deepEqual(await get('/orders'), { status: 200, body: { data: [presentOrder(row)] } });
  });
  await t.test('empty queries and unchanged health', async () => {
    Service.findAll = Order.findAll = async () => [];
    for (const path of ['/services', '/orders']) {
      assert.deepEqual(await get(path), { status: 200, body: { data: [] } });
    }
    assert.deepEqual(await get('/health'), {
  status: 200,
  body: {
    message: 'Backend de AutoSpa disponible',
    status: 'ok',
  },
});
  });
  await t.test('status changes reject requests without an authenticated user', async () => {
    const authenticatedCookie = cookie;
    cookie = undefined;
    assert.deepEqual(await patch('/orders/1/status', { expectedStatus: 'waiting', status: 'washing' }), {
      status: 401,
      body: { error: { code: 'AUTHENTICATION_REQUIRED', message: 'Inicia sesión para continuar.', details: [] } },
    });
    cookie = authenticatedCookie;
  });
  await t.test('authenticated status changes use the session, reject stale state and keep terminal rows', async () => {
    const transaction = { LOCK: { UPDATE: 'UPDATE' } };
    const events = [];
    const rows = [];
    sequelize.transaction = async (run) => run(transaction);
    Service.findByPk = async (id, options) => {
      assert.equal(id, 1);
      assert.deepEqual(options, { transaction, lock: 'UPDATE' });
      return { id, isActive: true, name: 'Lavado', price: '20.00' };
    };
    Order.create = async (values, options) => {
      assert.equal(values.createdByUserId, 1);
      assert.equal(values.status, 'waiting');
      assert.equal(options.transaction, transaction);
      const row = {
        ...values,
        id: rows.length + 1,
        createdAt: new Date('2026-11-01T15:00:00Z'),
        updatedAt: new Date('2026-11-01T15:00:00Z'),
        async save(options) {
          assert.equal(options.transaction, transaction);
          assert.deepEqual(options.fields, ['status', 'updatedAt']);
        },
      };
      rows.push(row);
      return row;
    };
    Order.findByPk = async (id, options) => {
      assert.deepEqual(options, { transaction, lock: 'UPDATE' });
      return rows.find((order) => order.id === id);
    };
    Order.findAll = async (options) => rows.filter((order) => options.where.status[Op.in].includes(order.status));
    OrderStatusChange.create = async (event, options) => {
      assert.equal(options.transaction, transaction);
      events.push(event);
    };

    for (const plate of ['ABC001', 'ABC002']) {
      const created = await post('/orders', { plate, customerName: 'Ana', serviceId: 1 }, true);
      assert.equal(created.status, 201);
      assert.equal((await created.json()).data.status, 'waiting');
    }
    const change = (id, expectedStatus, status, extra) => patch(`/orders/${id}/status`, { expectedStatus, status, ...extra });
    const started = await change(1, 'waiting', 'washing');
    assert.equal(started.status, 200);
    assert.equal(started.body.data.status, 'washing');
    assert.ok(started.body.data.updatedAt > started.body.data.createdAt);
    assert.equal((await get('/orders')).body.data.length, 2);
    assert.equal((await change(1, 'waiting', 'washing')).body.error.code, 'ORDER_STATUS_CONFLICT');
    assert.equal((await change(1, 'washing', 'delivered')).body.error.code, 'INVALID_STATUS_TRANSITION');
    assert.equal((await change(1, 'washing', 'ready')).status, 200);
    assert.equal((await change(1, 'ready', 'delivered')).status, 200);
    assert.equal((await change(2, 'waiting', 'cancelled', { reason: '   ' })).status, 422);
    assert.equal((await change(2, 'waiting', 'cancelled', { reason: ' Retiro ' })).status, 200);
    assert.equal((await change(3, 'waiting', 'washing')).status, 404);
    assert.deepEqual((await get('/orders')).body.data, []);
    assert.deepEqual(rows.map((order) => order.status), ['delivered', 'cancelled']);
    assert.deepEqual(events.map(({ orderId, fromStatus, toStatus, changedByUserId, reason }) =>
      [orderId, fromStatus, toStatus, changedByUserId, reason]), [
      [1, 'waiting', 'washing', 1, null],
      [1, 'washing', 'ready', 1, null],
      [1, 'ready', 'delivered', 1, null],
      [2, 'waiting', 'cancelled', 1, 'Retiro'],
    ]);
    assert.ok(events.every(({ changedAt }) => changedAt instanceof Date));
  });
  await t.test('temporary and unexpected errors have exact contract (injected errors)', async () => {
    for (const [code, status, apiCode, message] of [
      ['ECONNREFUSED', 503, 'TEMPORARILY_UNAVAILABLE', 'El servicio no está disponible temporalmente. Inténtalo nuevamente.'],
      ['ER_LOCK_DEADLOCK', 503, 'TEMPORARILY_UNAVAILABLE', 'El servicio no está disponible temporalmente. Inténtalo nuevamente.'],
      ['UNEXPECTED', 500, 'INTERNAL_ERROR', 'No se pudo completar la operación. Inténtalo nuevamente.'],
    ]) {
      Service.findAll = Order.findAll = async () => { throw Object.assign(new Error('private SQL'), { original: { code } }); };
      for (const path of ['/services', '/orders']) {
        assert.deepEqual(await get(path), { status, body: { error: { code: apiCode, message, details: [] } } });
      }
    }
  });
});
