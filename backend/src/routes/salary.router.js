import { syncMutation } from "../middleware/sync.middleware";
import express from "express";
import { authenticateUser } from "../middleware/auth.middleware";
import { authorizeRoleOrPermission } from "../middleware/role.middleware";
import { ROLES } from "../constants/roles";
import { PERMISSIONS } from "../constants/permissions";
import {
  validatePayrollRun,
  validateSalaryPayment,
  validateSalaryPaymentUpdate,
  validateStaffSalary,
  validateStaffSalaryUpdate,
} from "../middleware/staff.validation";
import {
  createSalaryPaymentController,
  createSalaryRateController,
  deleteSalaryPaymentController,
  deleteSalaryRateController,
  getPayrollSummaryController,
  getSalaryPaymentsController,
  getSalaryRatesController,
  generatePayrollRunController,
  updateSalaryPaymentController,
  updateSalaryRateController,
} from "../controllers/salary.controller";

const router = express.Router();

router.use(
  authenticateUser,
  authorizeRoleOrPermission(PERMISSIONS.FINANCE, ROLES.ADMIN, ROLES.FINANCE),
);

router.get("/rates", getSalaryRatesController);
router.post("/rates", validateStaffSalary, syncMutation(createSalaryRateController));
router.patch("/rates/:id", validateStaffSalaryUpdate, syncMutation(updateSalaryRateController));
router.delete("/rates/:id", syncMutation(deleteSalaryRateController));

router.get("/payroll", validatePayrollRun, getPayrollSummaryController);
router.post("/payroll/generate", validatePayrollRun, syncMutation(generatePayrollRunController));

router.get("/payments", getSalaryPaymentsController);
router.post("/payments", validateSalaryPayment, syncMutation(createSalaryPaymentController));
router.patch("/payments/:id", validateSalaryPaymentUpdate, syncMutation(updateSalaryPaymentController));
router.delete("/payments/:id", syncMutation(deleteSalaryPaymentController));

export const salaryPaymentRouter = express.Router();
salaryPaymentRouter.use(
  authenticateUser,
  authorizeRoleOrPermission(PERMISSIONS.FINANCE, ROLES.ADMIN, ROLES.FINANCE),
);
salaryPaymentRouter.get("/", getSalaryPaymentsController);
salaryPaymentRouter.post("/", validateSalaryPayment, syncMutation(createSalaryPaymentController));
salaryPaymentRouter.patch("/:id", validateSalaryPaymentUpdate, syncMutation(updateSalaryPaymentController));
salaryPaymentRouter.delete("/:id", syncMutation(deleteSalaryPaymentController));

export default router;
