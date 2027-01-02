import { randomUUID } from 'crypto';
import { Router } from 'express';
import { prisma } from '../config/database';
import { authenticate, AuthRequest } from '../middleware/auth-simple';
import { Prisma } from '@prisma/client';
import type { UpdateTaskInput } from '../utils/validation';
import { createTaskSchema, createRepeatingTaskSchema, updateTaskSchema, seriesScopeSchema, updateSubtaskSchema, paginationSchema } from '../utils/validation';
import { logger } from '../utils/logger';
import { assertGoalOwned } from '../utils/ownership';
import { relationUpdate, optionalDate } from '../utils/prismaRelations';
import { dateOnly } from '../utils/dates';

const router = Router();

const taskInclude = {
  goal: { select: { id: true, title: true } },
  tags: { orderBy: { name: 'asc' } },
  subtasks: { orderBy: { position: 'asc' } },
} satisfies Prisma.TaskInclude;

type SubtaskInput = { id?: string; title: string; completed: boolean };

// Applies a full, ordered subtask list: keeps and updates items whose id
// belongs to this task, creates the rest, deletes anything not listed.
async function syncSubtasks(tx: Prisma.TransactionClient, taskId: string, subtasks: SubtaskInput[]) {
  const existingIds = new Set(
    (await tx.subtask.findMany({ where: { taskId }, select: { id: true } })).map(st => st.id)
  );
  const keptIds = subtasks.map(st => st.id).filter((id): id is string => !!id && existingIds.has(id));

  await tx.subtask.deleteMany({ where: { taskId, id: { notIn: keptIds } } });
  await Promise.all(subtasks.map((st, position) =>
    st.id && existingIds.has(st.id)
      ? tx.subtask.update({ where: { id: st.id }, data: { title: st.title, completed: st.completed, position } })
      : tx.subtask.create({ data: { taskId, title: st.title, completed: st.completed, position } })
  ));
}

type SeriesTask = { id: string; userId: string; seriesId: string | null; dueDate: Date | null };

// The unfinished tasks after this one in its repeating set.
const upcomingAfter = (task: SeriesTask): Prisma.TaskWhereInput | null =>
  task.seriesId && task.dueDate
    ? { userId: task.userId, seriesId: task.seriesId, id: { not: task.id }, dueDate: { gte: task.dueDate }, status: { in: ['PENDING', 'IN_PROGRESS'] } }
    : null;

// Gives the tasks after this one the same change. Progress stays with each
// task: status and logged time never carry over, and a subtask already ticked
// stays ticked. A new due date moves them all by the same number of days.
async function updateUpcoming(tx: Prisma.TransactionClient, task: SeriesTask, data: UpdateTaskInput) {
  const where = upcomingAfter(task);
  if (!where) return 0;
  const others = await tx.task.findMany({ where, select: { id: true, subtasks: { select: { title: true, completed: true } } } });
  const ids = others.map(t => t.id);
  if (!ids.length) return 0;

  await tx.task.updateMany({
    where: { id: { in: ids } },
    data: {
      title: data.title,
      description: data.description,
      priority: data.priority,
      estimatedTime: data.estimatedTime,
      goalId: data.goalId,
    },
  });
  const days = data.dueDate ? Math.round((Date.parse(data.dueDate) - task.dueDate!.getTime()) / 86_400_000) : 0;
  if (days) {
    await tx.$executeRaw`UPDATE "tasks" SET "dueDate" = "dueDate" + make_interval(days => ${days}::int) WHERE "id" = ANY(${ids})`;
  }
  const { tags, subtasks } = data;
  if (tags) {
    await tx.taskTag.deleteMany({ where: { taskId: { in: ids } } });
    await tx.taskTag.createMany({ data: ids.flatMap(taskId => tags.map(name => ({ name, userId: task.userId, taskId }))) });
  }
  if (subtasks) {
    await tx.subtask.deleteMany({ where: { taskId: { in: ids } } });
    await tx.subtask.createMany({
      data: others.flatMap(other => {
        const done = new Set(other.subtasks.filter(st => st.completed).map(st => st.title));
        return subtasks.map((st, position) => ({ taskId: other.id, title: st.title, completed: done.has(st.title), position }));
      }),
    });
  }
  return ids.length;
}

