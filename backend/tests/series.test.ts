import { readFileSync } from 'fs';
import { join } from 'path';
import request from 'supertest';
import { app } from '../src/app';
import { addDays, dateKeyInZone } from '../src/utils/dates';
import { firstOfEachSeries } from '../src/utils/series';
import { auth, prisma, registerUser, resetDatabase } from './helpers';

let token: string;
let other: string;
let goalId: string;
const today = dateKeyInZone(new Date(), 'UTC');
const day = (n: number) => addDays(today, n);

beforeAll(async () => {
  await resetDatabase();
  token = (await registerUser(app)).token;
  other = (await registerUser(app)).token;
  goalId = (await request(app).post('/api/goals').set(auth(token)).send({ title: 'Health' })).body.data.goal.id;
});
beforeEach(() => prisma.$transaction([prisma.schedule.deleteMany(), prisma.task.deleteMany()]));
afterAll(() => prisma.$disconnect());

describe('repeating tasks', () => {
  const create = (body: object = {}, as = token) => request(app).post('/api/tasks/repeating').set(auth(as))
    .send({ title: 'Review budget', dueDates: [0, 7, 14, 21].map(day), ...body });
  const list = () => prisma.task.findMany({
    orderBy: { dueDate: 'asc' },
    include: { tags: true, subtasks: { orderBy: { position: 'asc' } } },
  });
  const put = (id: string, scope: string, body: object, as = token) =>
    request(app).put(`/api/tasks/${id}?scope=${scope}`).set(auth(as)).send(body);

  it('creates one ordinary task per date, each with its own tags and subtasks', async () => {
    const res = await create({ goalId, priority: 'HIGH', estimatedTime: 30, tags: ['money'], subtasks: [{ title: 'Bank' }, { title: 'Card' }], dueDates: [day(7), day(0), day(7)] });
    expect(res.status).toBe(201);
    expect(res.body.data.count).toBe(2);
    const tasks = await list();
    expect(tasks.map(t => t.dueDate!.toISOString())).toEqual([0, 7].map(n => `${day(n)}T00:00:00.000Z`));
    expect(new Set(tasks.map(t => t.seriesId)).size).toBe(1);
    for (const task of tasks) {
      expect(task).toMatchObject({ seriesId: expect.any(String), goalId, priority: 'HIGH', estimatedTime: 30, status: 'PENDING' });
      expect(task.tags.map(t => t.name)).toEqual(['money']);
      expect(task.subtasks.map(s => s.title)).toEqual(['Bank', 'Card']);
    }
    const fetched = (await request(app).get('/api/tasks').set(auth(token))).body.data.tasks;
    expect(fetched[0].seriesId).toBe(tasks[0].seriesId);
  });

  it('checks the dates and the goal, and a single date is just a task', async () => {
    expect((await create({ dueDates: [] })).status).toBe(400);
    expect((await create({ dueDates: ['2027-02-30'] })).status).toBe(400);
    expect((await create({ dueDates: ['2027-13-01'] })).status).toBe(400);
    expect((await create({ dueDates: Array.from({ length: 101 }, (_, i) => day(i)) })).status).toBe(400);
    expect((await create({ goalId }, other)).status).toBe(404);
    expect(await prisma.task.count()).toBe(0);
    await create({ dueDates: [day(1)] });
    expect((await list())[0].seriesId).toBeNull();
  });

  it('changes only the one task unless asked', async () => {
    await create();
    const [first] = await list();
    await request(app).put(`/api/tasks/${first.id}`).set(auth(token)).send({ title: 'Just this' });
    expect((await list()).map(t => t.title)).toEqual(['Just this', 'Review budget', 'Review budget', 'Review budget']);
    expect((await put(first.id, 'everything', { title: 'x' })).status).toBe(400);
  });

  it('changes this and the unfinished ones after it, keeping each one’s progress', async () => {
    await create({ tags: ['old'], subtasks: [{ title: 'Bank' }, { title: 'Card' }] });
    const [, second, third, fourth] = await list();
    await prisma.subtask.update({ where: { id: fourth.subtasks[0].id }, data: { completed: true } });
    await put(third.id, 'one', { status: 'COMPLETED' });

    const res = await put(second.id, 'upcoming', {
      title: 'Budget', status: 'IN_PROGRESS', goalId, tags: ['new'], dueDate: `${day(8)}T00:00:00.000Z`,
      subtasks: [{ id: second.subtasks[0].id, title: 'Bank', completed: false }, { title: 'Cash' }],
    });
    expect(res.body.data).toMatchObject({ alsoChanged: 1, task: { title: 'Budget' } });

    const after = await list();
    expect(after.map(t => [t.title, t.status, t.dueDate!.toISOString().slice(0, 10)])).toEqual([
      ['Review budget', 'PENDING', day(0)],
      ['Budget', 'IN_PROGRESS', day(8)],
      ['Review budget', 'COMPLETED', day(14)],
      ['Budget', 'PENDING', day(22)],
    ]);
    expect(after[3]).toMatchObject({ goalId, seriesId: second.seriesId });
    expect(after[3].tags.map(t => t.name)).toEqual(['new']);
    expect(after[3].subtasks.map(s => [s.title, s.completed])).toEqual([['Bank', true], ['Cash', false]]);
    expect(after[2].tags.map(t => t.name)).toEqual(['old']);
  });

  it('deletes this and the unfinished ones after it, and nothing of anyone else’s', async () => {
    await create();
    await create({ title: 'Theirs' }, other);
    const mine = (await list()).filter(t => t.title !== 'Theirs');
    await put(mine[3].id, 'one', { status: 'COMPLETED' });
    expect((await request(app).delete(`/api/tasks/${mine[1].id}?scope=upcoming`).set(auth(other))).status).toBe(404);
    expect((await put(mine[1].id, 'upcoming', { title: 'x' }, other)).status).toBe(404);
    expect((await request(app).delete(`/api/tasks/${mine[1].id}?scope=upcoming`).set(auth(token))).status).toBe(200);
    expect((await list()).filter(t => t.title !== 'Theirs').map(t => t.id)).toEqual([mine[0].id, mine[3].id]);
    expect(await prisma.task.count({ where: { title: 'Theirs' } })).toBe(4);
  });

  it('counts towards Insights from the day it’s due, so adding a long run doesn’t sink the completion rate', async () => {
    await create({ dueDates: [-1, 0, 7, 14, 21, 28].map(day) });
    await put((await list())[0].id, 'one', { status: 'COMPLETED' });
    const overview = (await request(app).get('/api/analytics/overview').set(auth(token))).body.data.analytics;
    expect(overview.tasks).toMatchObject({ total: 2, completed: 1, completionRate: 50 });
    const trends = (await request(app).get('/api/analytics/weekly-trends').set(auth(token))).body.data.weeklyTrends;
    expect(trends.reduce((sum: number, w: { tasks: number }) => sum + w.tasks, 0)).toBe(2);
  });

  it('shows the AI one of each series', () => {
    const tasks = [{ id: 1, seriesId: 'a' }, { id: 2, seriesId: null }, { id: 3, seriesId: 'a' }, { id: 4, seriesId: null }, { id: 5, seriesId: 'b' }];
    expect(firstOfEachSeries(tasks).map(t => t.id)).toEqual([1, 2, 4, 5]);
  });
});

