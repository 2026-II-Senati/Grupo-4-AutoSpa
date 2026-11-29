import { useCallback, useEffect, useRef, useState } from 'react';
import { ActiveOrdersCounter } from './ActiveOrdersCounter.jsx';
import { OrderForm } from './OrderForm.jsx';
import { OrdersList } from './OrdersList.jsx';
import { getApiErrorMessage, getOrders, getServices, isUsingMockApi, updateOrderStatus } from './ordersApi.js';
import { isActiveOrder } from './orderStatus.js';

const confirmation = {
  washing: 'Lavado iniciado.',
  ready: 'Vehículo listo para recoger.',
  delivered: 'Entrega confirmada.',
  cancelled: 'Orden cancelada.',
};

export function OrdersPage({ onSessionExpired }) {
  const [services, setServices] = useState([]);
  const [loadingServices, setLoadingServices] = useState(true);
  const [servicesError, setServicesError] = useState('');
  const [orders, setOrders] = useState([]);
  const [loadingOrders, setLoadingOrders] = useState(true);
  const [hasLoadedOrders, setHasLoadedOrders] = useState(false);
  const [ordersError, setOrdersError] = useState('');
  const [feedback, setFeedback] = useState(null);
  const [pendingOrders, setPendingOrders] = useState(() => new Set());
  const pending = useRef(new Set());
  const latestQuery = useRef(0);

  const refreshOrders = useCallback(async () => {
    const query = ++latestQuery.current;
    setLoadingOrders(true);
    setOrdersError('');
    try {
      const result = await getOrders();
      if (query === latestQuery.current) {
        setOrders(result);
        setHasLoadedOrders(true);
      }
    } catch (error) {
      if (query !== latestQuery.current) return;
      if (error.status === 401) onSessionExpired();
      else setOrdersError(getApiErrorMessage(error));
    } finally {
      if (query === latestQuery.current) setLoadingOrders(false);
    }
  }, [onSessionExpired]);

  useEffect(() => {
    let mounted = true;
    getServices().then((items) => { if (mounted) setServices(items); })
      .catch((error) => { if (mounted) setServicesError(getApiErrorMessage(error)); })
      .finally(() => { if (mounted) setLoadingServices(false); });
    refreshOrders();
    return () => { mounted = false; latestQuery.current += 1; };
  }, [refreshOrders]);

  async function changeStatus(order, status, reason) {
    if (pending.current.has(order.id)) return false;
    pending.current.add(order.id);
    setPendingOrders(new Set(pending.current));
    setFeedback(null);

    try {
      const updated = await updateOrderStatus(order.id, {
        expectedStatus: order.status,
        status,
        ...(status === 'cancelled' ? { reason } : {}),
      });
      setOrders((current) => isActiveOrder(updated)
        ? current.map((item) => item.id === updated.id ? updated : item)
        : current.filter((item) => item.id !== updated.id));
      setFeedback({ type: 'success', message: `${order.plate} · ${confirmation[status]}` });
      await refreshOrders();
      return true;
    } catch (error) {
      if (error.status === 401) {
        onSessionExpired();
      } else if (error.status === 409 && error.code === 'ORDER_STATUS_CONFLICT') {
        setFeedback({ type: 'error', message: `${order.plate} · El estado cambió. Revisa el estado actual antes de volver a actuar.` });
        await refreshOrders();
      } else if (error.status === 409 && error.code === 'WASHING_CAPACITY_REACHED') {
        setFeedback({ type: 'error', message: `${order.plate} · ${getApiErrorMessage(error)} El listado se actualizará para mostrar los puestos disponibles.` });
        await refreshOrders();
      } else if (error.status === 409 && error.code === 'ORDER_NOT_NEXT_IN_QUEUE') {
        setFeedback({ type: 'error', message: `${order.plate} · ${getApiErrorMessage(error)} El listado se actualizará para mostrar el orden de llegada.` });
        await refreshOrders();
      } else {
        const detail = Array.isArray(error.details) && error.details.find((item) => item.field === 'reason');
        const message = detail?.message || getApiErrorMessage(error);
        setFeedback({ type: 'error', message: `${order.plate} · ${message}` });
      }
      return false;
    } finally {
      pending.current.delete(order.id);
      setPendingOrders(new Set(pending.current));
    }
  }

  return <section className="orders-page" aria-labelledby="orders-page-title">
    <div className="orders-page-heading"><div><div className="eyebrow"><span className="eyebrow-line" /> GESTIÓN DE ATENCIONES</div><h1 id="orders-page-title">Órdenes <span>activas</span></h1><p>Registra una nueva atención y consulta su estado.</p></div><ActiveOrdersCounter orders={orders} hasLoaded={hasLoadedOrders} error={ordersError} /></div>
    {isUsingMockApi() && <p className="prototype-notice"><strong>Modo demostración:</strong> servicios de ejemplo; las órdenes se guardan en este navegador, no en la base de datos.</p>}
    <div className="orders-layout">
      <OrderForm services={services} loadingServices={loadingServices} servicesError={servicesError} onCreated={refreshOrders} onSessionExpired={onSessionExpired} />
      <OrdersList orders={orders} loading={loadingOrders} error={ordersError} feedback={feedback} pendingOrders={pendingOrders} onRetry={refreshOrders} onStatusChange={changeStatus} />
    </div>
  </section>;
}
