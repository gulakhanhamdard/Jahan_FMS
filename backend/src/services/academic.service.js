import prisma from "../prisma";

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

// Date-only fields are stored in PostgreSQL DATE columns. Keeping the value at
// UTC midnight preserves the calendar day the user picked.
const parseDateOnly = (value) => {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string" || !DATE_PATTERN.test(value)) return undefined;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
    ? date
    : undefined;
};

const cleanText = (value) => {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  return text.length ? text : null;
};

const formatBatch = (batch) => ({
  id: batch.id,
  name: batch.name,
  code: batch.code,
  startDate: batch.startDate,
  endDate: batch.endDate,
  archivedAt: batch.archivedAt,
  archived: Boolean(batch.archivedAt),
  classCount: batch._count?.classes ?? 0,
  studentCount: batch._count?.students ?? 0,
  createdAt: batch.createdAt,
  updatedAt: batch.updatedAt,
});

const formatShift = (shift) => ({
  id: shift.id,
  name: shift.name,
  startTime: shift.startTime,
  endTime: shift.endTime,
  archivedAt: shift.archivedAt,
  archived: Boolean(shift.archivedAt),
  classCount: shift._count?.classes ?? 0,
  createdAt: shift.createdAt,
  updatedAt: shift.updatedAt,
});

const batchInclude = {
  _count: { select: { classes: true, students: true } },
};

const shiftInclude = {
  _count: { select: { classes: true } },
};

export const getBatches = async ({ includeArchived = false } = {}) => {
  const batches = await prisma.batch.findMany({
    where: includeArchived ? {} : { archivedAt: null },
    include: batchInclude,
    orderBy: { name: "asc" },
  });

  return batches.map(formatBatch);
};

export const getBatchById = async (id, { includeArchived = true } = {}) => {
  const batch = await prisma.batch.findFirst({
    where: {
      id: Number(id),
      ...(includeArchived ? {} : { archivedAt: null }),
    },
    include: batchInclude,
  });

  return batch ? formatBatch(batch) : null;
};

const validateDates = (startDate, endDate) => {
  if (startDate && endDate && startDate > endDate) {
    return "The end date must be on or after the start date";
  }
  return null;
};

export const createBatch = async ({
  name,
  code,
  startDate,
  endDate,
} = {}) => {
  const cleanName = cleanText(name);
  if (!cleanName) return { error: "INVALID_INPUT" };

  const existing = await prisma.batch.findUnique({
    where: { name: cleanName },
    select: { id: true },
  });
  if (existing) return { error: "BATCH_EXISTS" };

  const parsedStart = parseDateOnly(startDate);
  const parsedEnd = parseDateOnly(endDate);
  if (parsedStart === undefined || parsedEnd === undefined) {
    return { error: "INVALID_INPUT" };
  }
  const dateError = validateDates(parsedStart, parsedEnd);
  if (dateError) return { error: "INVALID_INPUT", message: dateError };

  const batch = await prisma.batch.create({
    data: {
      name: cleanName,
      code: cleanText(code),
      startDate: parsedStart,
      endDate: parsedEnd,
    },
    include: batchInclude,
  });

  return formatBatch(batch);
};

export const updateBatch = async (
  id,
  { name, code, startDate, endDate, archived } = {},
) => {
  const existing = await prisma.batch.findUnique({
    where: { id: Number(id) },
  });

  if (!existing) return null;

  let cleanName;
  if (name !== undefined) {
    cleanName = cleanText(name);
    if (!cleanName) return { error: "INVALID_INPUT" };

    const duplicate = await prisma.batch.findFirst({
      where: { name: cleanName, id: { not: existing.id } },
      select: { id: true },
    });
    if (duplicate) return { error: "BATCH_EXISTS" };
  }

  const parsedStart =
    startDate !== undefined ? parseDateOnly(startDate) : existing.startDate;
  const parsedEnd =
    endDate !== undefined ? parseDateOnly(endDate) : existing.endDate;
  if (parsedStart === undefined || parsedEnd === undefined) {
    return { error: "INVALID_INPUT" };
  }
  const dateError = validateDates(parsedStart, parsedEnd);
  if (dateError) return { error: "INVALID_INPUT", message: dateError };

  const batch = await prisma.batch.update({
    where: { id: existing.id },
    data: {
      name: cleanName ?? undefined,
      code: code !== undefined ? cleanText(code) : undefined,
      startDate: startDate !== undefined ? parsedStart : undefined,
      endDate: endDate !== undefined ? parsedEnd : undefined,
      archivedAt:
        archived === undefined
          ? undefined
          : archived
            ? existing.archivedAt ?? new Date()
            : null,
    },
    include: batchInclude,
  });

  return formatBatch(batch);
};