// Makes a task repeat on exactly these dates from now on, whether or not it
// repeated before. The task itself takes the first date. Of the unfinished ones
// after it, those on a date that stays are kept (with their progress), the rest
// are deleted, and the missing dates are added as copies. Finished ones and
// earlier ones aren't touched, and their dates aren't added again. Runs after
// the task's own changes are saved.
async function setRepeatDates(tx: Prisma.TransactionClient, task: SeriesTask, [first, ...dates]: string[]) {
  const where = upcomingAfter(task);
  const others = where ? await tx.task.findMany({ where, select: { id: true, dueDate: true }, orderBy: { dueDate: 'asc' } }) : [];
  const settled = task.seriesId
    ? await tx.task.findMany({ where: { userId: task.userId, seriesId: task.seriesId, id: { notIn: [task.id, ...others.map(t => t.id)] } }, select: { dueDate: true } })
    : [];
  const key = (t: { dueDate: Date | null }) => t.dueDate?.toISOString().slice(0, 10) ?? '';
  const missing = new Set(dates);
  const surplus = others.filter(other => !missing.delete(key(other)));
  settled.forEach(t => missing.delete(key(t)));
  await tx.task.deleteMany({ where: { id: { in: surplus.map(t => t.id) } } });

  const seriesId = task.seriesId ?? (dates.length ? randomUUID() : null);
  const source = await tx.task.update({ where: { id: task.id }, data: { seriesId, dueDate: dateOnly(first) }, include: taskInclude });
  const { title, description, priority, estimatedTime, goalId, userId } = source;
  const created = await tx.task.createManyAndReturn({
    data: [...missing].map(date => ({ title, description, priority, estimatedTime, goalId, userId, seriesId, dueDate: dateOnly(date) })),
    select: { id: true },
  });
  await tx.taskTag.createMany({ data: created.flatMap(({ id }) => source.tags.map(({ name }) => ({ name, userId, taskId: id }))) });
  await tx.subtask.createMany({ data: created.flatMap(({ id }) => source.subtasks.map(({ title, position }) => ({ title, position, taskId: id }))) });
  return { added: created.length, removed: surplus.length };
}

// All routes require authentication
router.use(authenticate);

// Create a new task
router.post('/', async (req: AuthRequest, res) => {
  const validatedData = createTaskSchema.parse(req.body);
  const userId = req.user!.id;

  if (validatedData.goalId) {
    await assertGoalOwned(userId, validatedData.goalId);
  }

  const task = await prisma.task.create({
    data: {
      title: validatedData.title,
      description: validatedData.description,
      priority: validatedData.priority,
      dueDate: validatedData.dueDate ? new Date(validatedData.dueDate) : null,
      estimatedTime: validatedData.estimatedTime,
      status: validatedData.status,
      completedAt: validatedData.status === 'COMPLETED' ? new Date() : null,
      user: {
        connect: { id: userId }
      },
      goal: validatedData.goalId ? {
        connect: { id: validatedData.goalId }
      } : undefined,
      tags: validatedData.tags?.length
        ? { create: validatedData.tags.map(name => ({ name, userId })) }
        : undefined,
      subtasks: validatedData.subtasks?.length
        ? { create: validatedData.subtasks.map((st, position) => ({ title: st.title, completed: st.completed, position })) }
        : undefined,
    },
    include: taskInclude
  });

  logger.info('Task created', { taskId: task.id, userId });

  res.status(201).json({
    success: true,
    message: 'Task created successfully',
    data: { task }
  });
});

// Create a repeating task: one ordinary task per due date, sharing a series.
router.post('/repeating', async (req: AuthRequest, res) => {
  const { dueDates, tags = [], subtasks = [], ...fields } = createRepeatingTaskSchema.parse(req.body);
  const userId = req.user!.id;
  if (fields.goalId) await assertGoalOwned(userId, fields.goalId);

  // A single date is just a task.
  const seriesId = dueDates.length > 1 ? randomUUID() : null;
  const count = await prisma.$transaction(async tx => {
    const created = await tx.task.createManyAndReturn({
      data: dueDates.map(date => ({ ...fields, userId, seriesId, dueDate: dateOnly(date) })),
      select: { id: true },
    });
    await tx.taskTag.createMany({ data: created.flatMap(({ id }) => tags.map(name => ({ name, userId, taskId: id }))) });
    await tx.subtask.createMany({
      data: created.flatMap(({ id }) => subtasks.map((st, position) => ({ taskId: id, title: st.title, completed: st.completed, position }))),
    });
    return created.length;
  });

  logger.info('Repeating task created', { userId, count });

  res.status(201).json({ success: true, data: { count } });
});

// Get all tasks for user
router.get('/', async (req: AuthRequest, res) => {
  const userId = req.user!.id;
  const { page, limit } = paginationSchema.parse(req.query);
  const skip = (page - 1) * limit;

  const [tasks, total] = await Promise.all([
    prisma.task.findMany({
      where: { userId },
      include: taskInclude,
      // Repeating tasks are created in the same instant; the id keeps pages steady.
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip,
      take: limit,
    }),
    prisma.task.count({ where: { userId } })
  ]);

  res.json({
    success: true,
    data: {
      tasks,
      pagination: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit),
      }
    }
  });
});

