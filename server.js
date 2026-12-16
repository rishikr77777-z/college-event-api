const bcrypt = require('bcryptjs');
const { port, bcryptRounds } = require('./config');
const app = require('./app');
const { sequelize, User } = require('./models');

async function seedAdmin() {
  const { ADMIN_EMAIL, ADMIN_PASSWORD, ADMIN_NAME } = process.env;
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) return;
  const email = ADMIN_EMAIL.trim().toLowerCase();
  if (await User.findOne({ where: { email } })) return;
  await User.create({ name: ADMIN_NAME || 'Administrator', email, passwordHash: await bcrypt.hash(ADMIN_PASSWORD, bcryptRounds), role: 'admin' });
  console.log(`Seeded admin account: ${email}`);
}

(async () => {
  try {
    await sequelize.authenticate();
    await sequelize.sync(); // creates tables if missing
    await seedAdmin();
    const server = app.listen(port, () => console.log(`API listening on port ${port}`));
    const stop = () => server.close(() => sequelize.close().then(() => process.exit(0)));
    process.on('SIGTERM', stop);
    process.on('SIGINT', stop);
  } catch (err) {
    console.error('Failed to start:', err);
    process.exit(1);
  }
})();
