import { Op } from 'sequelize';
import { Order, OrderStatusChange, Service, ACTIVE_ORDER_STATUSES } from '../models/index.js';
import { presentOrder } from '../services/order-response.js';

export async function findActiveOrders() {
  const orders = await Order.findAll({
    attributes: [
      'id',
      'plate',
      'customerName',
      'customerPhone',
      'serviceId',
      'serviceName',
      'servicePrice',
      'waitingOrdersAtArrival',
      'washingOrdersAtArrival',
      'predictedTotalReadyMin',
      'status',
      'createdAt',
      'updatedAt',
    ],
    where: { status: { [Op.in]: [...ACTIVE_ORDER_STATUSES] } },
    order: [['createdAt', 'ASC'], ['id', 'ASC']],
    raw: true,
  });

  if (orders.length === 0) return [];

  const readyChanges = await OrderStatusChange.findAll({
    attributes: ['orderId', 'changedAt'],
    where: {
      orderId: { [Op.in]: orders.map((order) => order.id) },
      toStatus: 'ready',
    },
    order: [['changedAt', 'ASC'], ['id', 'ASC']],
    raw: true,
  });

  const readyAtByOrderId = new Map(
    readyChanges.map((change) => [change.orderId, change.changedAt]),
  );

  return orders.map((order) => presentOrder({
    ...order,
    readyAt: readyAtByOrderId.get(order.id) ?? null,
  }));
}

export function findOrderForUpdate(id, transaction) {
  return Order.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
}

export function lockOrderOperations(transaction) {
  return Service.findAll({
    attributes: ['id'],
    where: { id: { [Op.in]: [1, 2, 3] } },
    order: [['id', 'ASC']],
    transaction,
    lock: transaction.LOCK.UPDATE,
  });
}

export async function countOrdersByStatus(status, transaction) {
  return Order.count({ where: { status }, transaction });
}

export async function findFirstWaitingOrder(transaction) {
  return Order.findOne({
    attributes: ['id'],
    where: { status: 'waiting' },
    order: [['createdAt', 'ASC'], ['id', 'ASC']],
    transaction,
    lock: transaction.LOCK.UPDATE,
  });
}

export async function saveStatusChange(order, { fromStatus, status, userId, reason, changedAt }, transaction) {
  order.status = status;
  order.updatedAt = changedAt;
  await order.save({ transaction, fields: ['status', 'updatedAt'] });
  await OrderStatusChange.create({ orderId: order.id, fromStatus, toStatus: status, changedByUserId: userId, changedAt, reason }, { transaction });
  return order;
}