describe('repeating time blocks', () => {
  const create = (starts: string[], body: object = { repeating: true }) => request(app).post('/api/schedules/bulk').set(auth(token)).send({
    ...body,
    schedules: starts.map(s => ({ title: 'Gym', startTime: s, endTime: new Date(Date.parse(s) + 3_600_000).toISOString() })),
  });
  const list = () => prisma.schedule.findMany({ orderBy: { startTime: 'asc' } });
  const times = async () => (await list()).map(b => [b.startTime.toISOString(), b.endTime.toISOString()]);

  it('only links blocks that were created as a repeating set', async () => {
    await create(['2027-03-01T09:00:00.000Z', '2027-03-02T09:00:00.000Z'], {});
    expect((await list()).map(b => b.seriesId)).toEqual([null, null]);
    await prisma.schedule.deleteMany();
    await create(['2027-03-01T09:00:00.000Z', '2027-03-02T09:00:00.000Z']);
    const [a, b] = await list();
    expect(a.seriesId).toEqual(expect.any(String));
    expect(b.seriesId).toBe(a.seriesId);
  });

  it('moves this and upcoming to the same clock time, across a clock change', async () => {
    await request(app).put('/api/users/profile').set(auth(token)).send({ timezone: 'Europe/Dublin' });
    // 09:00 in Dublin: UTC in March, an hour behind it from 28 March.
    await create(['2027-03-15T09:00:00.000Z', '2027-03-22T09:00:00.000Z', '2027-03-29T08:00:00.000Z', '2027-04-05T08:00:00.000Z']);
    const [, second, third] = await list();
    await request(app).put(`/api/schedules/${third.id}`).set(auth(token)).send({ status: 'SKIPPED' });
    const res = await request(app).put(`/api/schedules/${second.id}?scope=upcoming`).set(auth(token))
      .send({ title: 'Swim', startTime: '2027-03-23T18:30:00.000Z', endTime: '2027-03-23T20:00:00.000Z' });
    expect(res.body.data.alsoChanged).toBe(1);
    expect(await times()).toEqual([
      ['2027-03-15T09:00:00.000Z', '2027-03-15T10:00:00.000Z'],
      ['2027-03-23T18:30:00.000Z', '2027-03-23T20:00:00.000Z'],
      ['2027-03-29T08:00:00.000Z', '2027-03-29T09:00:00.000Z'], // skipped: history
      ['2027-04-06T17:30:00.000Z', '2027-04-06T19:00:00.000Z'],
    ]);
    expect((await list()).map(b => b.title)).toEqual(['Gym', 'Swim', 'Gym', 'Swim']);
  });

  it('deletes this and upcoming, keeping finished ones', async () => {
    await create([1, 2, 3, 4].map(d => `2027-03-0${d}T09:00:00.000Z`));
    const blocks = await list();
    await request(app).put(`/api/schedules/${blocks[2].id}`).set(auth(token)).send({ status: 'COMPLETED' });
    await request(app).delete(`/api/schedules/${blocks[1].id}?scope=upcoming`).set(auth(token));
    expect((await list()).map(b => b.id)).toEqual([blocks[0].id, blocks[2].id]);
  });
});

