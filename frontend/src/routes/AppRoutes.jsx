import { lazy, Suspense } from "react";
import { BrowserRouter, Routes, Route, Link, Navigate, useLocation } from "react-router-dom";
import { AuthProvider } from "../auth/AuthContext";
import { ThemeProvider } from "../theme/ThemeProvider";
import ProtectedRoute from "../auth/ProtectedRoute";
import AdminRoute from "../auth/AdminRoute";
import RoleRoute from "../auth/RoleRoute";
import Layout from "../components/Layout";
import { ToastProvider } from "../components/ToastProvider";
import { useAuth } from "../auth/auth-context";
import { PERMISSIONS } from "../auth/permissions";

const Login = lazy(() => import("../pages/Login"));
const Dashboard = lazy(() => import("../pages/Dashboard"));
const StudentPortal = lazy(() => import("../pages/StudentPortal"));
const ExpensesPage = lazy(() => import("../pages/ExpensesPage"));
const ReportsPage = lazy(() => import("../pages/ReportsPage"));
const UsersPage = lazy(() => import("../pages/UsersPage"));
const ClassesPage = lazy(() => import("../pages/ClassesPage"));
const AcademicSetupPage = lazy(() => import("../pages/AcademicSetupPage"));
const StudentsPage = lazy(() => import("../pages/StudentsPage"));
const AttendancePage = lazy(() => import("../pages/AttendancePage"));
const FeeTypesPage = lazy(() => import("../pages/FeeTypesPage"));
const FeePlansPage = lazy(() => import("../pages/FeePlansPage"));
const ReceiptsPage = lazy(() => import("../pages/ReceiptsPage"));
const RefundsPage = lazy(() => import("../pages/RefundsPage"));
const StaffPage = lazy(() => import("../pages/StaffPage"));
const SalariesPage = lazy(() => import("../pages/SalariesPage"));
const InstituteReportsPage = lazy(() => import("../pages/InstituteReportsPage"));
const SettingsPage = lazy(() => import("../pages/SettingsPage"));
const MfaSetupPage = lazy(() => import("../pages/MfaSetupPage"));

const NotFound = () => (
  <div className="flex min-h-screen flex-col items-center justify-center bg-slate-100">
    <div className="text-center">
      <p className="text-5xl font-black text-slate-300">404</p>
      <h1 className="mt-4 text-xl font-bold text-slate-900">Page not found</h1>
      <Link
        to="/"
        className="mt-6 inline-block rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700"
      >
        Back to dashboard
      </Link>
    </div>
  </div>
);

const PageLoading = () => (
  <div
    role="status"
    aria-label="Loading page"
    className="flex min-h-[50vh] items-center justify-center text-sm text-muted"
  >
    Loading page…
  </div>
);

const MfaSetupGate = ({ children }) => {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <PageLoading />;
  if (
    user?.mfaSetupRequired &&
    !["/settings", "/mfa-setup"].includes(location.pathname)
  ) {
    return <Navigate to="/mfa-setup" replace />;
  }
  return children;
};

const AppRoutes = () => {
  const financeRoles = ["ADMIN", "FINANCE"];
  const staffRoles = ["ADMIN", "FINANCE", "TEACHER"];

  return (
    <BrowserRouter>
      <ThemeProvider>
        <AuthProvider>
          <ToastProvider>
            <Suspense fallback={<PageLoading />}>
              <Routes>
                <Route path="/login" element={<Login />} />
                <Route path="/mfa-setup" element={<MfaSetupPage />} />

                <Route
                  element={
                    <ProtectedRoute>
                      <MfaSetupGate>
                        <Layout />
                      </MfaSetupGate>
                    </ProtectedRoute>
                  }
                >
                  <Route index element={<Dashboard />} />
                  <Route
                    path="/portal"
                    element={
                      <RoleRoute roles={["STUDENT"]}>
                        <StudentPortal />
                      </RoleRoute>
                    }
                  />
                  <Route
                    path="/reports"
                    element={
                      <RoleRoute roles={financeRoles} permission={PERMISSIONS.REPORTS}>
                        <ReportsPage />
                      </RoleRoute>
                    }
                  />
                  <Route
                    path="/reports/institute"
                    element={
                      <RoleRoute roles={financeRoles} permission={PERMISSIONS.REPORTS}>
                        <InstituteReportsPage />
                      </RoleRoute>
                    }
                  />
                  <Route
                    path="/classes"
                    element={
                      <RoleRoute roles={staffRoles} permission={PERMISSIONS.CLASSES}>
                        <ClassesPage />
                      </RoleRoute>
                    }
                  />
                  <Route
                    path="/academic"
                    element={
                      <RoleRoute roles={staffRoles} permission={PERMISSIONS.ACADEMIC}>
                        <AcademicSetupPage />
                      </RoleRoute>
                    }
                  />
                  <Route
                    path="/students"
                    element={
                      <RoleRoute roles={staffRoles} permission={PERMISSIONS.STUDENTS}>
                        <StudentsPage />
                      </RoleRoute>
                    }
                  />
                  <Route
                    path="/attendance"
                    element={
                      <RoleRoute
                        roles={["ADMIN", "TEACHER"]}
                        permission={PERMISSIONS.ATTENDANCE}
                      >
                        <AttendancePage />
                      </RoleRoute>
                    }
                  />
                  <Route path="/fee-types" element={<Navigate to="/fees/settings" replace />} />
                  <Route path="/fee-plans" element={<Navigate to="/fees" replace />} />
                  <Route
                    path="/fees/settings"
                    element={
                      <RoleRoute roles={financeRoles} permission={PERMISSIONS.FINANCE}>
                        <FeeTypesPage />
                      </RoleRoute>
                    }
                  />
                  <Route
                    path="/fees"
                    element={
                      <RoleRoute roles={financeRoles} permission={PERMISSIONS.FINANCE}>
                        <FeePlansPage />
                      </RoleRoute>
                    }
                  />
                  <Route
                    path="/receipts"
                    element={
                      <RoleRoute roles={financeRoles} permission={PERMISSIONS.FINANCE}>
                        <ReceiptsPage />
                      </RoleRoute>
                    }
                  />
                  <Route
                    path="/refunds"
                    element={
                      <RoleRoute roles={financeRoles} permission={PERMISSIONS.FINANCE}>
                        <RefundsPage />
                      </RoleRoute>
                    }
                  />
                  <Route
                    path="/staff"
                    element={
                      <RoleRoute roles={financeRoles} permission={PERMISSIONS.STAFF}>
                        <StaffPage />
                      </RoleRoute>
                    }
                  />
                  <Route
                    path="/salaries"
                    element={
                      <RoleRoute roles={financeRoles} permission={PERMISSIONS.FINANCE}>
                        <SalariesPage />
                      </RoleRoute>
                    }
                  />
                  <Route
                    path="/expenses"
                    element={
                      <RoleRoute roles={financeRoles} permission={PERMISSIONS.FINANCE}>
                        <ExpensesPage />
                      </RoleRoute>
                    }
                  />
                  <Route
                    path="/users"
                    element={
                      <AdminRoute>
                        <UsersPage />
                      </AdminRoute>
                    }
                  />
                  <Route path="/settings" element={<SettingsPage />} />
                </Route>

                <Route path="*" element={<NotFound />} />
              </Routes>
            </Suspense>
          </ToastProvider>
        </AuthProvider>
      </ThemeProvider>
    </BrowserRouter>
  );
};

export default AppRoutes;
