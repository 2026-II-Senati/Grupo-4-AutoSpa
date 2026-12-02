import * as createServices from './20261026000001-create-services.js';
import * as createOrders from './20261026000002-create-orders.js';
import * as createUsers from './20261103000001-create-users.js';
import * as addOrderCreator from './20261103000001-add-orders-created-by-user.js';
import * as createOrderStatusChanges from './20261103000002-create-order-status-changes.js';
import * as addOrderArrivalState from './20261130000001-add-order-arrival-state.js';
import * as addPredictedTotalReadyMin from './20261202000001-add-predicted-total-ready-min.js';

// Las migraciones que referencian users dependen de que la migración de autenticación
// se registre antes de addOrderCreator. No cambies migraciones ya integradas.
export const migrations = [
  { name: '20261026000001-create-services', ...createServices },
  { name: '20261026000002-create-orders', ...createOrders },
  { name: '20261103000001-create-users', ...createUsers },
  { name: '20261103000001-add-orders-created-by-user', ...addOrderCreator },
  { name: '20261103000002-create-order-status-changes', ...createOrderStatusChanges },
  { name: '20261130000001-add-order-arrival-state', ...addOrderArrivalState },
  { name: '20261202000001-add-predicted-total-ready-min', ...addPredictedTotalReadyMin },
];
