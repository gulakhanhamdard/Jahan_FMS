import { useState } from "react";
import { api } from "../api/client";
import { useAuth } from "../auth/auth-context";
import Alert from "./Alert";

const fieldClass =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-100";

const MfaSettings = () => {
  const { user, logout } = useAuth();
  const [enrollment, setEnrollment] = useState(null);
  const [recoveryCodes, setRecoveryCodes] = useState(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const run = async (path) => {
    setBusy(true);
    setError("");
    try {
      return await api.post(path, { code });
    } catch (caught) {
      setError(caught.message || "The request could not be completed");
      return null;
    } finally {
      setBusy(false);
    }
  };

  const start = async () => {
    const data = await api.post("/users/mfa/setup", {}).catch((caught) => {
      setError(caught.message);
      return null;
    });
    if (data) {
      setEnrollment(data);
      setCode("");
    }
  };

  const enable = async () => {
    const data = await run("/users/mfa/enable");
    if (data) {
      setEnrollment(null);
      setCode("");
      setRecoveryCodes(data.recoveryCodes);
    }
  };

  const disable = async () => {
    const data = await run("/users/mfa/disable");
    if (data) {
      setCode("");
      setRecoveryCodes(null);
      await logout();
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="text-sm font-semibold text-slate-900">Two-factor authentication</h2>
      <p className="mt-1 text-sm text-slate-500">
        Protect fee and payroll access with a one-time code from an authenticator app.
      </p>

      {user?.mfaSetupRequired && (
        <div className="mt-4">
          <Alert
            type="warning"
            message="Your role requires two-factor authentication before you can continue with financial work."
          />
        </div>
      )}

      {error && <div className="mt-4"><Alert type="error" message={error} /></div>}

      {recoveryCodes ? (
        <div className="mt-4 space-y-3">
          <Alert
            type="info"
            message="Save these recovery codes now. They are shown only once and each works a single time."
          />
          <div className="grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-3 font-mono text-sm tracking-wider">
            {recoveryCodes.map((recovery) => (
              <span key={recovery}>{recovery}</span>
            ))}
          </div>
          <button
            type="button"
            onClick={() => void logout()}
            className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700"
          >
            I have saved them — sign in again
          </button>
        </div>
      ) : user?.mfaEnabled ? (
        <div className="mt-4 space-y-3">
          <p className="text-sm font-medium text-teal-700">Two-factor authentication is active.</p>
          <input
            aria-label="Current verification code or recovery code"
            value={code}
            onChange={(event) => setCode(event.target.value)}
            placeholder="Current code or recovery code"
            className={fieldClass}
          />
          <button
            type="button"
            disabled={busy || !code.trim()}
            onClick={() => void disable()}
            className="rounded-lg border border-red-300 px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-60"
          >
            Turn off two-factor authentication
          </button>
        </div>
      ) : enrollment ? (
        <div className="mt-4 space-y-3">
          <Alert
            type="info"
            message="Add this secret to your authenticator app, then enter the six-digit code it shows."
          />
          <p className="break-all rounded-lg bg-slate-50 p-3 font-mono text-sm">{enrollment.secret}</p>
          <p className="break-all text-xs text-slate-500">{enrollment.otpauth}</p>
          <input
            aria-label="Verification code"
            value={code}
            onChange={(event) => setCode(event.target.value)}
            placeholder="Six-digit code"
            className={fieldClass}
          />
          <button
            type="button"
            disabled={busy || !code.trim()}
            onClick={() => void enable()}
            className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
          >
            Enable two-factor authentication
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => void start()}
          className="mt-4 rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700"
        >
          Set up two-factor authentication
        </button>
      )}
    </div>
  );
};

export default MfaSettings;
