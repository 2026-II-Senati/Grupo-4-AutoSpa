import { createDemoOrder, getDemoOrders, getDemoServices, updateDemoOrderStatus } from './mockOrdersApi.js';

// Use the real backend by default. Enable local demo data only when explicitly requested.
const useMockApi = import.meta.env?.VITE_USE_MOCK_API === 'true';

async function request(path, options = {}) {
  let response;
  try {
    response = await fetch(`/api${path}`, {
      ...options,
      credentials: 'same-origin',
      headers: { Accept: 'application/json', ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...options.headers },
    });
  } catch {
    throw new Error('No se pudo conectar con el servidor. Comprueba que el backend esté disponible.');
  }

  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(body?.error?.message || body?.message || `No se pudo completar la solicitud (HTTP ${response.status}).`);
    error.status = response.status;
    error.code = body?.error?.code;
    error.details = body?.error?.details;
    throw error;
  }
  if (!body || !Object.hasOwn(body, 'data')) throw new Error('El servidor devolvió una respuesta inválida.');
  return body.data;
}

export function getServices() {
  return useMockApi ? getDemoServices() : request('/services');
}

export function getOrders() {
  return useMockApi ? getDemoOrders() : request('/orders');
}

export function createOrder(order) {
  return useMockApi
    ? createDemoOrder(order)
    : request('/orders', { method: 'POST', body: JSON.stringify(order) });
}

export function updateOrderStatus(id, change) {
  return useMockApi
    ? updateDemoOrderStatus(id, change)
    : request(`/orders/${id}/status`, { method: 'PATCH', body: JSON.stringify(change) });
}

export function predictOrderTime(serviceId) {
  if (useMockApi) {
    return Promise.reject(new Error('La predicción no está disponible en el modo demostración.'));
  }
  return request('/orders/predict', {
    method: 'POST',
    body: JSON.stringify({ serviceId }),
  });
}

export function isUsingMockApi() {
  return useMockApi;
}

export function getApiErrorMessage(error) {
  return error instanceof Error ? error.message : 'Ocurrió un error inesperado. Inténtalo nuevamente.';
}
