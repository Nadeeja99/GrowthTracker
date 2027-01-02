import { app } from '../src/app';
import { AiModel, setAiModelForTests } from '../src/services/ai/model';
import { weekStartKey } from '../src/services/ai/time';
import { estimatedTaskTime } from '../src/services/ai/taskTime';
import { buildCoachContext } from '../src/services/coach/context';
import { generateWeekPlan } from '../src/services/features/weekPlan';
import { buildWeekData } from '../src/services/features/weeklyReview';
import { addDays, dateKeyInZone } from '../src/utils/dates';
import { prisma, registerUser, resetDatabase } from './helpers';

const today = dateKeyInZone(new Date(), 'UTC');
const sunday = weekStartKey(today);
// A Wednesday at noon, so the week has days on both sides of it.
const now = new Date(`${addDays(sunday, 3)}T12:00:00Z`);
const at = (day: number, time = '09:00') => new Date(`${addDays(sunday, day)}T${time}:00Z`);
let userId: string;
let goalId: string;

const task = (title: string, day: number, over: object = {}) => prisma.task.create({
  data: { userId, goalId, title, status: 'COMPLETED', estimatedTime: 60, dueDate: at(day, '00:00'), completedAt: at(day), ...over },
});
const block = (day: number, over: object = {}) => prisma.schedule.create({
  data: { userId, goalId, title: 'Block', status: 'COMPLETED', startTime: at(day), endTime: at(day, '11:00'), ...over },
});
const focus = (day: number, minutes: number, over: object = {}) => prisma.focusSession.create({
  data: { userId, goalId, startedAt: at(day), endedAt: at(day), durationSeconds: minutes * 60, plannedSeconds: 1500, completed: true, ...over },
});
const estimated = async (timezone = 'UTC') =>
  (await estimatedTaskTime(userId, timezone, at(0, '00:00'), at(7, '00:00'))).reduce((sum, t) => sum + t.ms / 60_000, 0);

beforeAll(async () => {
  await resetDatabase();
  userId = (await registerUser(app, { timezone: 'UTC' })).user.id;
  goalId = (await prisma.goal.create({ data: { userId, title: 'AWS', targetHoursWeekly: 6 } })).id;
});
beforeEach(() => prisma.$transaction([prisma.focusSession.deleteMany(), prisma.schedule.deleteMany(), prisma.task.deleteMany()]));
afterAll(async () => {
  setAiModelForTests(undefined);
  await prisma.$disconnect();
});

describe('hours from finished tasks', () => {
  it('uses the estimate only when nothing was timed and the task is for a goal', async () => {
    await task('Counts', 1);
    await task('Timed', 1, { actualTime: 20 });
    await task('No estimate', 1, { estimatedTime: null });
    await task('No goal', 1, { goalId: null });
    await task('Open', 1, { status: 'PENDING', completedAt: null });
    await task('Missed', 1, { status: 'CANCELLED', completedAt: null });
    await task('Last week', -1);
    const other = (await registerUser(app)).user.id;
    await task('Someone else’s', 1, { userId: other });
    expect(await estimated()).toBe(60);
  });

  it('leaves out a task with a completed block, but not one whose block was skipped or has no goal', async () => {
    const done = await task('Done in a block', 2);
    await block(1, { taskId: done.id });
    expect(await estimated()).toBe(0);
    const skipped = await task('Block skipped', 2);
    await block(1, { taskId: skipped.id, status: 'SKIPPED' });
    const unlinked = await task('Block without a goal', 2);
    await block(1, { taskId: unlinked.id, goalId: null });
    expect(await estimated()).toBe(120);
  });

  it('matches recurring blocks to a repeating task by the day, in the person’s time zone', async () => {
    const [first] = [await task('Read', 0, { seriesId: 's' }), await task('Read', 1, { seriesId: 's', estimatedTime: 45 }), await task('Read', 2, { seriesId: 's' })];
    // Every block of a recurring set links to the same task.
    await block(0, { taskId: first.id });
    const second = await block(1, { taskId: first.id, status: 'PENDING', startTime: at(1, '20:00'), endTime: at(1, '21:00') });
    expect(await estimated()).toBe(45 + 60);
    // Focused in, but never ticked.
    await focus(1, 30, { scheduleId: second.id });
    expect(await estimated()).toBe(60);
    // 20:00 UTC on Monday is already Tuesday in Colombo, so it stands for Tuesday's task.
    expect(await estimated('Asia/Colombo')).toBe(45);
  });

  it('reaches the coach, the weekly review and Plan my week, added to blocks and focus time', async () => {
    await task('Practice exam', 1);
    await task('Old exam', -2, { estimatedTime: 30 });
    await block(1);
    await focus(2, 30);

    const user = await prisma.user.update({ where: { id: userId }, data: { aiCoachEnabled: true } });
    const { data } = await buildWeekData(user, sunday, now);
    expect(data.goals[0]).toMatchObject({ hoursThisWeek: 3.5, hoursLastWeek: 0.5 });

    const { snapshot } = await buildCoachContext(userId, 'UTC', now);
    expect(snapshot).toMatchObject({ goals: [{ hoursLast7Days: 4 }] });

    const inputs: string[] = [];
    setAiModelForTests({
      name: 'fake',
      generate: async req => { inputs.push(req.input); return { json: '{"summary":"","blocks":[]}', inputTokens: 1, outputTokens: 1, truncated: false }; },
    } as AiModel);
    await generateWeekPlan(user, sunday, { start: '00:00', end: '24:00' });
    expect(inputs[0]).toContain('"hoursDone":3.5');
  });
});
