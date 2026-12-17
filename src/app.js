const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');
const { ZodError } = require('zod');
const { isTest, isProd, corsOrigin } = require('./config');
const { ApiError } = require('./utils');

const app = express();
app.set('trust proxy', 1);
app.use(helmet());
app.use(cors({ origin: corsOrigin.includes('*') ? true : corsOrigin }));
app.use(express.json({ limit: '100kb' }));
if (!isTest) app.use(morgan(isProd ? 'combined' : 'dev'));

app.get('/', (req, res) => res.json({ name: 'College Event & Registration API', docs: 'See README.md', health: '/health' }));
app.get('/health', (req, res) => res.json({ status: 'ok', uptime: process.uptime() }));

if (!isTest) app.use('/api/auth', rateLimit({ windowMs: 15 * 60 * 1000, limit: 50, standardHeaders: true, legacyHeaders: false }));

const { router: events, dashboardRouter } = require('./routes/events');
app.use('/api/auth', require('./routes/auth'));
app.use('/api/users', require('./routes/users'));
app.use('/api/events', events);
app.use('/api/organizer', dashboardRouter);
app.use('/api/registrations', require('./routes/registrations'));

app.use((req, res) => res.status(404).json({ error: `Route not found: ${req.method} ${req.originalUrl}` }));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err instanceof ApiError) return res.status(err.status).json({ error: err.message, ...(err.details && { details: err.details }) });
  if (err instanceof ZodError) return res.status(400).json({ error: 'Validation failed', details: err.issues });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Malformed JSON body' });
  if (err.name === 'SequelizeUniqueConstraintError') return res.status(409).json({ error: 'Duplicate record' });
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});

module.exports = app;
