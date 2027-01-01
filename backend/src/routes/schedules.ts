import { randomUUID } from 'crypto';
import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { authenticate, AuthRequest } from '../middleware/auth-simple';
import { createScheduleSchema, updateScheduleSchema, bulkCreateSchedulesSchema, instantRangeSchema, seriesScopeSchema, type UpdateScheduleInput } from '../utils/validation';
import { addDays, dateKeyInZone, daysBetween, minutesIntoDayInZone, zonedTimeToInstant } from '../utils/dates';
import { logger } from '../utils/logger';
import { assertGoalOwned, assertTaskOwned, assertGoalsOwned, assertTasksOwned } from '../utils/ownership';
import { relationUpdate } from '../utils/prismaRelations';

async function assertRelationsOwned(userId: string, data: { goalId?: string | null; taskId?: string | null }) {
  if (data.goalId) await assertGoalOwned(userId, data.goalId);
  if (data.taskId) await assertTaskOwned(userId, data.taskId);
}

const router = Router();

router.use(authenticate);

type SeriesBlock = { id: string; userId: string; seriesId: string | null; startTime: Date; endTime: Date };

// The blocks after this one in its repeating set. Ones already done or skipped
// are history, so they're left alone.
const upcomingAfter = (block: SeriesBlock): Prisma.ScheduleWhereInput | null =>
  block.seriesId
    ? { userId: block.userId, seriesId: block.seriesId, id: { not: block.id }, startTime: { gte: block.startTime }, status: { notIn: ['COMPLETED', 'SKIPPED'] } }
    : null;

// Gives the blocks after this one the same change; status and logged time stay
// with each block. A new time is the same clock time on every day, even across
// a clock change, and a new date moves them all by the same number of days.
async function updateUpcoming(tx: Prisma.TransactionClient, block: SeriesBlock, data: UpdateScheduleInput, timezone: string) {
  const where = upcomingAfter(block);
  if (!where) return 0;
  const others = await tx.schedule.findMany({ where, select: { id: true, startTime: true } });
  if (!others.length) return 0;

  await tx.schedule.updateMany({
    where: { id: { in: others.map(b => b.id) } },
    data: { title: data.title, description: data.description, notes: data.notes, goalId: data.goalId, taskId: data.taskId },
  });
  if (data.startTime || data.endTime) {
    const start = data.startTime ? new Date(data.startTime) : block.startTime;
    const length = (data.endTime ? new Date(data.endTime) : block.endTime).getTime() - start.getTime();
    const days = daysBetween(dateKeyInZone(block.startTime, timezone), dateKeyInZone(start, timezone)) - 1;
    const minutes = minutesIntoDayInZone(start, timezone);
    const moved = others.map(b => zonedTimeToInstant(addDays(dateKeyInZone(b.startTime, timezone), days), minutes, timezone));
    // One statement for all of them. Casting the UTC text drops its "Z", which
    // is how these columns store time, whatever zone the database runs in.
    await tx.$executeRaw`
      UPDATE "schedules" AS s SET "startTime" = v.starts::timestamp, "endTime" = v.ends::timestamp
      FROM unnest(${others.map(b => b.id)}::text[], ${moved.map(d => d.toISOString())}::text[],
        ${moved.map(d => new Date(d.getTime() + length).toISOString())}::text[]) AS v(id, starts, ends)
      WHERE s."id" = v.id`;
  }
  return others.length;
}

const scheduleInclude = {
  goal: { select: { id: true, title: true } },
  task: { select: { id: true, title: true, status: true } },
};

router.post('/', async (req: AuthRequest, res) => {
  const validatedData = createScheduleSchema.parse(req.body);
  const userId = req.user!.id;
  await assertRelationsOwned(userId, validatedData);

  const schedule = await prisma.schedule.create({
    data: {
      title: validatedData.title,
      description: validatedData.description,
      startTime: new Date(validatedData.startTime),
      endTime: new Date(validatedData.endTime),
      allDay: validatedData.allDay,
      recurring: validatedData.recurring,
      status: validatedData.status,
      notes: validatedData.notes,
      actualTimeSpent: validatedData.actualTimeSpent,
      user: { connect: { id: userId } },
      goal: validatedData.goalId ? { connect: { id: validatedData.goalId } } : undefined,
      task: validatedData.taskId ? { connect: { id: validatedData.taskId } } : undefined,
    },
    include: scheduleInclude,
  });

  logger.info('Schedule created', { scheduleId: schedule.id, userId });

  res.status(201).json({
    success: true,
    message: 'Schedule created successfully',
    data: { schedule },
  });
});

