import { sequelize, Service } from '../models/index.js';
import { countOrdersByStatus } from '../repositories/orders.repository.js';
import { getPeruTimeVariables } from './order-time-context.js';
import { config } from '../config/env.js';

const DAY_NAMES = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];

function predictionError(status, code, message) {
  const error = new Error(message);
  error.httpStatus = status;
  error.apiCode = code;
  error.details = [];
  return error;
}

export async function predictOrderTime(serviceId) {
  if (!Number.isInteger(serviceId) || serviceId < 1 || serviceId > 5) {
    throw predictionError(422, 'VALIDATION_ERROR', 'Selecciona un servicio válido.');
  }

  const referenceDate = new Date();
  let waitingOrdersAtArrival;
  let washingOrdersAtArrival;

  await sequelize.transaction(async (transaction) => {
    const service = await Service.findByPk(serviceId, {
      attributes: ['id', 'isActive'],
      transaction,
    });
    if (!service || !service.isActive || ![1, 2, 3].includes(service.id)) {
      throw predictionError(422, 'SERVICE_UNAVAILABLE', 'El servicio seleccionado no está disponible.');
    }

    [waitingOrdersAtArrival, washingOrdersAtArrival] = await Promise.all([
      countOrdersByStatus('waiting', transaction),
      countOrdersByStatus('washing', transaction),
    ]);
  });

  const timeVariables = getPeruTimeVariables(referenceDate);
  const payload = {
    service_id: serviceId,
    day_of_week: DAY_NAMES[timeVariables.dayOfWeek],
    hour_of_day: timeVariables.hourOfDay,
    waiting_orders_at_arrival: waitingOrdersAtArrival,
    washing_orders_at_arrival: washingOrdersAtArrival,
  };

  const url = `${config.mlApiUrl.replace(/\/$/, '')}/predict`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);

  let response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
  } catch {
    throw predictionError(503, 'ML_PREDICTION_UNAVAILABLE', 'La estimación no está disponible temporalmente. Inténtalo nuevamente.');
  } finally {
    clearTimeout(timeout);
  }

  if (!response.ok) {
    throw predictionError(503, 'ML_PREDICTION_UNAVAILABLE', 'La estimación no está disponible temporalmente. Inténtalo nuevamente.');
  }

  let body;
  try {
    body = await response.json();
  } catch {
    throw predictionError(503, 'ML_PREDICTION_UNAVAILABLE', 'La estimación no está disponible temporalmente. Inténtalo nuevamente.');
  }

  const estimatedMinutes = Number(body?.estimated_minutes);
  if (!Number.isFinite(estimatedMinutes) || estimatedMinutes < 0) {
    throw predictionError(503, 'ML_PREDICTION_UNAVAILABLE', 'La estimación no está disponible temporalmente. Inténtalo nuevamente.');
  }

  return {
    estimatedMinutes,
    referenceDate: referenceDate.toISOString(),
    unit: 'minutes',
  };
}

export async function predictOrderFromVariables({
  serviceId,
  referenceDate,
  waitingOrdersAtArrival,
  washingOrdersAtArrival,
}) {
  if (
    !Number.isInteger(serviceId) ||
    ![1, 2, 3].includes(serviceId) ||
    !Number.isFinite(referenceDate?.getTime()) ||
    !Number.isInteger(waitingOrdersAtArrival) ||
    waitingOrdersAtArrival < 0 ||
    !Number.isInteger(washingOrdersAtArrival) ||
    washingOrdersAtArrival < 0
  ) {
    throw predictionError(422, 'VALIDATION_ERROR', 'No fue posible preparar la estimación.');
  }

  const timeVariables = getPeruTimeVariables(referenceDate);
  const payload = {
    service_id: serviceId,
    day_of_week: DAY_NAMES[timeVariables.dayOfWeek],
    hour_of_day: timeVariables.hourOfDay,
    waiting_orders_at_arrival: waitingOrdersAtArrival,
    washing_orders_at_arrival: washingOrdersAtArrival,
  };

  const url = `${config.mlApiUrl.replace(/\/$/, '')}/predict`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);

  let response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
  } catch {
    throw predictionError(503, 'ML_PREDICTION_UNAVAILABLE', 'La estimación no está disponible temporalmente.');
  } finally {
    clearTimeout(timeout);
  }

  if (!response.ok) {
    throw predictionError(503, 'ML_PREDICTION_UNAVAILABLE', 'La estimación no está disponible temporalmente.');
  }

  let body;
  try {
    body = await response.json();
  } catch {
    throw predictionError(503, 'ML_PREDICTION_UNAVAILABLE', 'La estimación no está disponible temporalmente.');
  }

  const estimatedMinutes = Number(body?.estimated_minutes);
  if (!Number.isFinite(estimatedMinutes) || estimatedMinutes < 0) {
    throw predictionError(503, 'ML_PREDICTION_UNAVAILABLE', 'La estimación no está disponible temporalmente.');
  }

  return estimatedMinutes;
}
