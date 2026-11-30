import MfaSettings from "../components/MfaSettings";
import { useAuth } from "../auth/auth-context";

const MfaSetupPage = () => {
  const { user } = useAuth();

  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center gap-6 bg-slate-50 px-5 py-12">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-teal-700">
          Account security
        </p>
        <h1 className="mt-2 text-3xl font-bold text-slate-900">
          Secure your account
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          {user?.name ? `${user.name}, your` : "Your"} role requires two-factor authentication.
          Add an authenticator app now to continue working with fees and payroll.
        </p>
      </div>
      <MfaSettings />
    </main>
  );
};

export default MfaSetupPage;
