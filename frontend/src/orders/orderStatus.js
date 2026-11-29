export const orderActions = {
  waiting: [{ status: 'washing', label: 'Iniciar lavado' }, { status: 'cancelled', label: 'Cancelar' }],
  washing: [{ status: 'ready', label: 'Marcar como listo' }],
  ready: [{ status: 'delivered', label: 'Marcar como entregado' }],
};

export function isActiveOrder(order) {
  return Object.hasOwn(orderActions, order.status);
}

export function normalizeCancellationReason(value) {
  const reason = value.trim();
  return reason && [...reason].length <= 255 ? reason : null;
}

const dateTime = new Intl.DateTimeFormat('es-PE', {
  timeZone: 'America/Lima',
  dateStyle: 'short',
  timeStyle: 'short',
  hourCycle: 'h23',
});

export function formatOrderDate(value) {
  const date = new Date(value);
  return value && Number.isFinite(date.getTime()) ? dateTime.format(date) : '—';
}
