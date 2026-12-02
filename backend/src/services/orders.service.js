import { presentOrder } from './order-response.js';
import { findActiveOrders } from '../repositories/orders.repository.js';
import {
  ConnectionError,
  ConnectionAcquireTimeoutError,
} from 'sequelize';

import {
  sequelize,
  Service,
  Order,
} from '../models/index.js';
import {
  countOrdersByStatus,
  findFirstWaitingOrder,
  findOrderForUpdate,
  lockOrderOperations,
  saveStatusChange,
} from '../repositories/orders.repository.js';
import { isAllowedOrderTransition } from '../validators/order-status.validator.js';
import { predictOrderFromVariables } from './ml-prediction.service.js';

function businessError(status, code, message, field) {
  const error = new Error(message);

  error.httpStatus = status;
  error.apiCode = code;
  error.details = [{ field, message }];

  return error;
}

function isActivePlateConflict(error) {
  const databaseError = error.original ?? error.parent;

  return (
    databaseError?.code === 'ER_DUP_ENTRY' &&
    (databaseError.sqlMessage ?? databaseError.message ?? '')
      .includes('uq_orders_active_plate')
  );
}

export const MAX_WASHING_ORDERS = 2;

export function isTemporaryDatabaseError(error) {
  const databaseError = error.original ?? error.parent ?? error;

  return (
    error instanceof ConnectionError ||
    error instanceof ConnectionAcquireTimeoutError ||
    [
      'ER_LOCK_DEADLOCK',
      'ER_LOCK_WAIT_TIMEOUT',
      'PROTOCOL_CONNECTION_LOST',
      'ECONNRESET',
      'ECONNREFUSED',
      'ETIMEDOUT',
      'EPIPE',
      'ENOTFOUND',
      'EAI_AGAIN',
    ].includes(databaseError.code)
  );
}

export async function registerOrder(data, userId) {
  let order;

  try {
    order = await sequelize.transaction(async (transaction) => {
      await lockOrderOperations(transaction);
      const service = await Service.findByPk(data.serviceId, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });

      if (!service || !service.isActive) {
        throw businessError(
          422,
          'SERVICE_UNAVAILABLE',
          'El servicio seleccionado no está disponible.',
          'serviceId',
        );
      }

      const [waitingOrdersAtArrival, washingOrdersAtArrival] = await Promise.all([
        countOrdersByStatus('waiting', transaction),
        countOrdersByStatus('washing', transaction),
      ]);

      return Order.create(
        {
          plate: data.plate,
          customerName: data.customerName,
          customerPhone: data.customerPhone,
          serviceId: service.id,
          serviceName: service.name,
          servicePrice: service.price,
          waitingOrdersAtArrival,
          washingOrdersAtArrival,
          status: 'waiting',
          createdByUserId: userId,
        },
        { transaction },
      );
    });
  } catch (error) {
    if (isActivePlateConflict(error)) {
      throw businessError(
        409,
        'ACTIVE_ORDER_EXISTS',
        'La placa ya tiene una orden activa.',
        'plate',
      );
    }

    throw error;
  }

  try {
    const estimatedMinutes = await predictOrderFromVariables({
      serviceId: order.serviceId,
      referenceDate: new Date(order.createdAt),
      waitingOrdersAtArrival: order.waitingOrdersAtArrival,
      washingOrdersAtArrival: order.washingOrdersAtArrival,
    });
    if (Number.isFinite(estimatedMinutes) && estimatedMinutes >= 0) {
      await order.update(
        { predictedTotalReadyMin: estimatedMinutes },
        { silent: true },
      );
    }
  } catch {
    // La predicción no bloquea el registro de la orden.
  }

  return presentOrder(order);
}

export async function updateOrderStatus(id, data, userId) {
  const order = await sequelize.transaction(async (transaction) => {
    await lockOrderOperations(transaction);
    const current = await findOrderForUpdate(id, transaction);
    if (!current) throw businessError(404, 'ORDER_NOT_FOUND', 'La orden no existe.', 'id');
    if (current.status !== data.expectedStatus) throw businessError(409, 'ORDER_STATUS_CONFLICT', 'El estado actual de la orden no coincide con expectedStatus.', 'expectedStatus');
    if (!isAllowedOrderTransition(current.status, data.status)) throw businessError(409, 'INVALID_STATUS_TRANSITION', 'La transición solicitada no está permitida.', 'status');
    if (current.status === 'waiting' && data.status === 'washing') {
      const washingCount = await countOrdersByStatus('washing', transaction);
      if (washingCount >= MAX_WASHING_ORDERS) {
        throw businessError(409, 'WASHING_CAPACITY_REACHED', 'No hay puestos de lavado disponibles. Espera a que finalice un lavado.', 'status');
      }
      const firstWaiting = await findFirstWaitingOrder(transaction);
      if (!firstWaiting || firstWaiting.id !== current.id) {
        throw businessError(409, 'ORDER_NOT_NEXT_IN_QUEUE', 'Debes atender primero la orden que llegó antes.', 'status');
      }
    }
    const changedAt = new Date();
    return saveStatusChange(current, { fromStatus: current.status, status: data.status, userId, reason: data.reason, changedAt }, transaction);
  });
  return presentOrder(order);
}

export async function listActiveOrders() {
  return findActiveOrders();
}
