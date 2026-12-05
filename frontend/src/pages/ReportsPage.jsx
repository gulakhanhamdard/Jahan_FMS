import { useEffect, useState } from "react";
import { api } from "../api/client";
import PageHeader from "../components/PageHeader";
import Spinner from "../components/Spinner";
import Alert from "../components/Alert";
import { formatCurrency, kabulYearToDate } from "../utils/format";

const inputClass =
  "rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition focus:border-teal-500 focus:ring-2 focus:ring-teal-100";

const TABS = [
  { key: "summary", label: "Income statement" },
  { key: "batches", label: "Batch profitability" },
];

const SummaryCard = ({ label, value, accent }) => (
  <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
    <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
      {label}
    </p>
    <p className={`mt-2 text-2xl font-bold ${accent}`}>{value}</p>
  </div>
);

const ReportsPage = () => {
  const defaults = kabulYearToDate();
  const [tab, setTab] = useState("summary");
  const [from, setFrom] = useState(defaults.from);
  const [to, setTo] = useState(defaults.to);
  const [report, setReport] = useState(null);
  const [batchReport, setBatchReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = async (range) => {
    const params = new URLSearchParams();
    if (range.from) params.set("from", range.from);
    if (range.to) params.set("to", range.to);

    const [summaryData, batchData] = await Promise.all([
      api.get(`/reports/summary?${params.toString()}`),
      api.get(`/reports/batches?${params.toString()}`),
    ]);
    setReport(summaryData);
    setBatchReport(batchData);
  };

  useEffect(() => {
    let cancelled = false;
    const initial = kabulYearToDate();
    const params = new URLSearchParams();
    if (initial.from) params.set("from", initial.from);
    if (initial.to) params.set("to", initial.to);

    Promise.all([
      api.get(`/reports/summary?${params.toString()}`),
      api.get(`/reports/batches?${params.toString()}`),
    ])
      .then(([summaryData, batchData]) => {
        if (cancelled) return;
        setReport(summaryData);
        setBatchReport(batchData);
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
  }, []);

  const handleApply = async (event) => {
    event.preventDefault();
    setError("");
    setLoading(true);

    try {
      await load({ from, to });
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const totals = report?.totals;
  const batchTotals = batchReport?.totals;

  return (
    <div>
      <PageHeader
        title="Reports"
        description="Income statement and batch profitability for your institute."
      />

      <form
        onSubmit={handleApply}
        className="mb-6 flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:flex-row sm:items-end"
      >
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-600">
            From
          </label>
          <input
            type="date"
            value={from}
            onChange={(event) => setFrom(event.target.value)}
            className={inputClass}
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-600">
            To
          </label>
          <input
            type="date"
            value={to}
            onChange={(event) => setTo(event.target.value)}
            className={inputClass}
          />
        </div>
        <button
          type="submit"
          className="rounded-lg bg-teal-600 px-5 py-2 text-sm font-semibold text-white hover:bg-teal-700"
        >
          Apply
        </button>
      </form>

      <div className="mb-6 flex gap-2">
        {TABS.map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setTab(item.key)}
            className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${
              tab === item.key
                ? "bg-teal-600 text-white"
                : "border border-slate-300 bg-white text-slate-600 hover:bg-slate-50"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="mb-4">
          <Alert type="error" message={error} />
        </div>
      )}

      {loading ? (
        <div className="flex h-48 items-center justify-center">
          <Spinner />
        </div>
      ) : tab === "summary" && report ? (
        <>
          <div className="mb-6 grid gap-4 sm:grid-cols-3">
            <SummaryCard
              label="Fee income"
              value={formatCurrency(totals.totalIncome)}
              accent="text-teal-600"
            />
            <SummaryCard
              label="Total expenses"
              value={formatCurrency(totals.totalExpense)}
              accent="text-red-500"
            />
            <SummaryCard
              label="Net"
              value={formatCurrency(totals.net)}
              accent={totals.net >= 0 ? "text-teal-600" : "text-red-500"}
            />
          </div>

          <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <SummaryCard
              label="Refunds"
              value={formatCurrency(totals.totalRefunds)}
              accent="text-red-500"
            />
            <SummaryCard
              label="Salaries"
              value={formatCurrency(totals.totalSalaries)}
              accent="text-red-500"
            />
            <SummaryCard
              label="Recorded expenses"
              value={formatCurrency(totals.totalExpenses)}
              accent="text-red-500"
            />
            <SummaryCard
              label="Receipts issued"
              value={totals.feeCount}
              accent="text-slate-900"
            />
          </div>

          <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
            <div className="border-b border-slate-200 px-5 py-4">
              <h2 className="text-sm font-semibold text-slate-900">
                Monthly breakdown
              </h2>
            </div>
            {report.byMonth.length === 0 ? (
              <p className="px-5 py-8 text-center text-sm text-slate-400">
                No activity in this period.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-400">
                      <th className="px-5 py-3 font-semibold">Month</th>
                      <th className="px-5 py-3 text-right font-semibold">Income</th>
                      <th className="px-5 py-3 text-right font-semibold">Expenses</th>
                      <th className="px-5 py-3 text-right font-semibold">Net</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.byMonth.map((row) => (
                      <tr key={row.month} className="border-b border-slate-100 last:border-0">
                        <td className="px-5 py-3 font-medium text-slate-900">
                          {row.month}
                        </td>
                        <td className="px-5 py-3 text-right text-teal-600">
                          {formatCurrency(row.income)}
                        </td>
                        <td className="px-5 py-3 text-right text-red-500">
                          {formatCurrency(row.expense)}
                        </td>
                        <td
                          className={`px-5 py-3 text-right font-semibold ${
                            row.income - row.expense >= 0
                              ? "text-slate-900"
                              : "text-red-500"
                          }`}
                        >
                          {formatCurrency(row.income - row.expense)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      ) : tab === "batches" && batchReport ? (
        <>
          <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <SummaryCard
              label="Net collections"
              value={formatCurrency(batchTotals.netCollected)}
              accent="text-teal-600"
            />
            <SummaryCard
              label="Direct batch costs"
              value={formatCurrency(batchTotals.directCosts)}
              accent="text-red-500"
            />
            <SummaryCard
              label="Contribution profit"
              value={formatCurrency(batchTotals.contributionProfit)}
              accent={
                batchTotals.contributionProfit >= 0
                  ? "text-teal-600"
                  : "text-red-500"
              }
            />
            <SummaryCard
              label="Revenue per student"
              value={formatCurrency(batchTotals.revenuePerStudent)}
              accent="text-slate-900"
            />
          </div>

          <p className="mb-4 text-xs text-slate-500">
            Profit counts fee collections (minus refunds) tagged to each intake and
            only expenses explicitly charged to that batch. Salaries and untagged
            expenses stay as institute overhead, so batch profit does not sum to the
            institute net.
          </p>

          <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
            <div className="border-b border-slate-200 px-5 py-4">
              <h2 className="text-sm font-semibold text-slate-900">
                Batch comparison
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                {batchReport.batches.length} batch
                {batchReport.batches.length === 1 ? "" : "es"}
              </p>
            </div>
            {batchReport.batches.length === 0 ? (
              <p className="px-5 py-8 text-center text-sm text-slate-400">
                No batches yet. Create intakes in Academic Setup.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[960px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-400">
                      <th className="px-4 py-3 font-semibold">Batch</th>
                      <th className="px-4 py-3 text-right font-semibold">Students</th>
                      <th className="px-4 py-3 text-right font-semibold">Billed</th>
                      <th className="px-4 py-3 text-right font-semibold">Collected</th>
                      <th className="px-4 py-3 text-right font-semibold">Refunded</th>
                      <th className="px-4 py-3 text-right font-semibold">Net</th>
                      <th className="px-4 py-3 text-right font-semibold">Direct costs</th>
                      <th className="px-4 py-3 text-right font-semibold">Profit</th>
                      <th className="px-4 py-3 text-right font-semibold">Collection</th>
                      <th className="px-4 py-3 text-right font-semibold">Attendance</th>
                      <th className="px-4 py-3 text-right font-semibold">Share</th>
                    </tr>
                  </thead>
                  <tbody>
                    {batchReport.batches.map((row) => (
                      <tr key={row.id} className="border-b border-slate-100 last:border-0">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-slate-900">{row.name}</span>
                            {row.code ? (
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-600">
                                {row.code}
                              </span>
                            ) : null}
                            {row.archived ? (
                              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-700">
                                Archived
                              </span>
                            ) : null}
                          </div>
                          <p className="text-[11px] text-slate-400">
                            {row.classes} class{row.classes === 1 ? "" : "es"} ·{" "}
                            {row.attendanceSessions} session
                            {row.attendanceSessions === 1 ? "" : "s"}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-right text-slate-700">{row.students}</td>
                        <td className="px-4 py-3 text-right text-slate-600">
                          {formatCurrency(row.billed)}
                        </td>
                        <td className="px-4 py-3 text-right text-teal-700">
                          {formatCurrency(row.collected)}
                        </td>
                        <td className="px-4 py-3 text-right text-red-500">
                          {formatCurrency(row.refunded)}
                        </td>
                        <td className="px-4 py-3 text-right font-medium text-slate-900">
                          {formatCurrency(row.netCollected)}
                        </td>
                        <td className="px-4 py-3 text-right text-red-500">
                          {formatCurrency(row.directCosts)}
                        </td>
                        <td
                          className={`px-4 py-3 text-right font-semibold ${
                            row.contributionProfit >= 0
                              ? "text-teal-700"
                              : "text-red-500"
                          }`}
                        >
                          {formatCurrency(row.contributionProfit)}
                        </td>
                        <td className="px-4 py-3 text-right text-slate-600">
                          {row.collectionRate}%
                        </td>
                        <td className="px-4 py-3 text-right text-slate-600">
                          {row.attendanceRate}%
                        </td>
                        <td className="px-4 py-3 text-right text-slate-600">
                          {row.shareOfNetCollected}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700">
                      <td className="px-4 py-3">All batches</td>
                      <td className="px-4 py-3 text-right">{batchTotals.students}</td>
                      <td className="px-4 py-3 text-right">
                        {formatCurrency(batchTotals.billed)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {formatCurrency(batchTotals.collected)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {formatCurrency(batchTotals.refunded)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {formatCurrency(batchTotals.netCollected)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {formatCurrency(batchTotals.directCosts)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {formatCurrency(batchTotals.contributionProfit)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {batchTotals.collectionRate}%
                      </td>
                      <td className="px-4 py-3 text-right">
                        {batchTotals.attendanceRate}%
                      </td>
                      <td className="px-4 py-3 text-right">100%</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
};

export default ReportsPage;
