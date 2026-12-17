const router = require('express').Router();
const dashboardRouter = require('express').Router();
const { z } = require('zod');
const { Op, fn, col, where: sqlWhere } = require('sequelize');
const { Event, Registration, User } = require('../models');
const { ApiError, handler, validate, validIdParam, registeredCounts, registrationStatus, eventView } = require('../utils');
const { authenticate, authorize } = require('../middleware/auth');
const { sequelize } = require('../models');

router.param('id', validIdParam);

const eventSchema = z.object({
  title: z.string().trim().min(3).max(150),
  description: z.string().trim().min(1).max(5000),
  venue: z.string().trim().min(1).max(200),
  category: z.string().trim().min(1).max(60).optional(),
  date: z.coerce.date({ invalid_type_error: 'must be a valid date' }),
  registrationDeadline: z.coerce.date({ invalid_type_error: 'must be a valid date' }),
  capacity: z.coerce.number().int().min(1).max(100000),
});

function checkDates(date, deadline, { creating }) {
  const now = new Date();
  const errs = [];
  if (deadline > date) errs.push({ field: 'registrationDeadline', message: 'must be on or before the event date' });
  if (creating && date <= now) errs.push({ field: 'date', message: 'must be in the future' });
  if (creating && deadline <= now) errs.push({ field: 'registrationDeadline', message: 'must be in the future' });
  if (errs.length) throw new ApiError(400, 'Validation failed', errs);
}

const canManage = (user, event) => user.role === 'admin' || event.organizerId === user.id;
const withOrganizer = { model: User, as: 'organizer', attributes: ['id', 'name'] };

async function loadManageable(req) {
  const event = await Event.findByPk(req.params.id);
  if (!event) throw new ApiError(404, 'Event not found');
  if (!canManage(req.user, event)) throw new ApiError(403, 'You can only manage events you created');
  return event;
}

// ---- Public: list / search ----
router.get('/', handler(async (req, res) => {
  const { q, category, date, when, status = 'active' } = req.query;
  const page = Math.max(parseInt(req.query.page) || 1, 1);
  const limit = Math.min(Math.max(parseInt(req.query.limit) || 10, 1), 100);
  const and = [];
  const now = new Date();

  if (q) and.push(sqlWhere(fn('lower', col('Event.title')), { [Op.like]: `%${String(q).toLowerCase()}%` }));
  if (category) and.push(sqlWhere(fn('lower', col('Event.category')), { [Op.like]: `%${String(category).toLowerCase()}%` }));
  if (date) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || isNaN(new Date(`${date}T00:00:00Z`))) throw new ApiError(400, 'date must be in YYYY-MM-DD format');
    const start = new Date(`${date}T00:00:00.000Z`);
    and.push({ date: { [Op.gte]: start, [Op.lt]: new Date(start.getTime() + 86400000) } });
  }
  if (when === 'upcoming') and.push({ date: { [Op.gte]: now } });
  else if (when === 'past') and.push({ date: { [Op.lt]: now } });
  else if (when) throw new ApiError(400, 'when must be "upcoming" or "past"');
  if (status === 'active' || status === 'cancelled') and.push({ status });
  else if (status !== 'all') throw new ApiError(400, 'status must be active, cancelled or all');

  const { rows, count } = await Event.findAndCountAll({
    where: and.length ? { [Op.and]: and } : {}, include: [withOrganizer],
    order: [['date', when === 'past' ? 'DESC' : 'ASC']], limit, offset: (page - 1) * limit,
  });
  const counts = await registeredCounts(rows.map((e) => e.id));
  res.json({ data: rows.map((e) => eventView(e, counts[e.id] || 0)), pagination: { page, limit, total: count, pages: Math.ceil(count / limit) } });
}));

// ---- Organizer dashboard: own events with registration stats ----
dashboardRouter.get('/dashboard', authenticate, authorize('organizer', 'admin'), handler(async (req, res) => {
  const events = await Event.findAll({
    where: req.user.role === 'admin' ? {} : { organizerId: req.user.id }, include: [withOrganizer], order: [['date', 'DESC']],
  });
  const counts = await registeredCounts(events.map((e) => e.id));
  const data = events.map((e) => eventView(e, counts[e.id] || 0));
  res.json({
    totals: { events: data.length, totalRegistrations: data.reduce((s, e) => s + e.registeredCount, 0), upcoming: data.filter((e) => e.status === 'active' && new Date(e.date) >= new Date()).length },
    data,
  });
}));

router.get('/:id', handler(async (req, res) => {
  const event = await Event.findByPk(req.params.id, { include: [withOrganizer] });
  if (!event) throw new ApiError(404, 'Event not found');
  const counts = await registeredCounts([event.id]);
  res.json({ event: eventView(event, counts[event.id] || 0) });
}));

