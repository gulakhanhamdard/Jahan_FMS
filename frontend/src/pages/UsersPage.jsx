import { useEffect, useState } from "react";
import { api } from "../api/client";
import { useAuth } from "../auth/auth-context";
import PageHeader from "../components/PageHeader";
import Alert from "../components/Alert";
import Modal from "../components/Modal";
import ConfirmDialog from "../components/ConfirmDialog";
import DataTable from "../components/DataTable";
import { FormField, inputClass, errorInputClass } from "../components/FormField";
import { useToast } from "../hooks/useToast";
import { formatDate } from "../utils/format";
import { passwordLengthError } from "../utils/password";
import { PERMISSION_OPTIONS } from "../auth/permissions";

const ROLES = [
  { value: "ADMIN", label: "Administrator" },
  { value: "FINANCE", label: "Finance" },
  { value: "TEACHER", label: "Teacher" },
  { value: "STUDENT", label: "Student" },
];

const ROLE_BADGE = {
  ADMIN: { label: "Administrator", className: "bg-violet-50 text-violet-700" },
  FINANCE: { label: "Finance", className: "bg-teal-50 text-teal-700" },
  TEACHER: { label: "Teacher", className: "bg-sky-50 text-sky-700" },
  STUDENT: { label: "Student", className: "bg-amber-50 text-amber-700" },
};

