// Shared by POST and GET: use only the historical values stored on the order.
export function presentOrder(order) {
  return {
    id: order.id,
    plate: order.plate,
    customerName: order.customerName,
    customerPhone: order.customerPhone,
    serviceId: order.serviceId,
    serviceName: order.serviceName,
    servicePrice: order.servicePrice,
    waitingOrdersAtArrival: order.waitingOrdersAtArrival ?? null,
    washingOrdersAtArrival: order.washingOrdersAtArrival ?? null,
    predictedTotalReadyMin: order.predictedTotalReadyMin == null ? null : String(order.predictedTotalReadyMin),
    readyAt: order.readyAt ? new Date(order.readyAt).toISOString() : null,
    status: order.status,
    createdAt: new Date(order.createdAt).toISOString(),
    updatedAt: new Date(order.updatedAt).toISOString(),
  };
}
