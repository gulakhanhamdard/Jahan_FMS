import { Prisma } from "../../generated/prisma/client";

// Money is stored as DECIMAL(12,2) in Postgres. Converting those values to
// binary floats before adding them is how small rounding errors turn into real
// money errors. Every financial calculation therefore works in integer cents.
export const toCents = (value) =>
  new Prisma.Decimal(value ?? 0)
    .times(100)
    .toDecimalPlaces(0)
    .toNumber();

export const fromCents = (cents) =>
  new Prisma.Decimal(cents ?? 0).dividedBy(100).toNumber();

export const sumCents = (values) =>
  values.reduce((total, value) => total + toCents(value), 0);

export const roundMoney = (value) => fromCents(toCents(value));

export const toNumber = (value) =>
  value === null || value === undefined ? null : Number(value);
