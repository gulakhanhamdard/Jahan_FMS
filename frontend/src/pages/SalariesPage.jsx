import { useEffect, useMemo, useState } from "react";
import { api } from "../api/client";
import { showMutationFeedback } from "../api/mutationFeedback";
import Alert from "../components/Alert";
import ConfirmDialog from "../components/ConfirmDialog";
import DataTable from "../components/DataTable";
import { FormField, inputClass } from "../components/FormField";
import Modal from "../components/Modal";
import PageHeader from "../components/PageHeader";
import { useToast } from "../hooks/useToast";
import {
  changedDateInput,
  formatCurrency,
  formatDate,
  toDateInput,
  toMonthInput,
} from "../utils/format";
import { printSalaryVoucher } from "../utils/printDocument";

const emptyRate = () => ({ staffId: "", amount: "", effectiveFrom: toDateInput(new Date()) });
const emptyPayment = () => ({
  staffId: "",
  periodMonth: toMonthInput(new Date()),
  amount: "",
  paidOn: toDateInput(new Date()),
});

const SalariesPage = () => {
  const toast = useToast();
  const [staff, setStaff] = useState([]);
  const [rates, setRates] = useState([]);
  const [payments, setPayments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [rateEditor, setRateEditor] = useState(null);
  const [paymentEditor, setPaymentEditor] = useState(null);
  const [rateForm, setRateForm] = useState(emptyRate);
  const [paymentForm, setPaymentForm] = useState(emptyPayment);
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(null);
  const [payroll, setPayroll] = useState(null);
  const [payrollPeriod, setPayrollPeriod] = useState(toMonthInput(new Date()));
  const [generatingPayroll, setGeneratingPayroll] = useState(false);

  const refresh = async () => {
    const [staffData, rateData, paymentData, payrollData] = await Promise.all([
      api.get("/staff"),
      api.get("/salaries/rates"),
      api.get("/salaries/payments"),
      api.get(`/salaries/payroll?periodMonth=${payrollPeriod}`),
    ]);
    setStaff(staffData);
    setRates(rateData);
    setPayments(paymentData);
    setPayroll(payrollData);
  };

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      api.get("/staff"),
      api.get("/salaries/rates"),
      api.get("/salaries/payments"),
      api.get(`/salaries/payroll?periodMonth=${payrollPeriod}`),
    ])
      .then(([staffData, rateData, paymentData, payrollData]) => {
        if (cancelled) return;
        setStaff(staffData);
        setRates(rateData);
        setPayments(paymentData);
        setPayroll(payrollData);
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err.message);
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [payrollPeriod]);

  const rateForPayment = useMemo(() => {
    if (!paymentForm.staffId || !paymentForm.periodMonth) return null;
    const monthStart = `${paymentForm.periodMonth}-01`;
    return rates
      .filter(
        (rate) =>
          rate.staff.id === Number(paymentForm.staffId) &&
          String(rate.effectiveFrom).slice(0, 10) <= monthStart,
      )
      .sort((a, b) => String(b.effectiveFrom).localeCompare(String(a.effectiveFrom)))[0] ?? null;
  }, [paymentForm.periodMonth, paymentForm.staffId, rates]);

  const openNewRate = () => {
    setRateForm(emptyRate());
    setFormError("");
    setRateEditor({ mode: "create" });
  };

  const openEditRate = (rate) => {
    setRateForm({
      staffId: String(rate.staff.id),
      amount: String(rate.amount),
      effectiveFrom: String(rate.effectiveFrom).slice(0, 10),
    });
    setFormError("");
    setRateEditor({ mode: "edit", rate });
  };

  const saveRate = async (event) => {
    event.preventDefault();
    if (!rateForm.staffId || !rateForm.amount || Number(rateForm.amount) <= 0) {
      setFormError("Choose a staff member and enter a salary greater than zero.");
      return;
    }
    if (!rateForm.effectiveFrom) {
      setFormError("Choose the date this salary rate becomes effective.");
      return;
    }

    setBusy(true);
    setFormError("");
    try {
      let synced;
      if (rateEditor.mode === "create") {
        const rate = await api.post("/salaries/rates", {
          staffId: Number(rateForm.staffId),
          amount: Number(rateForm.amount),
          effectiveFrom: rateForm.effectiveFrom,
        });
        synced = showMutationFeedback(toast, rate, "Salary rate added");
      } else {
        const rate = await api.patch(`/salaries/rates/${rateEditor.rate.id}`, {
          amount: Number(rateForm.amount),
          effectiveFrom: rateForm.effectiveFrom,
        });
        synced = showMutationFeedback(toast, rate, "Salary rate updated");
      }
      setRateEditor(null);
      if (synced) await refresh();
    } catch (err) {
      setFormError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const openNewPayment = () => {
    setPaymentForm(emptyPayment());
    setFormError("");
    setPaymentEditor({ mode: "create" });
  };

  const openEditPayment = (payment) => {
    setPaymentForm({
      staffId: String(payment.staff.id),
      periodMonth: payment.periodMonth,
      amount: String(payment.amount),
      paidOn: toDateInput(payment.paidOn),
    });
    setFormError("");
    setPaymentEditor({ mode: "edit", payment });
  };

  const savePayment = async (event) => {
    event.preventDefault();
    if (!paymentForm.periodMonth) {
      setFormError("Choose the month this salary is for.");
      return;
    }
    if (paymentEditor.mode === "create" && !paymentForm.staffId) {
      setFormError("Choose a staff member.");
      return;
    }
    if (paymentForm.amount && Number(paymentForm.amount) <= 0) {
      setFormError("Amount must be greater than zero.");
      return;
    }

    const payload = {
      periodMonth: paymentForm.periodMonth,
      amount: paymentForm.amount ? Number(paymentForm.amount) : undefined,
      paidOn: changedDateInput(paymentForm.paidOn, paymentEditor.payment?.paidOn),
    };
    setBusy(true);
    setFormError("");
    try {
      if (paymentEditor.mode === "create") {
        const payment = await api.post("/salaries/payments", {
          ...payload,
          staffId: Number(paymentForm.staffId),
        });
        if (!showMutationFeedback(toast, payment, `Salary payment recorded for ${paymentForm.periodMonth}`)) {
          setPaymentEditor(null);
          return;
        }
      } else {
        const payment = await api.patch(`/salaries/payments/${paymentEditor.payment.id}`, payload);
        if (!showMutationFeedback(toast, payment, "Salary payment updated")) {
          setPaymentEditor(null);
          return;
        }
      }
      setPaymentEditor(null);
      await refresh();
    } catch (err) {
      setFormError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      const isRate = deleting.type === "rate";
      const result = await api.delete(`/salaries/${isRate ? "rates" : "payments"}/${deleting.item.id}`);
      setDeleting(null);
      if (showMutationFeedback(toast, result, isRate ? "Salary rate deleted" : "Salary payment deleted")) {
        await refresh();
      }
    } catch (err) {
      setError(err.message);
      setDeleting(null);
    } finally {
      setBusy(false);
    }
  };

  const generatePayroll = async (event) => {
    event.preventDefault();
    if (!payrollPeriod) {
      setFormError("Choose the month of the payroll run.");
      return;
    }
    setGeneratingPayroll(true);
    setFormError("");
    try {
      const result = await api.post("/salaries/payroll/generate", { periodMonth: payrollPeriod });
      setPayroll(result);
      if (showMutationFeedback(toast, result, `Payroll run generated for ${payrollPeriod}`)) {
        await refresh();
      }
    } catch (err) {
      setFormError(err.message);
    } finally {
      setGeneratingPayroll(false);
    }
  };

  const rateColumns = [
    {
      key: "staff",
      header: "Staff member",
      sortable: true,
      sortValue: (rate) => rate.staff.name,
      render: (rate) => (
        <div>
          <p className="font-medium text-content">{rate.staff.name}</p>
          <p className="text-xs text-muted">{rate.staff.staffNo} · {rate.staff.designation}</p>
        </div>
      ),
    },
    {
      key: "amount",
      header: "Monthly salary",
      align: "right",
      sortable: true,
      render: (rate) => <span className="font-semibold text-content">{formatCurrency(rate.amount)}</span>,
    },
    {
      key: "effectiveFrom",
      header: "Effective from",
      sortable: true,
      sortValue: (rate) => String(rate.effectiveFrom).slice(0, 10),
      render: (rate) => formatDate(rate.effectiveFrom),
    },
  ];

  const handlePrintVoucher = (payment) => {
    try {
      if (!printSalaryVoucher(payment)) {
        toast.error("Allow pop-ups to print this salary voucher.");
      }
    } catch (err) {
      toast.error(err.message || "Could not open the salary voucher for printing.");
    }
  };

  const paymentColumns = [
    {
      key: "staff",
      header: "Staff member",
      sortable: true,
      sortValue: (payment) => payment.staff.name,
      render: (payment) => (
        <div>
          <p className="font-medium text-content">{payment.staff.name}</p>
          <p className="text-xs text-muted">{payment.staff.staffNo} · {payment.staff.designation}</p>
        </div>
      ),
    },
    { key: "periodMonth", header: "Salary month", sortable: true },
    {
      key: "amount",
      header: "Amount paid",
      align: "right",
      sortable: true,
      render: (payment) => <span className="font-semibold text-content">{formatCurrency(payment.amount)}</span>,
    },
    {
      key: "paidOn",
      header: "Payment date",
      sortable: true,
      sortValue: (payment) => payment.paidOn,
      render: (payment) => formatDate(payment.paidOn),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Salaries"
        description="Manage effective-dated salary rates and record staff salary payments."
        icon="banknotes"
      />

      {error && <Alert type="error" message={error} />}

      <div className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Payroll run</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Generate monthly salary payments for staff who have an effective rate.
            </p>
          </div>
        </div>
        <form onSubmit={generatePayroll} className="flex flex-col gap-3 p-5 sm:flex-row sm:items-end">
          <div>
            <label htmlFor="payroll-period" className="mb-1 block text-xs font-semibold text-slate-600">
              Payroll month
            </label>
            <input
              id="payroll-period"
              type="month"
              value={payrollPeriod}
              onChange={(event) => setPayrollPeriod(event.target.value)}
              className={inputClass}
            />
          </div>
          <button
            type="submit"
            disabled={generatingPayroll}
            className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
          >
            {generatingPayroll ? "Generating..." : "Generate payroll run"}
          </button>
        </form>
        {payroll?.totals && (
          <div className="grid gap-3 border-t border-slate-200 p-5 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">Total due</p>
              <p className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900">
                {formatCurrency(payroll.totals.totalDue ?? 0)}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">Paid</p>
              <p className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900">
                {formatCurrency(payroll.totals.totalPaid ?? 0)}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">Outstanding</p>
              <p className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900">
                {formatCurrency(payroll.totals.outstanding ?? 0)}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">Staff due</p>
              <p className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900">{payroll.totals.due ?? 0}</p>
            </div>
          </div>
        )}
      </div>

      <DataTable
        title="Salary payments"
        count={payments.length}
        loading={loading}
        rows={payments}
        columns={paymentColumns}
        searchPlaceholder="Search salary payments..."
        searchValue={(payment) =>
          [payment.staff.name, payment.staff.staffNo, payment.periodMonth]
            .filter(Boolean)
            .join(" ")
        }
        defaultSort={{ key: "paidOn", direction: "desc" }}
        addButton={{ label: "Record payment", onClick: openNewPayment }}
        emptyMessage="No salary payments have been recorded."
        rowActions={(payment) => [
          { label: "Print voucher", icon: "printer", onClick: () => handlePrintVoucher(payment) },
          { label: "Edit", icon: "edit", onClick: () => openEditPayment(payment) },
          {
            label: "Delete",
            icon: "trash",
            tone: "danger",
            onClick: () => setDeleting({ type: "payment", item: payment }),
          },
        ]}
      />

      <DataTable
        title="Salary rate history"
        count={rates.length}
        loading={loading}
        rows={rates}
        columns={rateColumns}
        searchPlaceholder="Search salary rates..."
        searchValue={(rate) =>
          [rate.staff.name, rate.staff.staffNo, rate.staff.designation]
            .filter(Boolean)
            .join(" ")
        }
        defaultSort={{ key: "effectiveFrom", direction: "desc" }}
        addButton={{ label: "Add salary rate", onClick: openNewRate }}
        emptyMessage="No salary rates have been added. Add one to set a default payment amount."
        rowActions={(rate) => [
          { label: "Edit", icon: "edit", onClick: () => openEditRate(rate) },
          {
            label: "Delete",
            icon: "trash",
            tone: "danger",
            onClick: () => setDeleting({ type: "rate", item: rate }),
          },
        ]}
      />

      <Modal
        open={Boolean(rateEditor)}
        onClose={() => setRateEditor(null)}
        title={rateEditor?.mode === "edit" ? "Edit salary rate" : "Add salary rate"}
        description={
          rateEditor?.mode === "edit"
            ? `${rateEditor.rate.staff.name} · changes affect future default payments only`
            : "Rate changes are saved as separate effective-dated records."
        }
        footer={
          <>
            <button type="button" onClick={() => setRateEditor(null)} className="btn btn-secondary">
              Cancel
            </button>
            <button type="submit" form="salary-rate-form" disabled={busy} className="btn btn-primary">
              {busy ? "Saving..." : "Save salary rate"}
            </button>
          </>
        }
      >
        <form id="salary-rate-form" onSubmit={saveRate} className="space-y-3">
          {formError && <Alert type="error" message={formError} />}
          {rateEditor?.mode === "create" && (
            <FormField label="Staff member" htmlFor="salary-rate-staff">
              <select
                id="salary-rate-staff"
                value={rateForm.staffId}
                onChange={(event) => setRateForm((current) => ({ ...current, staffId: event.target.value }))}
                className={inputClass}
                required
              >
                <option value="">Choose staff</option>
                {staff.map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.staffNo} · {person.name}
                  </option>
                ))}
              </select>
            </FormField>
          )}
          <FormField label="Monthly salary amount (AFN)" htmlFor="salary-rate-amount">
            <input
              id="salary-rate-amount"
              type="number"
              min="0.01"
              step="0.01"
              value={rateForm.amount}
              onChange={(event) => setRateForm((current) => ({ ...current, amount: event.target.value }))}
              className={inputClass}
              required
            />
          </FormField>
          <FormField label="Effective from" htmlFor="salary-rate-date">
            <input
              id="salary-rate-date"
              type="date"
              value={rateForm.effectiveFrom}
              onChange={(event) => setRateForm((current) => ({ ...current, effectiveFrom: event.target.value }))}
              className={inputClass}
              required
            />
          </FormField>
        </form>
      </Modal>

      <Modal
        open={Boolean(paymentEditor)}
        onClose={() => setPaymentEditor(null)}
        title={paymentEditor?.mode === "edit" ? "Edit salary payment" : "Record salary payment"}
        description={
          paymentEditor?.mode === "edit"
            ? `${paymentEditor.payment.staff.name} · ${paymentEditor.payment.periodMonth}`
            : "Leave amount empty to use the salary rate effective for the selected month."
        }
        footer={
          <>
            <button type="button" onClick={() => setPaymentEditor(null)} className="btn btn-secondary">
              Cancel
            </button>
            <button type="submit" form="salary-payment-form" disabled={busy} className="btn btn-primary">
              {busy ? "Saving..." : paymentEditor?.mode === "edit" ? "Save changes" : "Record payment"}
            </button>
          </>
        }
      >
        <form id="salary-payment-form" onSubmit={savePayment} className="space-y-3">
          {formError && <Alert type="error" message={formError} />}
          {paymentEditor?.mode === "create" && (
            <FormField label="Staff member" htmlFor="salary-payment-staff">
              <select
                id="salary-payment-staff"
                value={paymentForm.staffId}
                onChange={(event) => setPaymentForm((current) => ({ ...current, staffId: event.target.value }))}
                className={inputClass}
                required
              >
                <option value="">Choose staff</option>
                {staff.map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.staffNo} · {person.name}
                  </option>
                ))}
              </select>
            </FormField>
          )}
          <FormField label="Salary month" htmlFor="salary-payment-month">
            <input
              id="salary-payment-month"
              type="month"
              value={paymentForm.periodMonth}
              onChange={(event) => setPaymentForm((current) => ({ ...current, periodMonth: event.target.value }))}
              className={inputClass}
              required
            />
          </FormField>
          <FormField
            label="Amount paid (AFN)"
            htmlFor="salary-payment-amount"
            hint={
              paymentForm.amount
                ? "A custom payment amount will be recorded."
                : rateForPayment
                  ? `Defaults to ${formatCurrency(rateForPayment.amount)}`
                  : "No rate found for this month; enter an amount or add an effective salary rate."
            }
          >
            <input
              id="salary-payment-amount"
              type="number"
              min="0.01"
              step="0.01"
              value={paymentForm.amount}
              onChange={(event) => setPaymentForm((current) => ({ ...current, amount: event.target.value }))}
              placeholder={rateForPayment ? formatCurrency(rateForPayment.amount) : "Enter amount"}
              className={inputClass}
            />
          </FormField>
          <FormField label="Payment date" htmlFor="salary-payment-date" hint="Defaults to today">
            <input
              id="salary-payment-date"
              type="date"
              value={paymentForm.paidOn}
              onChange={(event) => setPaymentForm((current) => ({ ...current, paidOn: event.target.value }))}
              className={inputClass}
            />
          </FormField>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleting)}
        title={deleting?.type === "rate" ? "Delete salary rate" : "Delete salary payment"}
        message={
          deleting?.type === "rate"
            ? `The ${formatCurrency(deleting.item.amount)} rate for ${deleting.item.staff.name}, effective ${formatDate(deleting.item.effectiveFrom)}, will be removed. Existing payments remain unchanged.`
            : deleting
              ? `The ${deleting.item.periodMonth} payment of ${formatCurrency(deleting.item.amount)} to ${deleting.item.staff.name} will be removed from reports.`
              : ""
        }
        busy={busy}
        onConfirm={confirmDelete}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
};

export default SalariesPage;
