import {
  getAllStudents,
  getStudentById,
  createStudent,
  updateStudent,
  deleteStudent,
  linkStudentAccount,
  unlinkStudentAccount,
  getStudentPortal,
  hasAdmissionNumber,
} from "../services/student.service";
import { businessErrorToResponse } from "../utils/errors";
import { Prisma } from "../../generated/prisma/client";
import { paginationFor } from "../utils/pagination";

export const getStudents = async (req, res) => {
  try {
    const students = await getAllStudents(
      req.user.id,
      req.user.role,
      {
        status: req.query.status,
        classId: req.query.classId,
        batchId: req.query.batchId,
      },
      paginationFor(req.query),
    );
    res.status(200).json(students);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Something went wrong on the server" });
  }
};

export const checkAdmissionNumber = async (req, res) => {
  const admissionNo = typeof req.query.admissionNo === "string"
    ? req.query.admissionNo.trim()
    : "";

  if (!admissionNo) {
    return res.status(400).json({ message: "Enter an admission number to check" });
  }

  try {
    const exists = await hasAdmissionNumber(req.user.id, admissionNo);
    res.status(200).json({ exists });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Could not check the admission number. Please try again." });
  }
};

export const getStudent = async (req, res) => {
  try {
    const student = await getStudentById(req.user.id, req.params.id, req.user.role);
    if (!student) {
      return res.status(404).json({ message: "Student not found" });
    }
    res.status(200).json(student);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Something went wrong on the server" });
  }
};

export const createStudentController = async (req, res) => {
  try {
    const student = await createStudent(req.user.id, req.body);
    if (student?.error) {
      const mapped = businessErrorToResponse(student.error);
      return res.status(mapped.status).json({ message: mapped.message });
    }
    res.status(201).json(student);
  } catch (error) {
    console.error(error);
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return res.status(409).json({
        message: "This admission number is already used by another student. Each student must have a unique ID.",
      });
    }
    res.status(500).json({ message: "Something went wrong on the server" });
  }
};

export const updateStudentController = async (req, res) => {
  try {
    const student = await updateStudent(req.user.id, req.user.role, req.params.id, req.body);
    if (student?.error) {
      const mapped = businessErrorToResponse(student.error);
      return res.status(mapped.status).json({ message: mapped.message });
    }
    if (!student) {
      return res.status(404).json({ message: "Student not found" });
    }
    res.status(200).json(student);
  } catch (error) {
    console.error(error);
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return res.status(409).json({
        message: "This admission number is already used by another student. Each student must have a unique ID.",
      });
    }
    res.status(500).json({ message: "Something went wrong on the server" });
  }
};

export const deleteStudentController = async (req, res) => {
  try {
    const result = await deleteStudent(req.user.id, req.user.role, req.params.id);
    if (result?.error) {
      const mapped = businessErrorToResponse(result.error);
      return res.status(mapped.status).json({ message: mapped.message });
    }
    if (!result) {
      return res.status(404).json({ message: "Student not found" });
    }
    res.status(204).send();
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Something went wrong on the server" });
  }
};

export const getMyPortalController = async (req, res) => {
  try {
    const portal = await getStudentPortal(req.user.id);
    if (!portal) {
      return res.status(404).json({ message: "No student profile linked to this account" });
    }
    res.status(200).json(portal);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Something went wrong on the server" });
  }
};

export const linkStudentAccountController = async (req, res) => {
  try {
    const result = await linkStudentAccount(req.user.id, req.user.role, req.params.id, req.body);
    if (result.error) {
      const mapped = businessErrorToResponse(result.error);
      return res.status(mapped.status).json({ message: mapped.message });
    }
    res.status(201).json(result);
  } catch (error) {
    console.error(error);
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return res.status(409).json({ message: "Email already exists" });
    }
    res.status(500).json({ message: "Something went wrong on the server" });
  }
};

export const unlinkStudentAccountController = async (req, res) => {
  try {
    const result = await unlinkStudentAccount(req.user.id, req.user.role, req.params.id);
    if (result.error) {
      const mapped = businessErrorToResponse(result.error);
      return res.status(mapped.status).json({ message: mapped.message });
    }
    res.status(204).send();
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Something went wrong on the server" });
  }
};