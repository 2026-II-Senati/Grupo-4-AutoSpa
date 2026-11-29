export async function up({ context: sequelize }) {
  await sequelize.query(`ALTER TABLE orders
    ADD COLUMN waiting_orders_at_arrival INT UNSIGNED NULL AFTER service_price,
    ADD COLUMN washing_orders_at_arrival INT UNSIGNED NULL AFTER waiting_orders_at_arrival`);
}

export async function down({ context: sequelize }) {
  await sequelize.query(`ALTER TABLE orders
    DROP COLUMN washing_orders_at_arrival,
    DROP COLUMN waiting_orders_at_arrival`);
}
