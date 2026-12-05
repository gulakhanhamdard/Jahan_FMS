import {
  getBatches,
  getBatchById,
  createBatch,
  updateBatch,
  deleteBatch,
  getShifts,
  getShiftById,
  createShift,
  updateShift,
  deleteShift,
} from "../services/academic.service";
import { businessErrorToResponse } from "../utils/errors";
import { Prisma } from "../../generated/prisma/client";

const serverError = (res, error) => {
  console.error(error);
  res.status(500).json({ message: "Something went wrong on the server" });
};

const sendResult = (res, result) => {
  if (result?.error) {
    if (result.message) {
      return res.status(400).json({ message: result.message });
    }
    const mapped = businessErrorToResponse(result.error);
    return res.status(mapped.status).json({ message: mapped.message });
  }
  return null;
};

const isDuplicate = (error) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

export const getBatchesController = async (req, res) => {
  try {
    const includeArchived = String(req.query.includeArchived ?? "") === "true";
    const batches = await getBatches({ includeArchived });
    res.status(200).json(batches);
  } catch (error) {
    serverError(res, error);
  }
};

export const getBatchController = async (req, res) => {
  try {
    const batch = await getBatchById(req.params.id);
    if (!batch) return res.status(404).json({ message: "Batch not found" });
    res.status(200).json(batch);
  } catch (error) {
    serverError(res, error);
  }
};

export const createBatchController = async (req, res) => {
  try {
    const result = await createBatch(req.body);
    const handled = sendResult(res, result);
    if (handled) return handled;
    res.status(201).json(result);
  } catch (error) {
    console.error(error);
    if (isDuplicate(error)) {
      return res.status(409).json({ message: "A batch with that name already exists" });
    }
    serverError(res, error);
  }
};

export const updateBatchController = async (req, res) => {
  try {
    const result = await updateBatch(req.params.id, req.body);
    if (!result) return res.status(404).json({ message: "Batch not found" });
    const handled = sendResult(res, result);
    if (handled) return handled;
    res.status(200).json(result);
  } catch (error) {
    console.error(error);
    if (isDuplicate(error)) {
      return res.status(409).json({ message: "A batch with that name already exists" });
    }
    serverError(res, error);
  }
};

export const deleteBatchController = async (req, res) => {
  try {
    const result = await deleteBatch(req.params.id);
    if (result === null) return res.status(404).json({ message: "Batch not found" });
    const handled = sendResult(res, result);
    if (handled) return handled;
    res.status(204).send();
  } catch (error) {
    serverError(res, error);
  }
};

export const getShiftsController = async (req, res) => {
  try {
    const includeArchived = String(req.query.includeArchived ?? "") === "true";
    const shifts = await getShifts({ includeArchived });
    res.status(200).json(shifts);
  } catch (error) {
    serverError(res, error);
  }
};

export const getShiftController = async (req, res) => {
  try {
    const shift = await getShiftById(req.params.id);
    if (!shift) return res.status(404).json({ message: "Shift not found" });
    res.status(200).json(shift);
  } catch (error) {
    serverError(res, error);
  }
};

export const createShiftController = async (req, res) => {
  try {
    const result = await createShift(req.body);
    const handled = sendResult(res, result);
    if (handled) return handled;
    res.status(201).json(result);
  } catch (error) {
    console.error(error);
    if (isDuplicate(error)) {
      return res.status(409).json({ message: "A shift with that name already exists" });
    }
    serverError(res, error);
  }
};

export const updateShiftController = async (req, res) => {
  try {
    const result = await updateShift(req.params.id, req.body);
    if (!result) return res.status(404).json({ message: "Shift not found" });
    const handled = sendResult(res, result);
    if (handled) return handled;
    res.status(200).json(result);
  } catch (error) {
    console.error(error);
    if (isDuplicate(error)) {
      return res.status(409).json({ message: "A shift with that name already exists" });
    }
    serverError(res, error);
  }
};

export const deleteShiftController = async (req, res) => {
  try {
    const result = await deleteShift(req.params.id);
    if (result === null) return res.status(404).json({ message: "Shift not found" });
    const handled = sendResult(res, result);
    if (handled) return handled;
    res.status(204).send();
  } catch (error) {
    serverError(res, error);
  }
};
