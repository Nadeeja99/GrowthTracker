// Seeds a demo account with realistic, invented data (goals, milestones, tasks,
// a week of time blocks, habits, reviews and focus sessions). Re-runnable: it
// deletes and recreates only the demo user.
//
//   npm run db:seed                  (development, via ts-node)
//   node dist/scripts/seed.js        (production build)
//   POST /internal/demo/reset        (the daily scheduled reset, see app.ts)
import bcrypt from 'bcryptjs';
import { env } from '../config/env';
import { prisma } from '../config/database';
import { DEMO_EMAIL } from '../config/demo';
import { addDays, dateKeyInZone, dateOnly, zonedTimeToInstant } from '../utils/dates';

export { DEMO_EMAIL };

// Keyed by days before today. Written so that searching and asking have
// something to find, including words that only match by meaning.
const DEMO_NOTES: Record<string, string> = {
  '-6': 'Great study session on VPC peering. Mornings before work really are my best time.',
  '-5': 'Long day at work, but the evening walk cleared my head.',
  '-4': 'Physio said to ease off the long runs for two weeks.',
  '-3': 'Practice exam went better than expected. Networking is still my weakest area.',
  '-2': 'Slept badly, skipped the run.',
  '-1': 'Felt drained after back-to-back meetings. Too much coffee, not enough lunch.',
};

const DEMO_PASSWORD = process.env.SEED_DEMO_PASSWORD ?? 'demo-password-1';
const TIMEZONE = process.env.SEED_TIMEZONE ?? 'UTC';

