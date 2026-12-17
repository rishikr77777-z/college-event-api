const router = require('express').Router();
const { Registration, Event } = require('../models');
const { ApiError, handler, validIdParam } = require('../utils');
const { authenticate, authorize } = require('../middleware/auth');

router.param('id', validIdParam);
router.use(authenticate);

// Students see ONLY their own registrations
router.get('/my', authorize('student'), handler(async (req, res) => {
  const where = { userId: req.user.id };
  if (['registered', 'cancelled'].includes(req.query.status)) where.status = req.query.status;
  const regs = await Registration.findAll({
    where, include: [{ model: Event, attributes: ['id', 'title', 'venue', 'category', 'date', 'registrationDeadline', 'status'] }],
    order: [['createdAt', 'DESC']],
  });
  res.json({ count: regs.length, data: regs });
}));

// Cancel own registration (allowed until the event starts)
router.delete('/:id', authorize('student'), handler(async (req, res) => {
  const reg = await Registration.findByPk(req.params.id, { include: [Event] });
  if (!reg) throw new ApiError(404, 'Registration not found');
  if (reg.userId !== req.user.id) throw new ApiError(403, 'You can only cancel your own registrations');
  if (reg.status === 'cancelled') throw new ApiError(409, 'Registration is already cancelled');
  if (new Date() >= new Date(reg.Event.date)) throw new ApiError(400, 'Cannot cancel after the event has started');
  await reg.update({ status: 'cancelled' });
  res.json({ message: 'Registration cancelled', registration: { id: reg.id, eventId: reg.eventId, status: reg.status } });
}));

module.exports = router;