// ---- Create / update / cancel (organizer or admin) ----
router.post('/', authenticate, authorize('organizer', 'admin'), handler(async (req, res) => {
  const body = validate(eventSchema, req.body);
  checkDates(body.date, body.registrationDeadline, { creating: true });
  const event = await Event.create({ ...body, category: body.category || 'General', organizerId: req.user.id });
  res.status(201).json({ event: eventView(event, 0) });
}));

router.put('/:id', authenticate, authorize('organizer', 'admin'), handler(async (req, res) => {
  const event = await loadManageable(req);
  if (event.status === 'cancelled') throw new ApiError(409, 'Cancelled events cannot be updated');
  if (new Date(event.date) < new Date()) throw new ApiError(409, 'Past events cannot be updated');
  const body = validate(eventSchema.partial(), req.body);
  const merged = { date: body.date || event.date, deadline: body.registrationDeadline || event.registrationDeadline };
  checkDates(merged.date, merged.deadline, { creating: false });
  if (body.date && body.date <= new Date()) throw new ApiError(400, 'Validation failed', [{ field: 'date', message: 'must be in the future' }]);
  const registered = (await registeredCounts([event.id]))[event.id] || 0;
  if (body.capacity !== undefined && body.capacity < registered) {
    throw new ApiError(409, `Capacity cannot be lower than current registrations (${registered})`);
  }
  await event.update(body);
  res.json({ event: eventView(event, registered) });
}));

router.patch('/:id/cancel', authenticate, authorize('organizer', 'admin'), handler(async (req, res) => {
  const event = await loadManageable(req);
  if (event.status === 'cancelled') throw new ApiError(409, 'Event is already cancelled');
  await event.update({ status: 'cancelled' });
  const registered = (await registeredCounts([event.id]))[event.id] || 0;
  res.json({ message: 'Event cancelled', event: eventView(event, registered) });
}));

// ---- Register for an event (students) ----
router.post('/:id/register', authenticate, authorize('student'), handler(async (req, res) => {
  const registration = await sequelize.transaction(async (t) => {
    const event = await Event.findByPk(req.params.id, { transaction: t, lock: t.LOCK.UPDATE });
    if (!event) throw new ApiError(404, 'Event not found');
    if (event.status === 'cancelled') throw new ApiError(409, 'This event has been cancelled');
    const now = new Date();
    if (now >= new Date(event.date)) throw new ApiError(400, 'This event has already started or ended');
    if (now > new Date(event.registrationDeadline)) throw new ApiError(400, 'Registration deadline has passed');

    const existing = await Registration.findOne({ where: { eventId: event.id, userId: req.user.id }, transaction: t });
    if (existing && existing.status === 'registered') throw new ApiError(409, 'You are already registered for this event');

    const registered = await Registration.count({ where: { eventId: event.id, status: 'registered' }, transaction: t });
    if (registered >= event.capacity) throw new ApiError(409, 'Event is full');

    if (existing) return existing.update({ status: 'registered' }, { transaction: t });
    return Registration.create({ eventId: event.id, userId: req.user.id }, { transaction: t });
  });
  res.status(201).json({ message: 'Registered successfully', registration });
}));

// ---- Organizer: attendees of an event ----
router.get('/:id/registrations', authenticate, authorize('organizer', 'admin'), handler(async (req, res) => {
  const event = await loadManageable(req);
  const { search, status = 'registered' } = req.query;
  if (!['registered', 'cancelled', 'all'].includes(status)) throw new ApiError(400, 'status must be registered, cancelled or all');

  const userWhere = search
    ? { [Op.or]: [
        sqlWhere(fn('lower', col('student.name')), { [Op.like]: `%${String(search).toLowerCase()}%` }),
        sqlWhere(fn('lower', col('student.email')), { [Op.like]: `%${String(search).toLowerCase()}%` }),
      ] }
    : undefined;
  const regs = await Registration.findAll({
    where: { eventId: event.id, ...(status === 'all' ? {} : { status }) },
    include: [{ model: User, as: 'student', attributes: ['id', 'name', 'email'], where: userWhere, required: !!userWhere }],
    order: [['createdAt', 'ASC']],
  });
  const total = (await registeredCounts([event.id]))[event.id] || 0;
  res.json({
    event: { id: event.id, title: event.title, capacity: event.capacity, totalRegistrations: total,
      availableSeats: Math.max(event.capacity - total, 0), registrationStatus: registrationStatus(event, total) },
    count: regs.length,
    registrations: regs.map((r) => ({ id: r.id, status: r.status, registeredAt: r.createdAt, student: r.student })),
  });
}));

module.exports = { router, dashboardRouter };
