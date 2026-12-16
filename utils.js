const { fn, col } = require('sequelize');
const { Registration } = require('./models');

class ApiError extends Error {
  constructor(status, message, details) { super(message); this.status = status; this.details = details; }
}
const handler = (f) => (req, res, next) => Promise.resolve(f(req, res, next)).catch(next);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const validIdParam = (req, res, next, val) =>
  UUID_RE.test(val) ? next() : next(new ApiError(400, `Invalid id: "${val}" is not a valid UUID`));

function validate(schema, data) {
  const r = schema.safeParse(data);
  if (!r.success) {
    throw new ApiError(400, 'Validation failed', r.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message })));
  }
  return r.data;
}

async function registeredCounts(eventIds) {
  if (!eventIds.length) return {};
  const rows = await Registration.findAll({
    attributes: ['eventId', [fn('COUNT', col('id')), 'n']],
    where: { eventId: eventIds, status: 'registered' }, group: ['eventId'], raw: true,
  });
  return Object.fromEntries(rows.map((r) => [r.eventId, Number(r.n)]));
}

function registrationStatus(e, registered, now = new Date()) {
  if (e.status === 'cancelled') return 'cancelled';
  if (now > new Date(e.date)) return 'ended';
  if (now > new Date(e.registrationDeadline)) return 'closed';
  if (registered >= e.capacity) return 'full';
  return 'open';
}

function eventView(e, registered = 0) {
  return {
    ...e.toJSON(),
    registeredCount: registered,
    availableSeats: Math.max(e.capacity - registered, 0),
    registrationStatus: registrationStatus(e, registered),
  };
}

module.exports = { ApiError, handler, validIdParam, validate, registeredCounts, registrationStatus, eventView };
