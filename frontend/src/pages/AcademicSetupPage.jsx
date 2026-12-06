import { useEffect, useState } from "react";
import { api } from "../api/client";
import { showMutationFeedback } from "../api/mutationFeedback";
import { useAuth } from "../auth/auth-context";
import PageHeader from "../components/PageHeader";
import Alert from "../components/Alert";
import Modal from "../components/Modal";
import ConfirmDialog from "../components/ConfirmDialog";
import DataTable from "../components/DataTable";
import { FormField, inputClass } from "../components/FormField";
import { useToast } from "../hooks/useToast";
import { PERMISSIONS } from "../auth/permissions";

const emptyBatch = { name: "", code: "", startDate: "", endDate: "", archived: false };
const emptyShift = { name: "", startTime: "", endTime: "", archived: false };

const dateOnly = (value) => (value ? String(value).slice(0, 10) : "");
const timeOnly = (value) => (value ? String(value).slice(0, 5) : "");

const ViewToggle = ({ value, onChange, activeCount, archivedCount }) => (
  <div className="inline-flex rounded-lg border border-slate-300 bg-white p-1">
    {[
      { id: "active", label: `Active (${activeCount})` },
      { id: "archived", label: `Archived (${archivedCount})` },
    ].map((item) => (
      <button
        key={item.id}
        type="button"
        aria-pressed={value === item.id}
        onClick={() => onChange(item.id)}
        className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${
          value === item.id
            ? "bg-teal-600 text-white"
            : "text-slate-600 hover:bg-slate-50"
        }`}
      >
        {item.label}
      </button>
    ))}
  </div>
);

const BatchFields = ({ value, onChange, idPrefix }) => (
  <div className="grid gap-3 sm:grid-cols-2">
    <FormField label="Batch name" htmlFor={`${idPrefix}-name`} hint="e.g. Winter 2027 or Spring 2027">
      <input
        id={`${idPrefix}-name`}
        type="text"
        value={value.name}
        onChange={(event) => onChange({ ...value, name: event.target.value })}
        placeholder="e.g. Winter 2027"
        className={inputClass}
      />
    </FormField>
    <FormField label="Code" htmlFor={`${idPrefix}-code`} hint="Optional short code, e.g. W27">
      <input
        id={`${idPrefix}-code`}
        type="text"
        value={value.code}
        onChange={(event) => onChange({ ...value, code: event.target.value })}
        placeholder="e.g. W27"
        className={inputClass}
      />
    </FormField>
    <FormField label="Start date" htmlFor={`${idPrefix}-start`} hint="Optional">
      <input
        id={`${idPrefix}-start`}
        type="date"
        value={value.startDate}
        onChange={(event) => onChange({ ...value, startDate: event.target.value })}
        className={inputClass}
      />
    </FormField>
    <FormField label="End date" htmlFor={`${idPrefix}-end`} hint="Optional">
      <input
        id={`${idPrefix}-end`}
        type="date"
        value={value.endDate}
        onChange={(event) => onChange({ ...value, endDate: event.target.value })}
        className={inputClass}
      />
    </FormField>
    <label className="flex items-center gap-2 text-sm text-slate-700 sm:col-span-2">
      <input
        type="checkbox"
        checked={value.archived}
        onChange={(event) => onChange({ ...value, archived: event.target.checked })}
        className="h-4 w-4 rounded border-slate-300"
      />
      Archived (hidden from new classes and students)
    </label>
  </div>
);

const ShiftFields = ({ value, onChange, idPrefix }) => (
  <div className="grid gap-3 sm:grid-cols-2">
    <FormField label="Shift name" htmlFor={`${idPrefix}-name`} hint="e.g. Morning, Afternoon, Evening">
      <input
        id={`${idPrefix}-name`}
        type="text"
        value={value.name}
        onChange={(event) => onChange({ ...value, name: event.target.value })}
        placeholder="e.g. Morning"
        className={inputClass}
      />
    </FormField>
    <div className="hidden sm:block" />
    <FormField label="Start time" htmlFor={`${idPrefix}-start`} hint="Optional">
      <input
        id={`${idPrefix}-start`}
        type="time"
        value={value.startTime}
        onChange={(event) => onChange({ ...value, startTime: event.target.value })}
        className={inputClass}
      />
    </FormField>
    <FormField label="End time" htmlFor={`${idPrefix}-end`} hint="Optional">
      <input
        id={`${idPrefix}-end`}
        type="time"
        value={value.endTime}
        onChange={(event) => onChange({ ...value, endTime: event.target.value })}
        className={inputClass}
      />
    </FormField>
    <label className="flex items-center gap-2 text-sm text-slate-700 sm:col-span-2">
      <input
        type="checkbox"
        checked={value.archived}
        onChange={(event) => onChange({ ...value, archived: event.target.checked })}
        className="h-4 w-4 rounded border-slate-300"
      />
      Archived (hidden from new classes)
    </label>
  </div>
);

const batchPayload = (value) => ({
  name: value.name.trim(),
  code: value.code.trim() || null,
  startDate: value.startDate || null,
  endDate: value.endDate || null,
});
const shiftPayload = (value) => ({
  name: value.name.trim(),
  startTime: value.startTime || null,
  endTime: value.endTime || null,
});

const AcademicSetupPage = () => {
  const { isAdmin, isFinance, hasPermission } = useAuth();
  const canManage = isAdmin || isFinance || hasPermission(PERMISSIONS.ACADEMIC);
  const toast = useToast();

  const [batches, setBatches] = useState([]);
  const [shifts, setShifts] = useState([]);
  const [batchView, setBatchView] = useState("active");
  const [shiftView, setShiftView] = useState("active");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const [creatingBatch, setCreatingBatch] = useState(false);
  const [batchDraft, setBatchDraft] = useState(emptyBatch);
  const [editingBatch, setEditingBatch] = useState(null);
  const [batchValue, setBatchValue] = useState(emptyBatch);
  const [deletingBatch, setDeletingBatch] = useState(null);

  const [creatingShift, setCreatingShift] = useState(false);
  const [shiftDraft, setShiftDraft] = useState(emptyShift);
  const [editingShift, setEditingShift] = useState(null);
  const [shiftValue, setShiftValue] = useState(emptyShift);
  const [deletingShift, setDeletingShift] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const refresh = async () => {
    const [batchData, shiftData] = await Promise.all([
      api.get("/academic/batches?includeArchived=true"),
      api.get("/academic/shifts?includeArchived=true"),
    ]);
    setBatches(batchData);
    setShifts(shiftData);
  };

  useEffect(() => {
    let cancelled = false;

    Promise.all([
      api.get("/academic/batches?includeArchived=true"),
      api.get("/academic/shifts?includeArchived=true"),
    ])
      .then(([batchData, shiftData]) => {
        if (!cancelled) {
          setBatches(batchData);
          setShifts(shiftData);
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

  const handleBatchCreate = async (event) => {
    event.preventDefault();
    if (!batchDraft.name.trim()) {
      setError("Batch name is required");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const result = await api.post("/academic/batches", batchPayload(batchDraft));
      setCreatingBatch(false);
      setBatchDraft(emptyBatch);
      const synced = showMutationFeedback(toast, result, "Batch created");
      if (!synced) return;
      await refresh();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const openBatchEdit = (batch) => {
    setEditingBatch(batch);
    setBatchValue({
      name: batch.name,
      code: batch.code ?? "",
      startDate: dateOnly(batch.startDate),
      endDate: dateOnly(batch.endDate),
      archived: Boolean(batch.archived),
    });
  };

  const handleBatchUpdate = async (event) => {
    event.preventDefault();
    if (!batchValue.name.trim()) {
      toast.error("Batch name is required");
      return;
    }
    setSubmitting(true);
    try {
      const result = await api.patch(`/academic/batches/${editingBatch.id}`, {
        ...batchPayload(batchValue),
        archived: batchValue.archived,
      });
      setEditingBatch(null);
      const synced = showMutationFeedback(toast, result, "Batch updated");
      if (!synced) return;
      await refresh();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleBatchDelete = async () => {
    setDeleteBusy(true);
    try {
      const result = await api.delete(`/academic/batches/${deletingBatch.id}`);
      const synced = showMutationFeedback(toast, result, `"${deletingBatch.name}" deleted`);
      setDeletingBatch(null);
      if (!synced) return;
      await refresh();
    } catch (err) {
      toast.error(err.message);
      setDeletingBatch(null);
    } finally {
      setDeleteBusy(false);
    }
  };

  const toggleBatchArchived = async (batch) => {
    try {
      const result = await api.patch(`/academic/batches/${batch.id}`, {
        archived: !batch.archived,
      });
      const synced = showMutationFeedback(
        toast,
        result,
        batch.archived ? `"${batch.name}" restored` : `"${batch.name}" archived`,
      );
      if (!synced) return;
      await refresh();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleShiftCreate = async (event) => {
    event.preventDefault();
    if (!shiftDraft.name.trim()) {
      setError("Shift name is required");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const result = await api.post("/academic/shifts", shiftPayload(shiftDraft));
      setCreatingShift(false);
      setShiftDraft(emptyShift);
      const synced = showMutationFeedback(toast, result, "Shift created");
      if (!synced) return;
      await refresh();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const openShiftEdit = (shift) => {
    setEditingShift(shift);
    setShiftValue({
      name: shift.name,
      startTime: timeOnly(shift.startTime),
      endTime: timeOnly(shift.endTime),
      archived: Boolean(shift.archived),
    });
  };

  const handleShiftUpdate = async (event) => {
    event.preventDefault();
    if (!shiftValue.name.trim()) {
      toast.error("Shift name is required");
      return;
    }
    setSubmitting(true);
    try {
      const result = await api.patch(`/academic/shifts/${editingShift.id}`, {
        ...shiftPayload(shiftValue),
        archived: shiftValue.archived,
      });
      setEditingShift(null);
      const synced = showMutationFeedback(toast, result, "Shift updated");
      if (!synced) return;
      await refresh();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleShiftDelete = async () => {
    setDeleteBusy(true);
    try {
      const result = await api.delete(`/academic/shifts/${deletingShift.id}`);
      const synced = showMutationFeedback(toast, result, `"${deletingShift.name}" deleted`);
      setDeletingShift(null);
      if (!synced) return;
      await refresh();
    } catch (err) {
      toast.error(err.message);
      setDeletingShift(null);
    } finally {
      setDeleteBusy(false);
    }
  };

  const toggleShiftArchived = async (shift) => {
    try {
      const result = await api.patch(`/academic/shifts/${shift.id}`, {
        archived: !shift.archived,
      });
      const synced = showMutationFeedback(
        toast,
        result,
        shift.archived ? `"${shift.name}" restored` : `"${shift.name}" archived`,
      );
      if (!synced) return;
      await refresh();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const batchColumns = [
    {
      key: "name",
      header: "Batch",
      sortable: true,
      render: (batch) => (
        <div className="flex items-center gap-2">
          <span className="font-medium text-slate-900">{batch.name}</span>
          {batch.code ? (
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-600">
              {batch.code}
            </span>
          ) : null}
          {batch.archived ? (
            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-700">
              Archived
            </span>
          ) : null}
        </div>
      ),
    },
    {
      key: "period",
      header: "Dates",
      sortable: false,
      render: (batch) =>
        batch.startDate || batch.endDate ? (
          <span className="text-slate-600">
            {dateOnly(batch.startDate) || "—"} → {dateOnly(batch.endDate) || "—"}
          </span>
        ) : (
          <span className="text-slate-400">Not set</span>
        ),
    },
    {
      key: "classes",
      header: "Classes",
      align: "right",
      sortable: true,
      sortValue: (batch) => batch.classCount,
      render: (batch) => <span className="text-slate-700">{batch.classCount}</span>,
    },
    {
      key: "students",
      header: "Students",
      align: "right",
      sortable: true,
      sortValue: (batch) => batch.studentCount,
      render: (batch) => <span className="text-slate-700">{batch.studentCount}</span>,
    },
  ];

  const shiftColumns = [
    {
      key: "name",
      header: "Shift",
      sortable: true,
      render: (shift) => (
        <div className="flex items-center gap-2">
          <span className="font-medium text-slate-900">{shift.name}</span>
          {shift.archived ? (
            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-700">
              Archived
            </span>
          ) : null}
        </div>
      ),
    },
    {
      key: "time",
      header: "Time band",
      sortable: false,
      render: (shift) =>
        shift.startTime || shift.endTime ? (
          <span className="text-slate-600">
            {timeOnly(shift.startTime) || "—"} → {timeOnly(shift.endTime) || "—"}
          </span>
        ) : (
          <span className="text-slate-400">Not set</span>
        ),
    },
    {
      key: "classes",
      header: "Classes",
      align: "right",
      sortable: true,
      sortValue: (shift) => shift.classCount,
      render: (shift) => <span className="text-slate-700">{shift.classCount}</span>,
    },
  ];

  const activeBatches = batches.filter((batch) => !batch.archived);
  const archivedBatches = batches.filter((batch) => batch.archived);
  const visibleBatches = batchView === "archived" ? archivedBatches : activeBatches;
  const activeShifts = shifts.filter((shift) => !shift.archived);
  const archivedShifts = shifts.filter((shift) => shift.archived);
  const visibleShifts = shiftView === "archived" ? archivedShifts : activeShifts;

  return (
    <div className="space-y-8">
      <PageHeader
        title="Academic Setup"
        description="Define the intakes (batches) and class shifts used across the institute."
      />

      {error && (
        <Alert type="error" message={error} />
      )}

      <DataTable
        title="Batches"
        count={visibleBatches.length}
        loading={loading}
        rows={visibleBatches}
        columns={batchColumns}
        searchPlaceholder="Search batches..."
        searchKeys={["name", "code"]}
        toolbar={
          <ViewToggle
            value={batchView}
            onChange={setBatchView}
            activeCount={activeBatches.length}
            archivedCount={archivedBatches.length}
          />
        }
        addButton={
          canManage ? { label: "Add batch", onClick: () => { setBatchDraft(emptyBatch); setCreatingBatch(true); } } : undefined
        }
        emptyMessage={
          batchView === "archived"
            ? "No archived batches."
            : batches.length > 0
              ? "All batches are archived. Restore one or add a new batch."
              : "No batches yet. Add Winter and Spring to start grouping students."
        }
        rowActions={(batch) =>
          canManage
            ? [
                { label: "Edit", icon: "edit", onClick: () => openBatchEdit(batch) },
                {
                  label: batch.archived ? "Restore" : "Archive",
                  icon: batch.archived ? "check" : "eyeOff",
                  onClick: () => toggleBatchArchived(batch),
                },
                {
                  label: "Delete",
                  icon: "trash",
                  tone: "danger",
                  onClick: () => setDeletingBatch(batch),
                },
              ]
            : []
        }
      />

      <DataTable
        title="Shifts"
        count={visibleShifts.length}
        loading={loading}
        rows={visibleShifts}
        columns={shiftColumns}
        searchPlaceholder="Search shifts..."
        searchKeys={["name"]}
        toolbar={
          <ViewToggle
            value={shiftView}
            onChange={setShiftView}
            activeCount={activeShifts.length}
            archivedCount={archivedShifts.length}
          />
        }
        addButton={
          canManage ? { label: "Add shift", onClick: () => { setShiftDraft(emptyShift); setCreatingShift(true); } } : undefined
        }
        emptyMessage={
          shiftView === "archived"
            ? "No archived shifts."
            : shifts.length > 0
              ? "All shifts are archived. Restore one or add a new shift."
              : "No shifts yet."
        }
        rowActions={(shift) =>
          canManage
            ? [
                { label: "Edit", icon: "edit", onClick: () => openShiftEdit(shift) },
                {
                  label: shift.archived ? "Restore" : "Archive",
                  icon: shift.archived ? "check" : "eyeOff",
                  onClick: () => toggleShiftArchived(shift),
                },
                {
                  label: "Delete",
                  icon: "trash",
                  tone: "danger",
                  onClick: () => setDeletingShift(shift),
                },
              ]
            : []
        }
      />

      <Modal
        open={creatingBatch}
        onClose={() => setCreatingBatch(false)}
        title="Add a batch"
        footer={
          <>
            <button
              type="button"
              onClick={() => setCreatingBatch(false)}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="batch-create-form"
              disabled={submitting}
              className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
            >
              {submitting ? "Saving..." : "Add batch"}
            </button>
          </>
        }
      >
        <form id="batch-create-form" onSubmit={handleBatchCreate} className="space-y-3">
          {error && <Alert type="error" message={error} />}
          <BatchFields value={batchDraft} onChange={setBatchDraft} idPrefix="batch-create" />
        </form>
      </Modal>

      <Modal
        open={Boolean(editingBatch)}
        onClose={() => setEditingBatch(null)}
        title="Edit batch"
        description={editingBatch?.name}
        footer={
          <>
            <button
              type="button"
              onClick={() => setEditingBatch(null)}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="batch-edit-form"
              disabled={submitting}
              className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
            >
              {submitting ? "Saving..." : "Save changes"}
            </button>
          </>
        }
      >
        <form id="batch-edit-form" onSubmit={handleBatchUpdate}>
          <BatchFields value={batchValue} onChange={setBatchValue} idPrefix="batch-edit" />
        </form>
      </Modal>

      <Modal
        open={creatingShift}
        onClose={() => setCreatingShift(false)}
        title="Add a shift"
        footer={
          <>
            <button
              type="button"
              onClick={() => setCreatingShift(false)}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="shift-create-form"
              disabled={submitting}
              className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
            >
              {submitting ? "Saving..." : "Add shift"}
            </button>
          </>
        }
      >
        <form id="shift-create-form" onSubmit={handleShiftCreate} className="space-y-3">
          {error && <Alert type="error" message={error} />}
          <ShiftFields value={shiftDraft} onChange={setShiftDraft} idPrefix="shift-create" />
        </form>
      </Modal>

      <Modal
        open={Boolean(editingShift)}
        onClose={() => setEditingShift(null)}
        title="Edit shift"
        description={editingShift?.name}
        footer={
          <>
            <button
              type="button"
              onClick={() => setEditingShift(null)}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="shift-edit-form"
              disabled={submitting}
              className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
            >
              {submitting ? "Saving..." : "Save changes"}
            </button>
          </>
        }
      >
        <form id="shift-edit-form" onSubmit={handleShiftUpdate}>
          <ShiftFields value={shiftValue} onChange={setShiftValue} idPrefix="shift-edit" />
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deletingBatch)}
        title="Delete batch"
        message={
          deletingBatch
            ? `"${deletingBatch.name}" will be removed. Batches with classes, students, fees or expenses cannot be deleted — archive them instead.`
            : ""
        }
        busy={deleteBusy}
        onConfirm={handleBatchDelete}
        onCancel={() => setDeletingBatch(null)}
      />

      <ConfirmDialog
        open={Boolean(deletingShift)}
        title="Delete shift"
        message={
          deletingShift
            ? `"${deletingShift.name}" will be removed. Shifts used by classes or fees cannot be deleted — archive them instead.`
            : ""
        }
        busy={deleteBusy}
        onConfirm={handleShiftDelete}
        onCancel={() => setDeletingShift(null)}
      />
    </div>
  );
};

export default AcademicSetupPage;