describe('linking recurring blocks made before series existed', () => {
  const migration = readFileSync(join(__dirname, '../prisma/migrations/20270103000000_link_older_repeating_blocks/migration.sql'), 'utf8');
  const migrate = () => prisma.$executeRawUnsafe(migration);
  const list = () => prisma.schedule.findMany({ orderBy: [{ title: 'asc' }, { startTime: 'asc' }] });
  const block = (title: string, n: number) => ({ title, startTime: `${day(n)}T19:00:00.000Z`, endTime: `${day(n)}T19:30:00.000Z` });
  // What the recurring form sent before the update: no `repeating`.
  const addOlder = async (titles: string[], as = token) => {
    const schedules = titles.map((title, i) => block(title, i + 1));
    expect((await request(app).post('/api/schedules/bulk').set(auth(as)).send({ schedules })).status).toBe(201);
  };

  it('links a set, so this and all upcoming can be deleted together', async () => {
    await addOlder(['English', 'English', 'English', 'English']);
    const before = await list();
    expect(before.map(b => b.seriesId)).toEqual([null, null, null, null]);
    await request(app).put(`/api/schedules/${before[0].id}`).set(auth(token)).send({ status: 'COMPLETED', notes: 'Went well' });
    const edited = await list();

    expect(await migrate()).toBe(4);
    const after = await list();
    expect(after[0].seriesId).toEqual(expect.any(String));
    expect(after).toEqual(edited.map(b => ({ ...b, seriesId: after[0].seriesId })));

    await request(app).delete(`/api/schedules/${after[1].id}?scope=upcoming`).set(auth(token));
    expect((await list()).map(b => b.id)).toEqual([after[0].id]);
  });

  it('keeps different sets, and different people’s, apart', async () => {
    await addOlder(['English', 'English', 'Gym', 'Gym']);
    await addOlder(['English', 'English']);
    await addOlder(['English', 'English'], other);
    // Even when two people's sets were saved at the same moment.
    await prisma.schedule.updateMany({ data: { createdAt: new Date('2026-12-30T08:00:00.000Z') }, where: { title: 'Gym' } });
    const { userId } = (await prisma.schedule.findFirstOrThrow({ where: { title: 'Gym' } }));
    const stranger = await prisma.user.findFirstOrThrow({ where: { id: { not: userId } } });
    await prisma.schedule.createMany({
      data: [1, 2].map(n => ({ ...block('Gym', n), userId: stranger.id, createdAt: new Date('2026-12-30T08:00:00.000Z') })),
    });

    await migrate();
    const sizes = new Map<string, number>();
    for (const b of await list()) sizes.set(b.seriesId!, (sizes.get(b.seriesId!) ?? 0) + 1);
    expect([...sizes.values()]).toEqual([2, 2, 2, 2, 2]);
    for (const seriesId of sizes.keys()) {
      const set = await prisma.schedule.findMany({ where: { seriesId } });
      expect(new Set(set.map(b => `${b.userId} ${b.title}`)).size).toBe(1);
    }
  });

  it('leaves single blocks and sets that are already linked alone', async () => {
    for (const n of [1, 2]) await request(app).post('/api/schedules').set(auth(token)).send(block('English', n));
    await addOlder(['Dentist', 'Haircut']);
    await request(app).post('/api/schedules/bulk').set(auth(token)).send({ repeating: true, schedules: [block('Gym', 1), block('Gym', 2)] });
    const before = await list();
    expect(await migrate()).toBe(0);
    expect(await list()).toEqual(before);
  });
});
