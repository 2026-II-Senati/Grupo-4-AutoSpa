import { isActiveOrder, normalizeCancellationReason, orderActions } from './orderStatus.js';

const STORAGE_KEY = 'autospa.prototype.orders.v1';
const MAX_WASHING_ORDERS = 2;

// Datos de demostración alineados con el contrato; no representan servicios reales del negocio.
const demoServices = [
  { id: 1, name: 'Lavado básico', description: 'Lavado exterior', price: '20.00' },
  { id: 2, name: 'Lavado completo', description: 'Lavado exterior e interior', price: '35.00' },
  { id: 3, name: 'Encerado', description: 'Lavado y encerado de carrocería', price: '50.00' },
];

function waitForDemoResponse() {
  return new Promise((resolve) => window.setTimeout(resolve, 250));
}

function readOrders() {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    return saved ? JSON.parse(saved) : [];
  } catch {
    throw new Error('No se pudieron leer las órdenes de demostración de este navegador.');
  }
}

function saveOrders(orders) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(orders));
  } catch {
    throw new Error('El navegador no pudo guardar la orden de demostración. Revisa el espacio disponible.');
  }
}

export async function getDemoServices() {
  await waitForDemoResponse();
  return demoServices.map((service) => ({ ...service }));
}

export async function getDemoOrders() {
  await waitForDemoResponse();
  return readOrders()
    .filter(isActiveOrder)
    .sort((first, second) => first.createdAt.localeCompare(second.createdAt) || first.id - second.id);
}

export async function createDemoOrder(order) {
  await waitForDemoResponse();

  const service = demoServices.find((item) => item.id === order.serviceId);
  if (!service) {
    throw new Error('El servicio seleccionado no está disponible.');
  }

  const orders = readOrders();
  if (orders.some((item) => item.plate === order.plate && isActiveOrder(item))) {
    throw new Error('La placa ya tiene una orden activa.');
  }

  const now = new Date().toISOString();
  const nextId = orders.reduce((maximum, item) => Math.max(maximum, item.id), 0) + 1;
  const waitingOrdersAtArrival = orders.filter((item) => item.status === 'waiting').length;
  const washingOrdersAtArrival = orders.filter((item) => item.status === 'washing').length;
  const createdOrder = {
    id: nextId,
    plate: order.plate,
    customerName: order.customerName,
    customerPhone: order.customerPhone || null,
    serviceId: service.id,
    serviceName: service.name,
    servicePrice: service.price,
    waitingOrdersAtArrival,
    washingOrdersAtArrival,
    status: 'waiting',
    createdAt: now,
    updatedAt: now,
  };

  saveOrders([...orders, createdOrder]);
  return createdOrder;
}

function statusError(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

export async function updateDemoOrderStatus(id, { expectedStatus, status, reason }) {
  const validStatus = (value) => typeof value === 'string'
    && (Object.hasOwn(orderActions, value) || value === 'delivered' || value === 'cancelled');
  if (!validStatus(expectedStatus) || !validStatus(status)) {
    throw statusError(422, 'VALIDATION_ERROR', 'Indica un estado válido.');
  }
  const cancellationReason = typeof reason === 'string' ? normalizeCancellationReason(reason) : null;
  if (status === 'cancelled' ? !cancellationReason : reason !== undefined) {
    throw statusError(422, 'VALIDATION_ERROR', 'El motivo debe tener entre 1 y 255 caracteres y solo se admite al cancelar.');
  }

  await waitForDemoResponse();
  const orders = readOrders();
  const index = orders.findIndex((order) => order.id === id);
  if (index === -1) throw statusError(404, 'ORDER_NOT_FOUND', 'La orden no existe.');

  const current = orders[index];
  if (current.status !== expectedStatus) {
    throw statusError(409, 'ORDER_STATUS_CONFLICT', 'El estado de la orden cambió.');
  }
  if (!isActiveOrder(current) || !orderActions[current.status].some((action) => action.status === status)) {
    throw statusError(409, 'INVALID_STATUS_TRANSITION', 'La transición solicitada no está permitida.');
  }
  if (current.status === 'waiting' && status === 'washing') {
    const washingCount = orders.filter((item) => item.status === 'washing').length;
    if (washingCount >= MAX_WASHING_ORDERS) {
      throw statusError(409, 'WASHING_CAPACITY_REACHED', 'No hay puestos de lavado disponibles. Espera a que finalice un lavado.');
    }
    const waitingQueue = orders
      .filter((item) => item.status === 'waiting')
      .sort((first, second) => first.createdAt.localeCompare(second.createdAt) || first.id - second.id);
    if (waitingQueue[0]?.id !== current.id) {
      throw statusError(409, 'ORDER_NOT_NEXT_IN_QUEUE', 'Debes atender primero la orden que llegó antes.');
    }
  }

  const updated = { ...current, status, updatedAt: new Date().toISOString() };
  orders[index] = cancellationReason ? { ...updated, cancellationReason } : updated;
  saveOrders(orders);
  return updated;
}