const UsersPage = () => {
  const { user: currentUser } = useAuth();
  const toast = useToast();
  const [users, setUsers] = useState([]);
  const [selectedRoles, setSelectedRoles] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [savingId, setSavingId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [accessUser, setAccessUser] = useState(null);
  const [accessPermissions, setAccessPermissions] = useState([]);
  const [permissionsBusy, setPermissionsBusy] = useState(false);
  const [editing, setEditing] = useState(null);
  const [editValue, setEditValue] = useState({ name: "", email: "", password: "" });
  const [creating, setCreating] = useState(false);
  const [createValue, setCreateValue] = useState({
    name: "",
    email: "",
    password: "",
    role: "TEACHER",
  });
  const [createBusy, setCreateBusy] = useState(false);
  const [statusTarget, setStatusTarget] = useState(null);
  const [statusBusy, setStatusBusy] = useState(false);
  const [activeTab, setActiveTab] = useState("active");

  const syncRoles = (data) =>
    setSelectedRoles(Object.fromEntries(data.map((user) => [user.id, user.role])));

  const refresh = async () => {
    setLoading(true);
    setError("");
    try {
      const data = await api.get("/users");
      setUsers(data);
      syncRoles(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;

    api
      .get("/users")
      .then((data) => {
        if (!cancelled) {
          setUsers(data);
          syncRoles(data);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err.message);
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const handleRoleChange = async (userId, role) => {
    setSavingId(userId);
    try {
      await api.patch(`/users/${userId}/role`, { role });
      setSelectedRoles((prev) => ({ ...prev, [userId]: role }));
      toast.success("Role updated");
      await refresh();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSavingId(null);
    }
  };

  const openAccess = (targetUser) => {
    if (targetUser.role === "ADMIN") return;
    setAccessUser(targetUser);
    setAccessPermissions(targetUser.permissions ?? []);
  };

  const handlePermissionsUpdate = async (event) => {
    event.preventDefault();
    setPermissionsBusy(true);
    try {
      const updated = await api.patch(`/users/${accessUser.id}/permissions`, {
        permissions: accessPermissions,
      });
      setUsers((current) =>
        current.map((user) => (user.id === updated.id ? { ...user, ...updated } : user)),
      );
      setAccessUser(null);
      toast.success("Access updated");
    } catch (err) {
      toast.error(err.message);
    } finally {
      setPermissionsBusy(false);
    }
  };

  const openEdit = (targetUser) => {
    setEditing(targetUser);
    setEditValue({ name: targetUser.name, email: targetUser.email, password: "" });
  };

  const passwordError = editValue.password
    ? passwordLengthError(editValue.password)
    : "";

  const handleUpdate = async (event) => {
    event.preventDefault();
    if (!editValue.name.trim()) {
      toast.error("Name is required");
      return;
    }
    if (editValue.password && editValue.password.length < 12) {
      toast.error("New password must be at least 12 characters");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name: editValue.name.trim(),
        email: editValue.email.trim(),
      };
      if (editValue.password) {
        payload.password = editValue.password;
      }

      const updated = await api.patch(`/users/${editing.id}`, payload);
      setUsers((current) =>
        current.map((user) => (user.id === updated.id ? { ...user, ...updated } : user)),
      );
      setEditing(null);
      toast.success("User updated");
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const createPasswordError = createValue.password
    ? passwordLengthError(createValue.password)
    : "";

  const openCreate = () => {
    setCreateValue({ name: "", email: "", password: "", role: "TEACHER" });
    setCreating(true);
  };

  const handleCreate = async (event) => {
    event.preventDefault();
    if (!createValue.name.trim()) {
      toast.error("Name is required");
      return;
    }
    if (!createValue.email.trim()) {
      toast.error("Email is required");
      return;
    }
    if (!createValue.password || createValue.password.length < 12) {
      toast.error("Password must be at least 12 characters");
      return;
    }

    setCreateBusy(true);
    try {
      await api.post("/users/manage", {
        name: createValue.name.trim(),
        email: createValue.email.trim(),
        password: createValue.password,
        role: createValue.role,
      });
      toast.success("User created");
      setCreating(false);
      await refresh();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setCreateBusy(false);
    }
  };

  const handleStatusChange = async () => {
    setStatusBusy(true);
    try {
      const active = Boolean(statusTarget.deactivatedAt);
      await api.patch(`/users/${statusTarget.id}/status`, { active });
      toast.success(active ? "Account reactivated" : "Account deactivated");
      setStatusTarget(null);
      setActiveTab(active ? "active" : "deactivated");
      await refresh();
    } catch (err) {
      toast.error(err.message);
      setStatusTarget(null);
    } finally {
      setStatusBusy(false);
    }
  };

  const columns = [
    {
      key: "name",
      header: "User",
      sortable: true,
      render: (user) => (
        <div>
          <p className="font-medium text-slate-900">
            {user.name}
            {user.id === currentUser?.id && (
              <span className="ml-2 rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-semibold text-teal-700">
                You
              </span>
            )}
          </p>
          <p className="text-xs text-slate-500">{user.email}</p>
        </div>
      ),
    },
    {
      key: "role",
      header: "Role",
      sortable: true,
      render: (user) => (
        <span
          className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
            ROLE_BADGE[user.role]?.className || "bg-slate-100 text-slate-600"
          }`}
        >
          {ROLE_BADGE[user.role]?.label || user.role}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (user) => user.deactivatedAt ? "Deactivated" : "Active",
    },
    {
      key: "changeRole",
      header: "Change role",
      render: (user) => {
        const isSelf = user.id === currentUser?.id;
        return (
          <select
            value={selectedRoles[user.id] || user.role}
            onChange={(event) => handleRoleChange(user.id, event.target.value)}
            disabled={savingId === user.id || isSelf}
            aria-label={`Role for ${user.name}`}
            className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs text-slate-900 outline-none focus:border-teal-500 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {ROLES.map((role) => (
              <option key={role.value} value={role.value}>
                {role.label}
              </option>
            ))}
          </select>
        );
      },
    },
    {
      key: "permissions",
      header: "Extra access",
      render: (user) =>
        user.role === "ADMIN" ? (
          <span className="text-xs font-medium text-violet-700">All access</span>
        ) : (
          <button
            type="button"
            onClick={() => openAccess(user)}
            className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-teal-500 hover:text-teal-700"
          >
            Manage access
            <span className="ml-1 text-slate-500">
              ({(user.permissions ?? []).length})
            </span>
          </button>
        ),
    },
    {
      key: "createdAt",
      header: "Joined",
      align: "right",
      sortable: true,
      sortValue: (user) => (user.createdAt ? new Date(user.createdAt).getTime() : 0),
      render: (user) => (
        <span className="text-slate-500">{formatDate(user.createdAt)}</span>
      ),
    },
  ];

  const activeUsers = users.filter((user) => !user.deactivatedAt);
  const deactivatedUsers = users.filter((user) => Boolean(user.deactivatedAt));
  const visibleUsers = activeTab === "active" ? activeUsers : deactivatedUsers;

  return (
    <div>
      <PageHeader
        title="Users"
        description="Create accounts, choose a role, and grant extra access only when needed."
      />

      {error && (
        <div className="mb-4">
          <Alert type="error" message={error} />
        </div>
      )}

      <div
        role="tablist"
        aria-label="User account status"
        className="mb-4 inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-sm"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "active"}
          onClick={() => setActiveTab("active")}
          className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${
            activeTab === "active"
              ? "bg-teal-600 text-white"
              : "text-slate-600 hover:bg-slate-50"
          }`}
        >
          Active users
          <span
            className={`ml-2 rounded-full px-2 py-0.5 text-xs ${
              activeTab === "active"
                ? "bg-white/20 text-white"
                : "bg-slate-100 text-slate-600"
            }`}
          >
            {activeUsers.length}
          </span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "deactivated"}
          onClick={() => setActiveTab("deactivated")}
          className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${
            activeTab === "deactivated"
              ? "bg-slate-700 text-white"
              : "text-slate-600 hover:bg-slate-50"
          }`}
        >
          Deactivated
          <span
            className={`ml-2 rounded-full px-2 py-0.5 text-xs ${
              activeTab === "deactivated"
                ? "bg-white/20 text-white"
                : "bg-slate-100 text-slate-600"
            }`}
          >
            {deactivatedUsers.length}
          </span>
        </button>
      </div>

      <DataTable
        title={activeTab === "active" ? "Active users" : "Deactivated users"}
        count={visibleUsers.length}
        loading={loading}
        rows={visibleUsers}
        columns={columns}
        searchPlaceholder="Search users..."
        searchValue={(user) =>
          [user.name, user.email, ROLE_BADGE[user.role]?.label || user.role]
            .filter(Boolean)
            .join(" ")
        }
        filters={[
          {
            key: "role",
            label: "Filter by role",
            options: [
              { value: "", label: "All roles" },
              ...ROLES.map((role) => ({ value: role.value, label: role.label })),
            ],
            value: (user) => user.role,
          },
        ]}
        defaultSort={{ key: "createdAt", direction: "desc" }}
        addButton={{ label: "Add user", onClick: openCreate }}
        emptyMessage={
          activeTab === "active"
            ? "No active users found."
            : "No deactivated users. Accounts you deactivate will appear here."
        }
        rowActions={(user) => {
          const isSelf = user.id === currentUser?.id;
          const actions = [
            { label: "Edit", icon: "edit", onClick: () => openEdit(user) },
          ];
          if (!isSelf) {
            actions.push({
              label: user.deactivatedAt ? "Reactivate" : "Deactivate",
              icon: user.deactivatedAt ? "check" : "logout",
              tone: user.deactivatedAt ? undefined : "danger",
              onClick: () => setStatusTarget(user),
            });
          }
          return actions;
        }}
      />

      <Modal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title="Edit user"
        description={editing ? `${editing.name} · ${editing.role}` : undefined}
        footer={
          <>
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="user-edit-form"
              disabled={saving || Boolean(passwordError)}
              className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
            >
              {saving ? "Saving..." : "Save changes"}
            </button>
          </>
        }
      >
        <form id="user-edit-form" onSubmit={handleUpdate} className="space-y-3">
          <FormField label="Full name" htmlFor="user-edit-name">
            <input
              id="user-edit-name"
              type="text"
              value={editValue.name}
              onChange={(event) => setEditValue((current) => ({ ...current, name: event.target.value }))}
              placeholder="e.g. Muhd Addas"
              className={inputClass}
            />
          </FormField>
          <FormField
            label="Email address"
            htmlFor="user-edit-email"
            hint="Used to sign in"
          >
            <input
              id="user-edit-email"
              type="email"
              value={editValue.email}
              onChange={(event) => setEditValue((current) => ({ ...current, email: event.target.value }))}
              placeholder="e.g. admin@fms.com"
              className={inputClass}
            />
          </FormField>
          <FormField
            label="New password"
            htmlFor="user-edit-password"
            hint="Leave empty to keep the current password"
            error={passwordError}
          >
            <input
              id="user-edit-password"
              type="password"
              value={editValue.password}
              onChange={(event) => setEditValue((current) => ({ ...current, password: event.target.value }))}
              placeholder="At least 12 characters"
              className={passwordError ? errorInputClass : inputClass}
              aria-invalid={Boolean(passwordError)}
            />
          </FormField>
        </form>
      </Modal>

      <Modal
        open={Boolean(accessUser)}
        onClose={() => setAccessUser(null)}
        title="Manage access"
        description={
          accessUser
            ? `Choose any extra areas ${accessUser.name} can access. Their role access stays the same.`
            : undefined
        }
        footer={
          <>
            <button
              type="button"
              onClick={() => setAccessUser(null)}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="user-authorities-form"
              disabled={permissionsBusy}
              className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
            >
              {permissionsBusy ? "Saving..." : "Save access"}
            </button>
          </>
        }
      >
        <form
          id="user-authorities-form"
          onSubmit={handlePermissionsUpdate}
          className="space-y-3"
        >
          <p className="text-xs text-slate-500">
            Their role already provides the standard access. Add other areas here if needed.
            User and institute settings remain administrator-only.
          </p>
          {PERMISSION_OPTIONS.map((permission) => (
            <label
              key={permission.value}
              className="flex cursor-pointer items-start gap-3 rounded-lg border border-slate-200 p-3 transition hover:border-teal-300"
            >
              <input
                type="checkbox"
                checked={accessPermissions.includes(permission.value)}
                onChange={(event) =>
                  setAccessPermissions((current) =>
                    event.target.checked
                      ? [...current, permission.value]
                      : current.filter((value) => value !== permission.value),
                  )
                }
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
              />
              <span>
                <span className="block text-sm font-semibold text-slate-800">
                  {permission.label}
                </span>
                <span className="mt-0.5 block text-xs text-slate-500">
                  {permission.description}
                </span>
              </span>
            </label>
          ))}
        </form>
      </Modal>

      <Modal
        open={creating}
        onClose={() => setCreating(false)}
        title="Add user"
        description="Create a login account. Teachers created here can be assigned to classes."
        footer={
          <>
            <button
              type="button"
              onClick={() => setCreating(false)}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="user-create-form"
              disabled={createBusy || Boolean(createPasswordError)}
              className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
            >
              {createBusy ? "Creating..." : "Create user"}
            </button>
          </>
        }
      >
        <form id="user-create-form" onSubmit={handleCreate} className="space-y-3">
          <FormField label="Full name" htmlFor="user-create-name">
            <input
              id="user-create-name"
              type="text"
              value={createValue.name}
              onChange={(event) =>
                setCreateValue((current) => ({ ...current, name: event.target.value }))
              }
              placeholder="e.g. Said Ahmad"
              className={inputClass}
            />
          </FormField>
          <FormField label="Email address" htmlFor="user-create-email" hint="Used to sign in">
            <input
              id="user-create-email"
              type="email"
              value={createValue.email}
              onChange={(event) =>
                setCreateValue((current) => ({ ...current, email: event.target.value }))
              }
              placeholder="e.g. said@fms.com"
              className={inputClass}
            />
          </FormField>
          <FormField
            label="Password"
            htmlFor="user-create-password"
            hint="At least 12 characters"
            error={createPasswordError}
          >
            <input
              id="user-create-password"
              type="password"
              value={createValue.password}
              onChange={(event) =>
                setCreateValue((current) => ({ ...current, password: event.target.value }))
              }
              placeholder="At least 12 characters"
              className={createPasswordError ? errorInputClass : inputClass}
              aria-invalid={Boolean(createPasswordError)}
            />
          </FormField>
          <FormField label="Role" htmlFor="user-create-role">
            <select
              id="user-create-role"
              value={createValue.role}
              onChange={(event) =>
                setCreateValue((current) => ({ ...current, role: event.target.value }))
              }
              className={inputClass}
            >
              {ROLES.map((role) => (
                <option key={role.value} value={role.value}>
                  {role.label}
                </option>
              ))}
            </select>
          </FormField>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(statusTarget)}
        title={statusTarget?.deactivatedAt ? "Reactivate account" : "Deactivate account"}
        confirmLabel={statusTarget?.deactivatedAt ? "Reactivate" : "Deactivate"}
        tone={statusTarget?.deactivatedAt ? "default" : "danger"}
        message={statusTarget?.deactivatedAt
          ? `Allow ${statusTarget.name} to sign in again?`
          : `Remove sign-in access for ${statusTarget?.name}? Their institute records and attribution are preserved.`}
        busy={statusBusy}
        onConfirm={handleStatusChange}
        onCancel={() => setStatusTarget(null)}
      />
    </div>
  );
};

export default UsersPage;