// Create many blocks at once (recurring schedules): one ownership query per
// relation type and a single insert instead of one request per block.
router.post('/bulk', async (req: AuthRequest, res) => {
  const { schedules, repeating } = bulkCreateSchedulesSchema.parse(req.body);
  const userId = req.user!.id;
  const seriesId = repeating && schedules.length > 1 ? randomUUID() : null;

  await Promise.all([
    assertGoalsOwned(userId, schedules.flatMap(s => (s.goalId ? [s.goalId] : []))),
    assertTasksOwned(userId, schedules.flatMap(s => (s.taskId ? [s.taskId] : []))),
  ]);

  const { count } = await prisma.schedule.createMany({
    data: schedules.map(s => ({
      userId,
      seriesId,
      title: s.title,
      description: s.description,
      startTime: new Date(s.startTime),
      endTime: new Date(s.endTime),
      allDay: s.allDay,
      recurring: s.recurring,
      status: s.status,
      notes: s.notes,
      actualTimeSpent: s.actualTimeSpent,
      goalId: s.goalId ?? null,
      taskId: s.taskId ?? null,
    })),
  });

  logger.info('Schedules bulk-created', { userId, count });

  res.status(201).json({ success: true, data: { count } });
});

router.get('/', async (req: AuthRequest, res) => {
  const userId = req.user!.id;
  const { startDate, endDate } = instantRangeSchema.parse(req.query);

  const where: Prisma.ScheduleWhereInput = { userId };

  if (startDate || endDate) {
    where.startTime = {
      ...(startDate && { gte: new Date(startDate) }),
      ...(endDate && { lte: new Date(endDate) }),
    };
  }

  const schedules = await prisma.schedule.findMany({
    where,
    include: scheduleInclude,
    orderBy: { startTime: 'asc' },
  });

  res.json({ success: true, data: { schedules } });
});

router.get('/:id', async (req: AuthRequest, res) => {
  const { id } = req.params;
  const userId = req.user!.id;

  const schedule = await prisma.schedule.findFirst({
    where: { id, userId },
    include: scheduleInclude,
  });

  if (!schedule) {
    return res.status(404).json({ success: false, error: 'Schedule not found' });
  }

  res.json({ success: true, data: { schedule } });
});

router.put('/:id', async (req: AuthRequest, res) => {
  const { id } = req.params;
  const userId = req.user!.id;
  const validatedData = updateScheduleSchema.parse(req.body);
  const { scope } = seriesScopeSchema.parse(req.query);

  const existing = await prisma.schedule.findFirst({ where: { id, userId } });

  if (!existing) {
    return res.status(404).json({ success: false, error: 'Schedule not found' });
  }

  await assertRelationsOwned(userId, validatedData);

  const change = {
    where: { id },
    data: {
      title: validatedData.title,
      description: validatedData.description,
      startTime: validatedData.startTime ? new Date(validatedData.startTime) : undefined,
      endTime: validatedData.endTime ? new Date(validatedData.endTime) : undefined,
      allDay: validatedData.allDay,
      recurring: validatedData.recurring,
      status: validatedData.status,
      notes: validatedData.notes,
      actualTimeSpent: validatedData.actualTimeSpent,
      goal: relationUpdate(validatedData.goalId),
      task: relationUpdate(validatedData.taskId),
    },
    include: scheduleInclude,
  };
  const { updatedSchedule, alsoChanged } = await prisma.$transaction(async tx => ({
    alsoChanged: scope === 'upcoming' ? await updateUpcoming(tx, existing, validatedData, req.user!.timezone) : 0,
    updatedSchedule: await tx.schedule.update(change),
  }));

  logger.info('Schedule updated', { scheduleId: id, userId, alsoChanged });

  res.json({
    success: true,
    message: 'Schedule updated successfully',
    data: { schedule: updatedSchedule, alsoChanged },
  });
});

router.delete('/:id', async (req: AuthRequest, res) => {
  const { id } = req.params;
  const userId = req.user!.id;

  const existing = await prisma.schedule.findFirst({ where: { id, userId } });

  if (!existing) {
    return res.status(404).json({ success: false, error: 'Schedule not found' });
  }

  const { scope } = seriesScopeSchema.parse(req.query);
  const upcoming = scope === 'upcoming' ? upcomingAfter(existing) : null;
  const { count } = await prisma.schedule.deleteMany({ where: { OR: [{ id }, ...(upcoming ? [upcoming] : [])] } });

  logger.info('Schedule deleted', { scheduleId: id, userId, count });

  res.json({ success: true, message: 'Schedule deleted successfully' });
});

export default router;
