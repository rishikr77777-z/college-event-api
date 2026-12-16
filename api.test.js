process.env.NODE_ENV = 'test';
process.env.SQLITE_PATH = ':memory:';
process.env.JWT_SECRET = 'test-secret';
process.env.BCRYPT_ROUNDS = '4';
const test = require('node:test');
const assert = require('node:assert');
const request = require('supertest');
const bcrypt = require('bcryptjs');
const app = require('../src/app');
const { sequelize, User } = require('../src/models');

const DAY = 86400000;
const iso = (d) => new Date(Date.now() + d * DAY).toISOString();
const api = request(app);
const tokens = {};
const pw = 'Passw0rdOK';

async function signup(key) {
  const r = await api.post('/api/auth/register').send({ name: `User ${key}`, email: `${key}@college.edu`, password: pw });
  assert.equal(r.status, 201);
  tokens[key] = r.body.token;
  return r.body.user;
}
const as = (key) => ({ Authorization: `Bearer ${tokens[key]}` });

test('full workflow', async (t) => {
  await sequelize.sync({ force: true });
  let event, reg1;

  await t.test('auth', async () => {
    const s1 = await signup('s1'); await signup('s2'); await signup('s3'); await signup('s4');
    assert.equal(s1.role, 'student');
    assert.equal((await api.post('/api/auth/register').send({ name: 'Dup', email: 's1@college.edu', password: pw })).status, 409);
    assert.equal((await api.post('/api/auth/register').send({ name: 'Weak', email: 'w@c.edu', password: 'short' })).status, 400);
    assert.equal((await api.post('/api/auth/login').send({ email: 's1@college.edu', password: 'wrong' })).status, 401);
    assert.equal((await api.get('/api/auth/me').set(as('s1'))).body.user.email, 's1@college.edu');
    assert.equal((await api.get('/api/auth/me')).status, 401);
  });

  await t.test('roles', async () => {
    await User.create({ name: 'Admin', email: 'admin@college.edu', passwordHash: await bcrypt.hash(pw, 4), role: 'admin' });
    tokens.admin = (await api.post('/api/auth/login').send({ email: 'admin@college.edu', password: pw })).body.token;
    const o1 = await signup('org1'); const o2 = await signup('org2');
    for (const o of [o1, o2]) {
      assert.equal((await api.patch(`/api/users/${o.id}/role`).set(as('admin')).send({ role: 'organizer' })).status, 200);
    }
    assert.equal((await api.patch(`/api/users/${o1.id}/role`).set(as('s1')).send({ role: 'admin' })).status, 403);
    // re-login so token carries nothing stale (role is read from DB anyway)
  });

  await t.test('event creation & validation', async () => {
    const base = { title: 'Hack Night', description: 'Build stuff', venue: 'Lab A', category: 'Tech', date: iso(7), registrationDeadline: iso(5), capacity: 2 };
    assert.equal((await api.post('/api/events').set(as('s1')).send(base)).status, 403);
    assert.equal((await api.post('/api/events').send(base)).status, 401);
    assert.equal((await api.post('/api/events').set(as('org1')).send({ ...base, capacity: 0 })).status, 400);
    assert.equal((await api.post('/api/events').set(as('org1')).send({ ...base, registrationDeadline: iso(9) })).status, 400);
    assert.equal((await api.post('/api/events').set(as('org1')).send({ ...base, date: iso(-1), registrationDeadline: iso(-2) })).status, 400);
    const r = await api.post('/api/events').set(as('org1')).send(base);
    assert.equal(r.status, 201);
    event = r.body.event;
    assert.equal(event.availableSeats, 2);
  });

  await t.test('registration rules', async () => {
    const url = `/api/events/${event.id}/register`;
    const r1 = await api.post(url).set(as('s1'));
    assert.equal(r1.status, 201); reg1 = r1.body.registration;
    assert.equal((await api.post(url).set(as('s1'))).status, 409);
    assert.equal((await api.post(url).set(as('s2'))).status, 201);
    const full = await api.post(url).set(as('s3'));
    assert.equal(full.status, 409); assert.match(full.body.error, /full/i);
    assert.equal((await api.post('/api/events/not-a-uuid/register').set(as('s1'))).status, 400);
    assert.equal((await api.post('/api/events/11111111-1111-4111-8111-111111111111/register').set(as('s1'))).status, 404);
    assert.equal((await api.post(url).set(as('org1'))).status, 403);
  });

  await t.test('students see only own registrations', async () => {
    const r = await api.get('/api/registrations/my').set(as('s1'));
    assert.equal(r.body.count, 1);
    assert.equal(r.body.data[0].id, reg1.id);
    assert.equal((await api.get('/api/registrations/my').set(as('s3'))).body.count, 0);
  });

  await t.test('organizer dashboard & ownership', async () => {
    const r = await api.get(`/api/events/${event.id}/registrations`).set(as('org1'));
    assert.equal(r.body.event.totalRegistrations, 2);
    assert.equal(r.body.event.availableSeats, 0);
    assert.equal(r.body.event.registrationStatus, 'full');
    const s = await api.get(`/api/events/${event.id}/registrations?search=S2@college`).set(as('org1'));
    assert.equal(s.body.count, 1);
    assert.equal((await api.get(`/api/events/${event.id}/registrations`).set(as('org2'))).status, 403);
    assert.equal((await api.get(`/api/events/${event.id}/registrations`).set(as('s1'))).status, 403);
    assert.equal((await api.get(`/api/events/${event.id}/registrations`).set(as('admin'))).status, 200);
    assert.equal((await api.put(`/api/events/${event.id}`).set(as('org2')).send({ title: 'Hijack' })).status, 403);
    const d = await api.get('/api/organizer/dashboard').set(as('org1'));
    assert.equal(d.body.totals.totalRegistrations, 2);
  });

  await t.test('cancel registration frees a seat', async () => {
    assert.equal((await api.delete(`/api/registrations/${reg1.id}`).set(as('s2'))).status, 403);
    assert.equal((await api.delete(`/api/registrations/${reg1.id}`).set(as('s1'))).status, 200);
    assert.equal((await api.delete(`/api/registrations/${reg1.id}`).set(as('s1'))).status, 409);
    assert.equal((await api.post(`/api/events/${event.id}/register`).set(as('s3'))).status, 201);
    // re-register after cancelling is blocked because event is full again
    assert.equal((await api.post(`/api/events/${event.id}/register`).set(as('s1'))).status, 409);
  });

  await t.test('update rules & deadline', async () => {
    assert.equal((await api.put(`/api/events/${event.id}`).set(as('org1')).send({ capacity: 1 })).status, 409);
    assert.equal((await api.put(`/api/events/${event.id}`).set(as('org1')).send({ capacity: 10, title: 'Hack Night 2' })).status, 200);
    assert.equal((await api.put(`/api/events/${event.id}`).set(as('org1')).send({ registrationDeadline: iso(-1) })).status, 200);
    const late = await api.post(`/api/events/${event.id}/register`).set(as('s4'));
    assert.equal(late.status, 400); assert.match(late.body.error, /deadline/i);
  });

  await t.test('search, list & cancel event', async () => {
    const list = await api.get('/api/events?q=hack&category=tech&when=upcoming');
    assert.equal(list.status, 200); assert.equal(list.body.data.length, 1);
    assert.equal((await api.get(`/api/events?date=${event.date.slice(0, 10)}`)).body.data.length, 1);
    assert.equal((await api.get('/api/events?when=past')).body.data.length, 0);
    assert.equal((await api.get('/api/events?date=bad')).status, 400);
    assert.equal((await api.patch(`/api/events/${event.id}/cancel`).set(as('org2'))).status, 403);
    assert.equal((await api.patch(`/api/events/${event.id}/cancel`).set(as('org1'))).status, 200);
    assert.equal((await api.get(`/api/events/${event.id}`)).body.event.registrationStatus, 'cancelled');
    assert.equal((await api.get('/api/events')).body.data.length, 0);
  });
});

test.after(() => sequelize.close());