export const deleteBatch = async (id) => {
  const existing = await prisma.batch.findUnique({
    where: { id: Number(id) },
    select: {
      id: true,
      _count: {
        select: {
          classes: true,
          students: true,
          studentFees: true,
          expenses: true,
        },
      },
    },
  });

  if (!existing) return null;

  const { classes, students, studentFees, expenses } = existing._count;
  if (classes + students + studentFees + expenses > 0) {
    return { error: "BATCH_IN_USE" };
  }

  await prisma.batch.delete({ where: { id: existing.id } });
  return true;
};

export const getShifts = async ({ includeArchived = false } = {}) => {
  const shifts = await prisma.shift.findMany({
    where: includeArchived ? {} : { archivedAt: null },
    include: shiftInclude,
    orderBy: { name: "asc" },
  });

  return shifts.map(formatShift);
};

export const getShiftById = async (id, { includeArchived = true } = {}) => {
  const shift = await prisma.shift.findFirst({
    where: {
      id: Number(id),
      ...(includeArchived ? {} : { archivedAt: null }),
    },
    include: shiftInclude,
  });

  return shift ? formatShift(shift) : null;
};

const validTime = (value) =>
  value === null || value === undefined || value === ""
    ? null
    : typeof value === "string" && TIME_PATTERN.test(value)
      ? value
      : undefined;

const validateTimes = (startTime, endTime) => {
  if (startTime && endTime && startTime >= endTime) {
    return "The end time must be after the start time";
  }
  return null;
};

export const createShift = async ({ name, startTime, endTime } = {}) => {
  const cleanName = cleanText(name);
  if (!cleanName) return { error: "INVALID_INPUT" };

  const existing = await prisma.shift.findUnique({
    where: { name: cleanName },
    select: { id: true },
  });
  if (existing) return { error: "SHIFT_EXISTS" };

  const parsedStart = validTime(startTime);
  const parsedEnd = validTime(endTime);
  if (parsedStart === undefined || parsedEnd === undefined) {
    return { error: "INVALID_INPUT" };
  }
  const timeError = validateTimes(parsedStart, parsedEnd);
  if (timeError) return { error: "INVALID_INPUT", message: timeError };

  const shift = await prisma.shift.create({
    data: {
      name: cleanName,
      startTime: parsedStart,
      endTime: parsedEnd,
    },
    include: shiftInclude,
  });

  return formatShift(shift);
};

export const updateShift = async (
  id,
  { name, startTime, endTime, archived } = {},
) => {
  const existing = await prisma.shift.findUnique({
    where: { id: Number(id) },
  });

  if (!existing) return null;

  let cleanName;
  if (name !== undefined) {
    cleanName = cleanText(name);
    if (!cleanName) return { error: "INVALID_INPUT" };

    const duplicate = await prisma.shift.findFirst({
      where: { name: cleanName, id: { not: existing.id } },
      select: { id: true },
    });
    if (duplicate) return { error: "SHIFT_EXISTS" };
  }

  const parsedStart =
    startTime !== undefined ? validTime(startTime) : existing.startTime;
  const parsedEnd =
    endTime !== undefined ? validTime(endTime) : existing.endTime;
  if (parsedStart === undefined || parsedEnd === undefined) {
    return { error: "INVALID_INPUT" };
  }
  const timeError = validateTimes(parsedStart, parsedEnd);
  if (timeError) return { error: "INVALID_INPUT", message: timeError };

  const shift = await prisma.shift.update({
    where: { id: existing.id },
    data: {
      name: cleanName ?? undefined,
      startTime: startTime !== undefined ? parsedStart : undefined,
      endTime: endTime !== undefined ? parsedEnd : undefined,
      archivedAt:
        archived === undefined
          ? undefined
          : archived
            ? existing.archivedAt ?? new Date()
            : null,
    },
    include: shiftInclude,
  });

  return formatShift(shift);
};

export const deleteShift = async (id) => {
  const existing = await prisma.shift.findUnique({
    where: { id: Number(id) },
    select: {
      id: true,
      _count: { select: { classes: true, studentFees: true } },
    },
  });

  if (!existing) return null;

  const { classes, studentFees } = existing._count;
  if (classes + studentFees > 0) {
    return { error: "SHIFT_IN_USE" };
  }

  await prisma.shift.delete({ where: { id: existing.id } });
  return true;
};

// Used by class/student/fee services to reject unknown or archived reference
// rows without duplicating the lookup logic.
export const activeBatchIds = async (ids) => {
  const unique = [...new Set(ids.filter((id) => id !== null && id !== undefined))];
  if (!unique.length) return new Set();

  const rows = await prisma.batch.findMany({
    where: { id: { in: unique }, archivedAt: null },
    select: { id: true },
  });

  return new Set(rows.map((row) => row.id));
};

export const activeShiftIds = async (ids) => {
  const unique = [...new Set(ids.filter((id) => id !== null && id !== undefined))];
  if (!unique.length) return new Set();

  const rows = await prisma.shift.findMany({
    where: { id: { in: unique }, archivedAt: null },
    select: { id: true },
  });

  return new Set(rows.map((row) => row.id));
};
