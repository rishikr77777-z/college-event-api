const fs = require('fs');
const path = require('path');
const { Sequelize, DataTypes } = require('sequelize');

const url = process.env.DATABASE_URL || '';
let sequelize;
if (/^postgres/.test(url)) {
  sequelize = new Sequelize(url, {
    logging: false,
    dialectOptions: process.env.DB_SSL === 'true' ? { ssl: { require: true, rejectUnauthorized: false } } : {},
  });
} else {
  const storage = process.env.SQLITE_PATH || path.join(process.cwd(), 'data', 'app.sqlite');
  if (storage !== ':memory:') fs.mkdirSync(path.dirname(storage), { recursive: true });
  sequelize = new Sequelize({ dialect: 'sqlite', storage, logging: false });
}

const id = { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true };

const User = sequelize.define('User', {
  id,
  name: { type: DataTypes.STRING(100), allowNull: false },
  email: { type: DataTypes.STRING(255), allowNull: false, unique: true },
  passwordHash: { type: DataTypes.STRING, allowNull: false },
  role: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'student', validate: { isIn: [['student', 'organizer', 'admin']] } },
});

const Event = sequelize.define('Event', {
  id,
  title: { type: DataTypes.STRING(150), allowNull: false },
  description: { type: DataTypes.TEXT, allowNull: false },
  venue: { type: DataTypes.STRING(200), allowNull: false },
  category: { type: DataTypes.STRING(60), allowNull: false, defaultValue: 'General' },
  date: { type: DataTypes.DATE, allowNull: false },
  registrationDeadline: { type: DataTypes.DATE, allowNull: false },
  capacity: { type: DataTypes.INTEGER, allowNull: false, validate: { min: 1 } },
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'active', validate: { isIn: [['active', 'cancelled']] } },
}, { indexes: [{ fields: ['date'] }, { fields: ['organizerId'] }] });

const Registration = sequelize.define('Registration', {
  id,
  status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'registered', validate: { isIn: [['registered', 'cancelled']] } },
}, { indexes: [{ unique: true, fields: ['eventId', 'userId'] }, { fields: ['userId'] }] });

User.hasMany(Event, { foreignKey: { name: 'organizerId', allowNull: false } });
Event.belongsTo(User, { as: 'organizer', foreignKey: 'organizerId' });
Event.hasMany(Registration, { foreignKey: { name: 'eventId', allowNull: false }, onDelete: 'CASCADE' });
Registration.belongsTo(Event, { foreignKey: 'eventId' });
User.hasMany(Registration, { foreignKey: { name: 'userId', allowNull: false } });
Registration.belongsTo(User, { as: 'student', foreignKey: 'userId' });

module.exports = { sequelize, User, Event, Registration };
