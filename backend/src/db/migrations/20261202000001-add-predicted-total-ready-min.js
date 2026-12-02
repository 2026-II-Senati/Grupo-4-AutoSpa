export async function up({ context: sequelize }) {
  await sequelize.query(`ALTER TABLE orders
    ADD COLUMN predicted_total_ready_min DECIMAL(8,2) NULL`);
}

export async function down({ context: sequelize }) {
  await sequelize.query(`ALTER TABLE orders
    DROP COLUMN predicted_total_ready_min`);
}