// Get a specific task
router.get('/:id', async (req: AuthRequest, res) => {
  const { id } = req.params;
  const userId = req.user!.id;

  const task = await prisma.task.findFirst({
    where: { id, userId },
    include: taskInclude
  });

  if (!task) {
    return res.status(404).json({
      success: false,
      error: 'Task not found'
    });
  }

  res.json({
    success: true,
    data: { task }
  });
});

// Update a task; ?scope=upcoming also changes the unfinished ones after it in
// its series, and so does repeatDates, which sets when they're all due.
router.put('/:id', async (req: AuthRequest, res) => {
  const { id } = req.params;
  const userId = req.user!.id;
  const { repeatDates, ...validatedData } = updateTaskSchema.parse(req.body);
  const { scope } = seriesScopeSchema.parse(req.query);
  if (repeatDates) delete validatedData.dueDate;

  const task = await prisma.task.findFirst({
    where: { id, userId }
  });

  if (!task) {
    return res.status(404).json({
      success: false,
      error: 'Task not found'
    });
  }

  if (validatedData.goalId) {
    await assertGoalOwned(userId, validatedData.goalId);
  }

  if (repeatDates && task.status === 'COMPLETED') {
    return res.status(400).json({
      success: false,
      error: 'This task is finished. Change the next one instead.'
    });
  }

  // Keep the original completion time when a completed task is re-saved;
  // clear it when the task is reopened so completion analytics stay correct.
  let completedAt: Date | null | undefined;
  if (validatedData.status === 'COMPLETED') {
    const now = new Date();
    const reported = validatedData.completedAt ? new Date(validatedData.completedAt) : now;
    completedAt = task.completedAt ?? (reported < now ? reported : now);
  } else if (validatedData.status !== undefined) {
    completedAt = null;
  }

  let alsoChanged = 0;
  let repeat: { added: number; removed: number } | undefined;
  const updatedTask = await prisma.$transaction(async tx => {
    if (scope === 'upcoming' || repeatDates) alsoChanged = await updateUpcoming(tx, task, validatedData);
    if (validatedData.tags !== undefined) {
      await tx.taskTag.deleteMany({ where: { taskId: id } });
      await tx.taskTag.createMany({ data: validatedData.tags.map(name => ({ name, userId, taskId: id })) });
    }
    if (validatedData.subtasks !== undefined) {
      await syncSubtasks(tx, id, validatedData.subtasks);
    }

    const saved = await tx.task.update({
      where: { id },
      data: {
        title: validatedData.title,
        description: validatedData.description,
        priority: validatedData.priority,
        status: validatedData.status,
        dueDate: optionalDate(validatedData.dueDate),
        estimatedTime: validatedData.estimatedTime,
        actualTime: validatedData.actualTime,
        goal: relationUpdate(validatedData.goalId),
        completedAt,
      },
      include: taskInclude
    });
    if (!repeatDates) return saved;
    repeat = await setRepeatDates(tx, task, repeatDates);
    return tx.task.findUniqueOrThrow({ where: { id }, include: taskInclude });
  });

  logger.info('Task updated', { taskId: id, userId, alsoChanged, ...repeat });

  res.json({
    success: true,
    message: 'Task updated successfully',
    data: { task: updatedTask, alsoChanged, ...repeat }
  });
});

// Delete a task; ?scope=upcoming also deletes the unfinished ones after it in its series
router.delete('/:id', async (req: AuthRequest, res) => {
  const { id } = req.params;
  const userId = req.user!.id;

  const task = await prisma.task.findFirst({
    where: { id, userId }
  });

  if (!task) {
    return res.status(404).json({
      success: false,
      error: 'Task not found'
    });
  }

  const { scope } = seriesScopeSchema.parse(req.query);
  const upcoming = scope === 'upcoming' ? upcomingAfter(task) : null;
  const { count } = await prisma.task.deleteMany({ where: { OR: [{ id }, ...(upcoming ? [upcoming] : [])] } });

  logger.info('Task deleted', { taskId: id, userId, count });

  res.json({
    success: true,
    message: 'Task deleted successfully'
  });
});

// Toggle or rename a single subtask
router.patch('/:taskId/subtasks/:subtaskId', async (req: AuthRequest, res) => {
  const { taskId, subtaskId } = req.params;
  const userId = req.user!.id;
  const validatedData = updateSubtaskSchema.parse(req.body);

  const subtask = await prisma.subtask.findFirst({
    where: { id: subtaskId, taskId, task: { userId } },
    select: { id: true },
  });
  if (!subtask) {
    return res.status(404).json({ success: false, error: 'Subtask not found' });
  }

  const updated = await prisma.subtask.update({ where: { id: subtaskId }, data: validatedData });

  res.json({ success: true, data: { subtask: updated } });
});

export default router;