export async function seedDemo() {
  const today = dateKeyInZone(new Date(), TIMEZONE);
  const day = (offset: number) => addDays(today, offset);
  // A wall-clock time on a calendar day in the demo user's zone.
  const at = (offset: number, hour: number, minute = 0) => zonedTimeToInstant(day(offset), hour * 60 + minute, TIMEZONE);

  await prisma.user.deleteMany({ where: { email: DEMO_EMAIL } });
  const user = await prisma.user.create({
    data: {
      email: DEMO_EMAIL,
      username: 'demo',
      password: await bcrypt.hash(DEMO_PASSWORD, env.BCRYPT_ROUNDS),
      firstName: 'Alex',
      lastName: 'Morgan',
      timezone: TIMEZONE,
      aiCoachEnabled: true,
    },
  });
  const userId = user.id;

  const aws = await prisma.goal.create({
    data: {
      userId, title: 'AWS Solutions Architect cert', description: 'Pass the associate exam by March.',
      priority: 'HIGH', color: '#3B82F6', targetHoursWeekly: 6, targetHoursDaily: 1, progress: 50,
      milestones: { create: [
        { title: 'Finish practice exam 1', completed: true },
        { title: 'Networking module', completed: true },
        { title: 'Practice exam 2' },
        { title: 'Book exam slot' },
      ] },
    },
  });
  const run = await prisma.goal.create({
    data: {
      userId, title: 'Half marathon', description: 'Finish under 2 hours.', priority: 'MEDIUM',
      color: '#10B981', targetHoursWeekly: 4, targetHoursDaily: 1,
      milestones: { create: [{ title: 'Run 10k without stopping' }] },
    },
  });
  const read = await prisma.goal.create({
    data: { userId, title: 'Read 20 books', priority: 'LOW', color: '#F59E0B', targetHoursWeekly: 3, targetHoursDaily: 0.5 },
  });

  const exam = await prisma.task.create({
    data: {
      userId, goalId: aws.id, title: 'Practice exam 2 (timed)', priority: 'HIGH', estimatedTime: 120, dueDate: dateOnly(day(1)),
      subtasks: { create: [
        { title: 'Review VPC notes', completed: true, position: 0 },
        { title: 'Take the exam', position: 1 },
        { title: 'Log weak areas', position: 2 },
      ] },
      tags: { create: [{ name: 'exam', userId }, { name: 'aws', userId }] },
    },
  });
  await prisma.task.create({
    data: { userId, goalId: run.id, title: 'Buy new running shoes', priority: 'MEDIUM', tags: { create: [{ name: 'errand', userId }] } },
  });
  await prisma.task.create({ data: { userId, title: 'Write README for portfolio', priority: 'HIGH', dueDate: dateOnly(day(-1)) } });
  await prisma.task.create({ data: { userId, goalId: read.id, title: 'Finish "Deep Work" chapter 4', priority: 'LOW' } });

  // Finished tasks with an estimate and logged time, so estimate suggestions
  // have a record to learn from: AWS work runs well over, the rest is close.
  const timed: Array<[string, string | null, 'LOW' | 'MEDIUM' | 'HIGH', number, number, number]> = [
    ['Watch VPC lectures', aws.id, 'MEDIUM', 60, 95, -18],
    ['Read "Deep Work" chapters 1-3', read.id, 'LOW', 90, 80, -16],
    ['Practice exam 1 (timed)', aws.id, 'HIGH', 120, 165, -15],
    ['Plan training weeks', run.id, 'MEDIUM', 30, 30, -14],
    ['Networking flashcards', aws.id, 'MEDIUM', 30, 50, -12],
    ['Update CV', null, 'HIGH', 60, 90, -11],
    ['Research half-marathon routes', run.id, 'LOW', 20, 25, -10],
    ['IAM policy lab', aws.id, 'MEDIUM', 45, 70, -9],
    ['Write book notes', read.id, 'LOW', 30, 25, -7],
    ['Review practice exam 1 mistakes', aws.id, 'HIGH', 60, 85, -6],
  ];
  for (const [title, goalId, priority, estimatedTime, actualTime, d] of timed) {
    await prisma.task.create({
      data: {
        userId, goalId, title, priority, estimatedTime, actualTime, status: 'COMPLETED',
        createdAt: at(d - 2, 9), completedAt: at(d, 20),
      },
    });
  }

  const blocks = [];
  for (let d = -3; d <= 3; d++) {
    blocks.push({ userId, goalId: aws.id, title: 'AWS study', startTime: at(d, 7), endTime: at(d, 8, 30), status: d < 0 ? 'COMPLETED' as const : 'PENDING' as const });
    if (d % 2 === 0) {
      blocks.push({
        userId, goalId: run.id, title: 'Easy run', startTime: at(d, 18), endTime: at(d, 19),
        status: d < 0 ? (d === -2 ? 'SKIPPED' as const : 'COMPLETED' as const) : 'PENDING' as const,
      });
    }
  }
  blocks.push({ userId, goalId: aws.id, taskId: exam.id, title: 'Practice exam 2', startTime: at(0, 14), endTime: at(0, 16), status: 'PENDING' as const });
  // An older record for skip risk: morning study is nearly always kept, evening
  // runs mostly aren't, so upcoming runs show "Likely to slip". Kept 8+ days
  // back, so this week's hours and the 7-day strip are unchanged.
  for (let d = -24; d <= -8; d++) {
    blocks.push({ userId, goalId: aws.id, title: 'AWS study', startTime: at(d, 7), endTime: at(d, 8, 30), status: d % 6 === 0 ? 'SKIPPED' as const : 'COMPLETED' as const });
    blocks.push({ userId, goalId: run.id, title: 'Easy run', startTime: at(d, 18), endTime: at(d, 19), status: d % 5 === 0 ? 'COMPLETED' as const : 'SKIPPED' as const });
  }
  await prisma.schedule.createMany({ data: blocks });

  const readHabit = await prisma.habit.create({ data: { userId, goalId: read.id, name: 'Read 20 pages', frequency: 'DAILY' } });
  const meditate = await prisma.habit.create({ data: { userId, name: 'Meditate', frequency: 'DAILY' } });
  await prisma.habit.create({ data: { userId, name: 'Weekly planning', frequency: 'WEEKLY' } });
  // Planned for Monday, Wednesday and Friday, and kept on each of them.
  const strength = await prisma.habit.create({
    data: { userId, goalId: run.id, name: 'Strength training', frequency: 'DAILY', daysOfWeek: [1, 3, 5] },
  });
  const completions = [];
  for (let d = -9; d <= 0; d++) {
    if (d !== -4) completions.push({ habitId: readHabit.id, date: dateOnly(day(d)) });
    if (d < 0 && [1, 3, 5].includes(dateOnly(day(d)).getUTCDay())) completions.push({ habitId: strength.id, date: dateOnly(day(d)) });
    if (d < 0 && d % 3 !== 0) completions.push({ habitId: meditate.id, date: dateOnly(day(d)) });
  }
  await prisma.habitCompletion.createMany({ data: completions });

  await prisma.reflection.createMany({
    data: Object.entries(DEMO_NOTES).map(([d, notes]) => ({
      userId, date: dateOnly(day(Number(d))), performance: Number(d) % 2 ? 4 : 3, energy: d === '-2' ? 2 : 4, mood: 4, notes,
    })),
  });

  await prisma.focusSession.createMany({
    data: [-3, -2, -1].map(d => ({
      userId, goalId: aws.id, taskId: exam.id, startedAt: at(d, 10), endedAt: at(d, 10, 25),
      durationSeconds: 1500, plannedSeconds: 1500, completed: true,
    })),
  });
  await prisma.task.update({ where: { id: exam.id }, data: { actualTime: 75 } });

  // A sample coach exchange, so the coach shows what it does before anyone asks.
  const runAt = at(1, 18);
  await prisma.coachMessage.create({
    data: { userId, role: 'USER', content: 'How am I doing this week?', createdAt: at(-1, 21) },
  });
  await prisma.coachMessage.create({
    data: {
      userId,
      role: 'ASSISTANT',
      createdAt: at(-1, 21, 1),
      content: [
        'Solid week for AWS: you completed every morning study block and three 25-minute focus sessions on the practice exam.',
        '',
        '- Half marathon is behind: the one run planned so far was skipped, against a 4 h weekly target.',
        '- Your energy dipped to 2 on the day you skipped the run; your notes say you slept badly.',
        '',
        'Protect the next run by booking it now, and keep tomorrow\'s practice exam as your one big task.',
      ].join('\n'),
      suggestions: [{
        id: 'demo-run-block',
        kind: 'time_block',
        title: 'Easy run',
        reason: 'Half marathon is below its weekly target and tomorrow evening is free.',
        goalId: run.id,
        startTime: runAt.toISOString(),
        endTime: new Date(runAt.getTime() + 45 * 60_000).toISOString(),
      }],
    },
  });

  return { email: DEMO_EMAIL };
}

if (require.main === module) {
  seedDemo()
    .then(({ email }) => console.log(`Seeded demo account ${email}`))
    .catch(error => {
      console.error(error);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
