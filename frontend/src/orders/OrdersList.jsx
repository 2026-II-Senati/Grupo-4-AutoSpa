import { useState } from 'react';
import { formatOrderDate, isActiveOrder, normalizeCancellationReason, orderActions } from './orderStatus.js';

const statusLabels = { waiting: 'En espera', washing: 'En lavado', ready: 'Listo para entregar', delivered: 'Entregado', cancelled: 'Cancelado' };
const statusLabel = (status) => statusLabels[String(status || '').toLowerCase()] || status || 'En espera';

function OrderActions({ order, disabled, pending, onStatusChange, canStartWaitingOrder, startBlockedReason }) {
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');

  function closeCancellation() {
    setCancelling(false);
    setReason('');
    setError('');
  }

  async function submitCancellation(event) {
    event.preventDefault();
    if (disabled) return;
    const normalized = normalizeCancellationReason(reason);
    if (!normalized) {
      setError('Ingresa un motivo de 1 a 255 caracteres.');
      return;
    }
    if (await onStatusChange(order, 'cancelled', normalized)) closeCancellation();
  }

  if (!isActiveOrder(order)) return null;

  if (cancelling) {
    return (
      <form className="order-cancellation" onSubmit={submitCancellation} noValidate>
        <label>Motivo de cancelación
          <textarea
            rows={2}
            value={reason}
            required
            disabled={disabled}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? `cancel-error-${order.id}` : undefined}
            onChange={(event) => { setReason(event.target.value); setError(''); }}
          />
        </label>
        {error && <small id={`cancel-error-${order.id}`} className="order-action-error" role="alert">{error}</small>}
        <div className="order-row-actions">
          <button type="submit" className="refresh-orders-button" disabled={disabled}>{pending ? 'Procesando…' : 'Confirmar cancelación'}</button>
          <button type="button" className="text-button" disabled={pending} onClick={closeCancellation}>Volver</button>
        </div>
      </form>
    );
  }

  if (pending) return <span role="status">Procesando…</span>;

  return (
    <>
      <div className="order-row-actions">
        {orderActions[order.status].map(({ status, label }) => {
          const startBlocked = status === 'washing' && !canStartWaitingOrder;
          return (
            <button
              key={status}
              type="button"
              className="refresh-orders-button"
              disabled={disabled || startBlocked}
              title={startBlocked ? startBlockedReason : undefined}
              onClick={() => status === 'cancelled' ? setCancelling(true) : onStatusChange(order, status)}
            >
              {label}
            </button>
          );
        })}
      </div>
      {order.status === 'waiting' && startBlockedReason && (
        <small className="order-action-error">{startBlockedReason}</small>
      )}
    </>
  );
}

export function OrdersList({ orders, loading, error, feedback, pendingOrders, onRetry, onStatusChange }) {
  const waitingOrders = [...orders]
    .filter((order) => order.status === 'waiting')
    .sort((first, second) => first.createdAt.localeCompare(second.createdAt) || first.id - second.id);
  const firstWaitingId = waitingOrders[0]?.id;
  const washingCount = orders.filter((order) => order.status === 'washing').length;

  return (
    <section className="orders-list-card" aria-labelledby="orders-list-title">
      <div className="card-heading list-heading">
        <div>
          <span className="section-kicker">SEGUIMIENTO</span>
          <h2 id="orders-list-title">Órdenes activas</h2>
        </div>
        <div className="orders-list-actions">
          <span className="orders-count">
            {orders.length} {orders.length === 1 ? 'orden' : 'órdenes'}
          </span>
          <button
            type="button"
            className="refresh-orders-button"
            onClick={onRetry}
            disabled={loading}
          >
            {loading ? 'Actualizando...' : 'Actualizar'}
          </button>
        </div>
      </div>

      {feedback && <p className={`form-feedback ${feedback.type}`} role={feedback.type === 'error' ? 'alert' : 'status'}>{feedback.message}</p>}
      {loading && <div className="list-state" role="status"><span className="spinner" /> Cargando órdenes…</div>}
      {error && <div className="list-state error-state" role="alert"><span>No se pudo actualizar el listado. {error}</span><button type="button" className="text-button" onClick={onRetry}>Volver a intentar</button></div>}
      {!loading && !error && orders.length === 0 && (
        <div className="list-state empty-state"><span className="empty-icon" aria-hidden="true">▤</span><strong>Aún no hay órdenes activas</strong><span>Las órdenes registradas aparecerán aquí.</span></div>
      )}
      {orders.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Cliente</th><th>Placa</th><th>Servicio</th><th>Estado</th><th>Fechas (Perú)</th><th>Acciones</th></tr></thead>
            <tbody>
              {orders.map((order) => (
                <tr key={order.id}>
                  <td><strong>{order.customerName || '—'}</strong><small>{order.customerPhone || ''}</small></td>
                  <td className="plate-cell">{order.plate || '—'}</td>
                  <td>{order.serviceName || '—'}<small>{order.servicePrice ? `S/ ${order.servicePrice}` : ''}</small></td>
                  <td><span className="status-pill">{statusLabel(order.status)}</span></td>
                  <td className="order-dates">
                    <div>Registro <time dateTime={order.createdAt}>{formatOrderDate(order.createdAt)}</time></div>
                    <div>Actualización <time dateTime={order.updatedAt}>{formatOrderDate(order.updatedAt)}</time></div>
                  </td>
                  <td>
                    <OrderActions
                      key={order.status}
                      order={order}
                      pending={pendingOrders.has(order.id)}
                      disabled={loading || Boolean(error) || pendingOrders.has(order.id)}
                      canStartWaitingOrder={washingCount < 2 && order.id === firstWaitingId}
                      startBlockedReason={
                        order.status === 'waiting'
                          ? washingCount >= 2
                            ? 'Capacidad de lavado completa.'
                            : order.id !== firstWaitingId
                              ? 'Debes atender primero la orden que llegó antes.'
                              : ''
                          : ''
                      }
                      onStatusChange={onStatusChange}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
