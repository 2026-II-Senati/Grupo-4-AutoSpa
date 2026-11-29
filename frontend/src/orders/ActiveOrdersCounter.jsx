// Muestra cuántas órdenes activas hay, usando el listado que OrdersPage ya cargó.
// No llama al backend: GET /api/orders ya devuelve solo órdenes activas.
export const MAX_WASHING_ORDERS = 2;

export function ActiveOrdersCounter({ orders, hasLoaded, error }) {
  const total = hasLoaded ? orders.length : error ? '—' : '…';
  const washingCount = hasLoaded ? orders.filter((order) => order.status === 'washing').length : null;
  const available = washingCount === null ? null : MAX_WASHING_ORDERS - washingCount;

  return (
    <div className="active-orders-counter" role="status" aria-live="polite">
      <p>Órdenes activas: <strong>{total}</strong></p>
      {washingCount !== null && (
        <p>
          En lavado: <strong>{washingCount}/{MAX_WASHING_ORDERS}</strong>
          {available === 0
            ? ' · Capacidad de lavado completa'
            : ` · ${available} puesto${available === 1 ? '' : 's'} disponible${available === 1 ? '' : 's'}`}
        </p>
      )}
    </div>
  );
}
