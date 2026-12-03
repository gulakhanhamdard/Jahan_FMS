import { useEffect, useMemo, useState } from "react";
import { api } from "../api/client";
import { showMutationFeedback } from "../api/mutationFeedback";
import PageHeader from "../components/PageHeader";
import Spinner from "../components/Spinner";
import Alert from "../components/Alert";
import Modal from "../components/Modal";
import DataTable from "../components/DataTable";
import { FormField, inputClass } from "../components/FormField";
import { useToast } from "../hooks/useToast";
import { formatCount, formatDate, formatDateTime, toDateInput } from "../utils/format";
import {
  ATTENDANCE_STATUSES,
  ATTENDANCE_STATUS_BUTTONS,
  attendanceDraftFor,
  attendanceIsDirty,
  attendanceMonthToDate,
  attendanceRowsFor,
  attendanceSheetPath,
  attendanceStatusBadge,
  attendanceStatusLabel,
  classLabel,
  formatAttendancePercentage,
  periodLabel,
  summarizeAttendance,
} from "../utils/attendance";
import {
  printAttendanceClassReport,
  printAttendanceSheet,
  printAttendanceStudentReport,
} from "../utils/printDocument";

const TABS = [
  { id: "sheet", label: "Daily sheet", icon: "calendar" },
  { id: "history", label: "History", icon: "clock" },
  { id: "reports", label: "Reports", icon: "chart" },
];

const STATUS_ACCENTS = {
  PRESENT: "text-emerald-600",
  ABSENT: "text-red-600",
  LATE: "text-amber-600",
  EXCUSED: "text-teal-600",
};

const emptyRange = () => attendanceMonthToDate();

const SummaryCards = ({ summary }) => {
  const items = [
    { label: "Present", value: summary.present, tone: STATUS_ACCENTS.PRESENT },
    { label: "Absent", value: summary.absent, tone: STATUS_ACCENTS.ABSENT },
    { label: "Late", value: summary.late, tone: STATUS_ACCENTS.LATE },
    { label: "Excused", value: summary.excused, tone: STATUS_ACCENTS.EXCUSED },
    {
      label: "Attendance",
      value: formatAttendancePercentage(summary.percentage),
      tone: "text-[color:var(--brand-strong)]",
    },
  ];

  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
      {items.map((item) => (
        <div key={item.label} className="stat-card p-4">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-faint">
            {item.label}
          </p>
          <p className={`mt-1.5 text-2xl font-bold tabular-nums ${item.tone}`}>
            {item.value}
          </p>
        </div>
      ))}
    </div>
  );
};

const StatusPicker = ({ value, onChange }) => (
  <div className="flex flex-wrap gap-1.5" role="group" aria-label="Attendance status">
    {ATTENDANCE_STATUSES.map((status) => {
      const styles = ATTENDANCE_STATUS_BUTTONS[status];
      const active = value === status;
      return (
        <button
          key={status}
          type="button"
          aria-pressed={active}
          onClick={() => onChange(status)}
          className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
            active ? styles.active : styles.idle
          }`}
        >
          {attendanceStatusLabel(status)}
        </button>
      );
    })}
  </div>
);

const EmptyCard = ({ message }) => (
  <div className="card px-5 py-12 text-center">
    <p className="text-sm text-muted">{message}</p>
  </div>
);

const rangeTotal = (classes = []) =>
  classes.reduce(
    (sum, item) => ({
      sessionCount: sum.sessionCount + item.sessionCount,
      present: sum.present + item.present,
      absent: sum.absent + item.absent,
      late: sum.late + item.late,
      excused: sum.excused + item.excused,
      total: sum.total + item.total,
    }),
    { sessionCount: 0, present: 0, absent: 0, late: 0, excused: 0, total: 0 },
  );

const AttendancePage = () => {
  const toast = useToast();
  const today = toDateInput(new Date());
  const initialRange = emptyRange();

  const [activeTab, setActiveTab] = useState("sheet");
  const [classes, setClasses] = useState([]);
  const [classesLoading, setClassesLoading] = useState(true);
  const [classesError, setClassesError] = useState("");

  const [classId, setClassId] = useState("");
  const [sheetDate, setSheetDate] = useState(today);
  const [sheetPeriod, setSheetPeriod] = useState("DAY");
  const [sheet, setSheet] = useState(null);
  const [draft, setDraft] = useState({});
  const [notes, setNotes] = useState("");
  const [sheetLoading, setSheetLoading] = useState(false);
  const [sheetError, setSheetError] = useState("");
  const [sheetReload, setSheetReload] = useState(0);
  const [saving, setSaving] = useState(false);

  const [historyForm, setHistoryForm] = useState({
    classId: "",
    from: initialRange.from,
    to: initialRange.to,
  });
  const [historyQuery, setHistoryQuery] = useState({
    classId: "",
    from: initialRange.from,
    to: initialRange.to,
  });
  const [history, setHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [historyLoaded, setHistoryLoaded] = useState(false);

  const [reportForm, setReportForm] = useState({
    classId: "",
    from: initialRange.from,
    to: initialRange.to,
  });
  const [reportQuery, setReportQuery] = useState({
    classId: "",
    from: initialRange.from,
    to: initialRange.to,
  });
  const [classReport, setClassReport] = useState(null);
  const [studentReport, setStudentReport] = useState(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportError, setReportError] = useState("");

  const [detailOpen, setDetailOpen] = useState(false);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");

  useEffect(() => {
    let cancelled = false;

    api
      .get("/classes")
      .then((data) => {
        if (cancelled) return;
        const list = Array.isArray(data) ? data : data?.items ?? [];
        setClasses(list);
        const first = list.length ? String(list[0].id) : "";
        setClassId((current) => current || first);
        setReportForm((current) => ({ ...current, classId: current.classId || first }));
        setReportQuery((current) => ({ ...current, classId: current.classId || first }));
        setClassesLoading(false);
      })
      .catch((error) => {
        if (!cancelled) {
          setClassesError(error.message);
          setClassesLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    const loadSheet = async () => {
      if (!classId || !sheetDate) {
        setSheet(null);
        setDraft({});
        setNotes("");
        setSheetLoading(false);
        return;
      }

      setSheetLoading(true);
      setSheetError("");

      try {
        const data = await api.get(
          attendanceSheetPath({ classId, date: sheetDate, period: sheetPeriod }),
        );
        if (cancelled) return;
        setSheet(data);
        setDraft(attendanceDraftFor(data));
        setNotes(data.notes ?? "");
      } catch (error) {
        if (!cancelled) setSheetError(error.message);
      } finally {
        if (!cancelled) setSheetLoading(false);
      }
    };

    void Promise.resolve().then(loadSheet);

    return () => {
      cancelled = true;
    };
  }, [classId, sheetDate, sheetPeriod, sheetReload]);

  useEffect(() => {
    if (activeTab !== "history") return undefined;

    let cancelled = false;

    const loadHistory = async () => {
      setHistoryLoading(true);
      setHistoryError("");

      const params = new URLSearchParams({
        from: historyQuery.from,
        to: historyQuery.to,
      });
      if (historyQuery.classId) params.set("classId", historyQuery.classId);

      try {
        const data = await api.get(`/attendance/history?${params.toString()}`);
        if (cancelled) return;
        setHistory(data);
        setHistoryLoaded(true);
      } catch (error) {
        if (!cancelled) setHistoryError(error.message);
      } finally {
        if (!cancelled) setHistoryLoading(false);
      }
    };

    void Promise.resolve().then(loadHistory);

    return () => {
      cancelled = true;
    };
  }, [activeTab, historyQuery]);

  useEffect(() => {
    if (activeTab !== "reports" || !reportQuery.classId) return undefined;

    let cancelled = false;

    const loadReports = async () => {
      setReportLoading(true);
      setReportError("");

      const params = new URLSearchParams({
        from: reportQuery.from,
        to: reportQuery.to,
      });

      try {
        const [classData, studentData] = await Promise.all([
          api.get(`/attendance/reports/classes?${params.toString()}`),
          api.get(
            `/attendance/reports/students?${params.toString()}&classId=${reportQuery.classId}`,
          ),
        ]);
        if (cancelled) return;
        setClassReport(classData);
        setStudentReport(studentData);
      } catch (error) {
        if (!cancelled) setReportError(error.message);
      } finally {
        if (!cancelled) setReportLoading(false);
      }
    };

    void Promise.resolve().then(loadReports);

    return () => {
      cancelled = true;
    };
  }, [activeTab, reportQuery]);

  const rows = useMemo(() => attendanceRowsFor(sheet, draft), [sheet, draft]);
  const summary = useMemo(() => summarizeAttendance(rows), [rows]);
  const dirty = useMemo(() => attendanceIsDirty(sheet, draft, notes), [sheet, draft, notes]);
  const reports = useMemo(() => rangeTotal(classReport?.classes), [classReport]);

  const updateStatus = (studentId, status) => {
    setDraft((current) => ({
      ...current,
      [studentId]: { ...current[studentId], status },
    }));
  };

  const updateNote = (studentId, note) => {
    setDraft((current) => ({
      ...current,
      [studentId]: { ...current[studentId], note },
    }));
  };

  const markAllPresent = () => {
    setDraft(
      Object.fromEntries(
        rows.map((student) => [
          student.id,
          { status: "PRESENT", note: draft[student.id]?.note ?? "" },
        ]),
      ),
    );
  };

  const openSession = (session) => {
    setClassId(String(session.class.id));
    setSheetDate(session.date);
    setSheetPeriod(session.period);
    setActiveTab("sheet");
    setSheetReload((current) => current + 1);
  };

  const saveSheet = async () => {
    if (!sheet || !dirty) return;

    setSaving(true);
    setSheetError("");
    try {
      const path = attendanceSheetPath({
        classId: sheet.class.id,
        date: sheet.date,
        period: sheet.period,
      });
      const result = await api.post(
        "/attendance/sessions",
        {
          classId: sheet.class.id,
          date: sheet.date,
          period: sheet.period,
          notes: notes.trim(),
          entries: rows.map((student) => ({
            studentId: student.id,
            status: student.status,
            note: student.note?.trim() ?? "",
          })),
        },
        { sourcePath: path },
      );

      const nextSheet = result?.queued
        ? {
            ...sheet,
            notes: notes.trim(),
            students: rows.map((student) => ({
              ...student,
              note: student.note?.trim() ?? "",
            })),
            summary,
          }
        : result;

      setSheet(nextSheet);
      setDraft(attendanceDraftFor(nextSheet));
      setNotes(nextSheet.notes ?? "");
      showMutationFeedback(toast, result, "Attendance saved.");
    } catch (error) {
      setSheetError(error.message);
    } finally {
      setSaving(false);
    }
  };

  const printSheet = () => {
    try {
      if (
        !printAttendanceSheet({
          ...sheet,
          students: rows,
          notes,
          summary,
        })
      ) {
        toast.error("Allow pop-ups to print the attendance sheet.");
      }
    } catch (error) {
      toast.error(error.message || "Could not open the attendance sheet for printing.");
    }
  };

  const printClassReport = () => {
    try {
      if (!printAttendanceClassReport(classReport)) {
        toast.error("Allow pop-ups to print the class report.");
      }
    } catch (error) {
      toast.error(error.message || "Could not open the class report for printing.");
    }
  };

  const printStudentReport = () => {
    try {
      if (!printAttendanceStudentReport(studentReport)) {
        toast.error("Allow pop-ups to print the student report.");
      }
    } catch (error) {
      toast.error(error.message || "Could not open the student report for printing.");
    }
  };

  const openStudentDetail = async (student) => {
    setDetailOpen(true);
    setDetail(null);
    setDetailError("");
    setDetailLoading(true);
    try {
      const params = new URLSearchParams({
        from: reportQuery.from,
        to: reportQuery.to,
      });
      const data = await api.get(
        `/attendance/students/${student.id}?${params.toString()}`,
      );
      setDetail(data);
    } catch (error) {
      setDetailError(error.message);
    } finally {
      setDetailLoading(false);
    }
  };

  const classOptions = classes.map((item) => ({
    id: item.id,
    label: classLabel(item),
  }));

  const historyColumns = [
    {
      key: "date",
      header: "Date",
      sortable: true,
      render: (session) => formatDate(session.date),
    },
    {
      key: "class",
      header: "Class",
      sortable: true,
      sortValue: (session) => session.class.name,
      render: (session) => classLabel(session.class),
    },
    {
      key: "period",
      header: "Period",
      render: (session) => periodLabel(session.period),
    },
    {
      key: "present",
      header: "Present",
      align: "right",
      sortable: true,
      sortValue: (session) => session.summary.present,
      render: (session) => session.summary.present,
    },
    {
      key: "absent",
      header: "Absent",
      align: "right",
      sortable: true,
      sortValue: (session) => session.summary.absent,
      render: (session) => session.summary.absent,
    },
    {
      key: "late",
      header: "Late",
      align: "right",
      sortable: true,
      sortValue: (session) => session.summary.late,
      render: (session) => session.summary.late,
    },
    {
      key: "excused",
      header: "Excused",
      align: "right",
      sortable: true,
      sortValue: (session) => session.summary.excused,
      render: (session) => session.summary.excused,
    },
    {
      key: "percentage",
      header: "Attendance",
      align: "right",
      sortable: true,
      sortValue: (session) => session.summary.percentage,
      render: (session) => (
        <span className="badge badge-brand">
          {formatAttendancePercentage(session.summary.percentage)}
        </span>
      ),
    },
    {
      key: "markedBy",
      header: "Marked by",
      render: (session) => session.markedBy?.name ?? "—",
    },
  ];

  return (
    <div>
      <PageHeader
        title="Attendance"
        description="Mark daily class attendance, correct past sheets and review attendance reports."
        icon="calendar"
      />

      {classesError && (
        <div className="mb-4">
          <Alert type="error" message={classesError} />
        </div>
      )}

      <div className="mb-5 flex flex-wrap items-center gap-2" role="tablist" aria-label="Attendance views">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`flex items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-semibold transition ${
              activeTab === tab.id
                ? "bg-surface text-content shadow-[var(--shadow-card)] ring-1 ring-[color:var(--border)]"
                : "text-muted hover:bg-surface-2 hover:text-content"
            }`}
          >
            <span className={activeTab === tab.id ? "text-brand-strong" : "text-faint"}>
              {/* Icon is kept inline so the tab remains readable when collapsed on mobile. */}
              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                {tab.id === "sheet" && (
                  <path strokeLinecap="round" strokeLinejoin="round" d="M7 3v3m10-3v3M4.5 9h15M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z" />
                )}
                {tab.id === "history" && (
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 7v5l3 2m6-2a9 9 0 1 1-2.64-6.36M21 3v6h-6" />
                )}
                {tab.id === "reports" && (
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4 19V5m0 14h16M8 15v-4m4 4V7m4 8v-7" />
                )}
              </svg>
            </span>
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === "sheet" && (
        <div className="space-y-4">
          <div className="card p-4">
            <div className="flex flex-col gap-3 xl:flex-row xl:items-end xl:justify-between">
              <div className="grid flex-1 gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,0.8fr)_auto]">
                <FormField label="Class" htmlFor="attendance-class">
                  <select
                    id="attendance-class"
                    value={classId}
                    onChange={(event) => setClassId(event.target.value)}
                    className={inputClass}
                    disabled={classesLoading || classes.length === 0}
                  >
                    {classes.length === 0 && <option value="">No classes available</option>}
                    {classOptions.map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </FormField>

                <FormField label="Date" htmlFor="attendance-date">
                  <input
                    id="attendance-date"
                    type="date"
                    value={sheetDate}
                    max={today}
                    onChange={(event) => setSheetDate(event.target.value)}
                    className={inputClass}
                  />
                </FormField>

                <div className="self-end rounded-lg border border-line bg-surface-2 px-3 py-2.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-faint">
                    Session
                  </p>
                  <p className="text-sm font-semibold text-content">{periodLabel(sheetPeriod)}</p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSheetReload((current) => current + 1)}
                  disabled={!classId || sheetLoading}
                  className="btn btn-secondary"
                >
                  Reload
                </button>
                <button
                  type="button"
                  onClick={printSheet}
                  disabled={!sheet}
                  className="btn btn-secondary"
                >
                  <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 9V4h12v5M6 18H4a1 1 0 0 1-1-1v-5a1 1 0 0 1 1-1h16a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-2M6 14h12v6H6v-6Z" />
                  </svg>
                  Print
                </button>
                <button
                  type="button"
                  onClick={saveSheet}
                  disabled={!sheet || !dirty || saving || sheetLoading || rows.length === 0}
                  className="btn btn-primary"
                >
                  {saving ? "Saving..." : dirty ? "Save attendance" : "Saved"}
                </button>
              </div>
            </div>
          </div>

          {sheetError && <Alert type="error" message={sheetError} />}

          {sheetLoading ? (
            <div className="flex h-48 items-center justify-center">
              <Spinner />
            </div>
          ) : !classesLoading && classes.length === 0 ? (
            <EmptyCard message="Create a class and add students before marking attendance." />
          ) : sheet ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-content">{classLabel(sheet.class)}</h2>
                  <p className="text-sm text-muted">
                    {formatDate(sheet.date)} · {periodLabel(sheet.period)}
                    {sheet.session?.markedBy?.name
                      ? ` · Last saved by ${sheet.session.markedBy.name}`
                      : " · Not saved yet"}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {dirty && <span className="badge badge-warning">Unsaved changes</span>}
                  <button
                    type="button"
                    onClick={markAllPresent}
                    disabled={rows.length === 0}
                    className="btn btn-secondary !py-1.5 !text-xs"
                  >
                    Mark all present
                  </button>
                </div>
              </div>

              <SummaryCards summary={summary} />

              <div className="card overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-semibold text-content">Students</h3>
                    <span className="badge badge-neutral">{formatCount(rows.length)}</span>
                  </div>
                  {sheet.session?.updatedAt && (
                    <p className="text-[11px] text-faint">
                      Updated {formatDateTime(sheet.session.updatedAt)}
                    </p>
                  )}
                </div>

                {rows.length === 0 ? (
                  <div className="px-5 py-12 text-center">
                    <p className="text-sm text-muted">
                      This class has no active students. Add or reactivate students first.
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="thin-scroll overflow-x-auto">
                      <table className="w-full min-w-[760px] text-left text-sm">
                        <thead>
                          <tr className="border-b border-line text-xs uppercase tracking-wide text-faint">
                            <th className="px-4 py-3 font-semibold">Student</th>
                            <th className="px-4 py-3 font-semibold">Admission no.</th>
                            <th className="px-4 py-3 font-semibold">Status</th>
                            <th className="px-4 py-3 font-semibold">Note</th>
                          </tr>
                        </thead>
                        <tbody>
                          {rows.map((student) => (
                            <tr key={student.id} className="border-b border-line last:border-0">
                              <td className="px-4 py-3 align-middle">
                                <div className="flex items-center gap-2">
                                  <span className="font-semibold text-content">{student.name}</span>
                                  {student.studentStatus === "INACTIVE" && (
                                    <span className="badge badge-neutral">Inactive</span>
                                  )}
                                </div>
                              </td>
                              <td className="px-4 py-3 align-middle text-muted">
                                {student.admissionNo ?? "—"}
                              </td>
                              <td className="px-4 py-3 align-middle">
                                <StatusPicker
                                  value={student.status}
                                  onChange={(status) => updateStatus(student.id, status)}
                                />
                              </td>
                              <td className="px-4 py-3 align-middle">
                                <input
                                  type="text"
                                  value={student.note ?? ""}
                                  maxLength={300}
                                  onChange={(event) => updateNote(student.id, event.target.value)}
                                  placeholder="Optional note"
                                  aria-label={`Attendance note for ${student.name}`}
                                  className={`${inputClass} min-w-[180px]`}
                                />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div className="border-t border-line p-4">
                      <FormField
                        label="Sheet notes"
                        htmlFor="attendance-notes"
                        hint={`${notes.length}/1000 characters`}
                      >
                        <textarea
                          id="attendance-notes"
                          value={notes}
                          maxLength={1000}
                          rows={2}
                          onChange={(event) => setNotes(event.target.value)}
                          placeholder="Optional notes for this day, e.g. weather, event or staff absence"
                          className={inputClass}
                        />
                      </FormField>
                    </div>
                  </>
                )}
              </div>
            </>
          ) : null}
        </div>
      )}

      {activeTab === "history" && (
        <div className="space-y-4">
          <form
            onSubmit={(event) => {
              event.preventDefault();
              setHistoryQuery({ ...historyForm });
            }}
            className="card flex flex-col gap-3 p-4 sm:flex-row sm:items-end sm:flex-wrap"
          >
            <FormField label="Class" htmlFor="history-class" className="sm:min-w-[220px]">
              <select
                id="history-class"
                value={historyForm.classId}
                onChange={(event) =>
                  setHistoryForm((current) => ({ ...current, classId: event.target.value }))
                }
                className={inputClass}
              >
                <option value="">All classes</option>
                {classOptions.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label="From" htmlFor="history-from">
              <input
                id="history-from"
                type="date"
                value={historyForm.from}
                max={historyForm.to || today}
                onChange={(event) =>
                  setHistoryForm((current) => ({ ...current, from: event.target.value }))
                }
                className={inputClass}
              />
            </FormField>
            <FormField label="To" htmlFor="history-to">
              <input
                id="history-to"
                type="date"
                value={historyForm.to}
                max={today}
                onChange={(event) =>
                  setHistoryForm((current) => ({ ...current, to: event.target.value }))
                }
                className={inputClass}
              />
            </FormField>
            <button type="submit" className="btn btn-primary">
              Load history
            </button>
          </form>

          {historyError && <Alert type="error" message={historyError} />}

          <DataTable
            title="Saved attendance sheets"
            count={history.length}
            columns={historyColumns}
            rows={history}
            loading={historyLoading}
            searchKeys={["class.name", "class.section", "markedBy.name", "date", "period"]}
            searchPlaceholder="Search by class, date or teacher"
            defaultSort={{ key: "date", direction: "desc" }}
            emptyMessage={
              historyLoaded
                ? "No attendance has been saved in this period."
                : "Load a period to see saved attendance."
            }
            rowActions={(session) => [
              {
                label: "Open daily sheet",
                icon: "calendar",
                onClick: () => openSession(session),
              },
            ]}
          />
        </div>
      )}

      {activeTab === "reports" && (
        <div className="space-y-4">
          <form
            onSubmit={(event) => {
              event.preventDefault();
              setReportQuery({ ...reportForm });
            }}
            className="card flex flex-col gap-3 p-4 sm:flex-row sm:items-end sm:flex-wrap"
          >
            <FormField label="Class for student report" htmlFor="report-class" className="sm:min-w-[240px]">
              <select
                id="report-class"
                value={reportForm.classId}
                onChange={(event) =>
                  setReportForm((current) => ({ ...current, classId: event.target.value }))
                }
                className={inputClass}
              >
                {classOptions.length === 0 && <option value="">No classes available</option>}
                {classOptions.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label="From" htmlFor="report-from">
              <input
                id="report-from"
                type="date"
                value={reportForm.from}
                max={reportForm.to || today}
                onChange={(event) =>
                  setReportForm((current) => ({ ...current, from: event.target.value }))
                }
                className={inputClass}
              />
            </FormField>
            <FormField label="To" htmlFor="report-to">
              <input
                id="report-to"
                type="date"
                value={reportForm.to}
                max={today}
                onChange={(event) =>
                  setReportForm((current) => ({ ...current, to: event.target.value }))
                }
                className={inputClass}
              />
            </FormField>
            <button type="submit" className="btn btn-primary">
              Run report
            </button>
          </form>

          {reportError && <Alert type="error" message={reportError} />}

          {reportLoading ? (
            <div className="flex h-48 items-center justify-center">
              <Spinner />
            </div>
          ) : classReport && studentReport ? (
            <>
              <div className="card overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3.5">
                  <div>
                    <h2 className="text-sm font-semibold text-content">Class attendance summary</h2>
                    <p className="text-xs text-muted">
                      {formatDate(classReport.period.from)} – {formatDate(classReport.period.to)}
                    </p>
                  </div>
                  <button type="button" onClick={printClassReport} className="btn btn-secondary !py-1.5 !text-xs">
                    Print class report
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-3 lg:grid-cols-6">
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-faint">Sheets</p>
                    <p className="text-xl font-bold tabular-nums text-content">{formatCount(reports.sessionCount)}</p>
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-faint">Present</p>
                    <p className="text-xl font-bold tabular-nums text-emerald-600">{formatCount(reports.present)}</p>
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-faint">Absent</p>
                    <p className="text-xl font-bold tabular-nums text-red-600">{formatCount(reports.absent)}</p>
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-faint">Late</p>
                    <p className="text-xl font-bold tabular-nums text-amber-600">{formatCount(reports.late)}</p>
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-faint">Excused</p>
                    <p className="text-xl font-bold tabular-nums text-teal-600">{formatCount(reports.excused)}</p>
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-faint">Attendance</p>
                    <p className="text-xl font-bold tabular-nums text-[color:var(--brand-strong)]">
                      {formatAttendancePercentage(
                        reports.total
                          ? Math.round(((reports.present + reports.late) / reports.total) * 1000) / 10
                          : 0,
                      )}
                    </p>
                  </div>
                </div>
                <div className="thin-scroll overflow-x-auto border-t border-line">
                  <table className="w-full min-w-[700px] text-left text-sm">
                    <thead>
                      <tr className="border-b border-line text-xs uppercase tracking-wide text-faint">
                        <th className="px-4 py-3 font-semibold">Class</th>
                        <th className="px-4 py-3 text-right font-semibold">Sheets</th>
                        <th className="px-4 py-3 text-right font-semibold">Present</th>
                        <th className="px-4 py-3 text-right font-semibold">Absent</th>
                        <th className="px-4 py-3 text-right font-semibold">Late</th>
                        <th className="px-4 py-3 text-right font-semibold">Excused</th>
                        <th className="px-4 py-3 text-right font-semibold">Attendance</th>
                      </tr>
                    </thead>
                    <tbody>
                      {classReport.classes.map((item) => (
                        <tr key={item.id} className="border-b border-line last:border-0">
                          <td className="px-4 py-3 font-medium text-content">{classLabel(item)}</td>
                          <td className="px-4 py-3 text-right tabular-nums text-muted">{item.sessionCount}</td>
                          <td className="px-4 py-3 text-right tabular-nums text-content">{item.present}</td>
                          <td className="px-4 py-3 text-right tabular-nums text-content">{item.absent}</td>
                          <td className="px-4 py-3 text-right tabular-nums text-content">{item.late}</td>
                          <td className="px-4 py-3 text-right tabular-nums text-content">{item.excused}</td>
                          <td className="px-4 py-3 text-right">
                            <span className="badge badge-brand">
                              {formatAttendancePercentage(item.percentage)}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="card overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3.5">
                  <div>
                    <h2 className="text-sm font-semibold text-content">Student attendance report</h2>
                    <p className="text-xs text-muted">
                      {classLabel(studentReport.class)} · {formatDate(studentReport.period.from)} –{" "}
                      {formatDate(studentReport.period.to)}
                    </p>
                  </div>
                  <button type="button" onClick={printStudentReport} className="btn btn-secondary !py-1.5 !text-xs">
                    Print student report
                  </button>
                </div>
                <div className="thin-scroll overflow-x-auto">
                  <table className="w-full min-w-[900px] text-left text-sm">
                    <thead>
                      <tr className="border-b border-line text-xs uppercase tracking-wide text-faint">
                        <th className="px-4 py-3 font-semibold">Student</th>
                        <th className="px-4 py-3 font-semibold">Admission no.</th>
                        <th className="px-4 py-3 text-right font-semibold">Present</th>
                        <th className="px-4 py-3 text-right font-semibold">Absent</th>
                        <th className="px-4 py-3 text-right font-semibold">Late</th>
                        <th className="px-4 py-3 text-right font-semibold">Excused</th>
                        <th className="px-4 py-3 text-right font-semibold">Total</th>
                        <th className="px-4 py-3 text-right font-semibold">Attendance</th>
                        <th className="px-4 py-3" />
                      </tr>
                    </thead>
                    <tbody>
                      {studentReport.students.map((student) => (
                        <tr key={student.id} className="border-b border-line last:border-0">
                          <td className="px-4 py-3 font-medium text-content">{student.name}</td>
                          <td className="px-4 py-3 text-muted">{student.admissionNo ?? "—"}</td>
                          <td className="px-4 py-3 text-right tabular-nums text-content">{student.present}</td>
                          <td className="px-4 py-3 text-right tabular-nums text-content">{student.absent}</td>
                          <td className="px-4 py-3 text-right tabular-nums text-content">{student.late}</td>
                          <td className="px-4 py-3 text-right tabular-nums text-content">{student.excused}</td>
                          <td className="px-4 py-3 text-right tabular-nums text-content">{student.total}</td>
                          <td className="px-4 py-3 text-right">
                            <span className="badge badge-brand">
                              {formatAttendancePercentage(student.percentage)}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => openStudentDetail(student)}
                              className="btn btn-secondary !px-2.5 !py-1 !text-xs"
                            >
                              View
                            </button>
                          </td>
                        </tr>
                      ))}
                      {studentReport.students.length === 0 && (
                        <tr>
                          <td colSpan={9} className="px-4 py-10 text-center text-sm text-muted">
                            No students in this class.
                          </td>
                        </tr>
                      )}
                    </tbody>
                    <tfoot>
                      <tr className="border-t-2 border-line font-semibold text-content">
                        <td className="px-4 py-3" colSpan={2}>
                          Total
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">{studentReport.totals.present}</td>
                        <td className="px-4 py-3 text-right tabular-nums">{studentReport.totals.absent}</td>
                        <td className="px-4 py-3 text-right tabular-nums">{studentReport.totals.late}</td>
                        <td className="px-4 py-3 text-right tabular-nums">{studentReport.totals.excused}</td>
                        <td className="px-4 py-3 text-right tabular-nums">{studentReport.totals.total}</td>
                        <td className="px-4 py-3 text-right">
                          {formatAttendancePercentage(studentReport.totals.percentage)}
                        </td>
                        <td />
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            </>
          ) : !classesLoading && classes.length === 0 ? (
            <EmptyCard message="Create a class before viewing attendance reports." />
          ) : null}
        </div>
      )}

      <Modal
        open={detailOpen}
        onClose={() => setDetailOpen(false)}
        title="Student attendance detail"
        description={
          detail?.student
            ? `${detail.student.name} · ${classLabel(detail.student.class)}`
            : "Attendance records for the selected report period."
        }
        size="lg"
        footer={
          <button type="button" onClick={() => setDetailOpen(false)} className="btn btn-secondary">
            Close
          </button>
        }
      >
        {detailLoading ? (
          <div className="flex h-36 items-center justify-center">
            <Spinner />
          </div>
        ) : detailError ? (
          <Alert type="error" message={detailError} />
        ) : detail ? (
          <div className="space-y-4">
            <SummaryCards summary={detail.summary} />
            <div className="max-h-[360px] overflow-y-auto rounded-xl border border-line">
              <table className="w-full min-w-[520px] text-left text-sm">
                <thead className="sticky top-0 bg-surface">
                  <tr className="border-b border-line text-xs uppercase tracking-wide text-faint">
                    <th className="px-4 py-3 font-semibold">Date</th>
                    <th className="px-4 py-3 font-semibold">Class</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 font-semibold">Note</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.sessions.map((session) => (
                    <tr key={`${session.id}-${session.date}`} className="border-b border-line last:border-0">
                      <td className="px-4 py-3 text-content">{formatDate(session.date)}</td>
                      <td className="px-4 py-3 text-muted">{classLabel(session.class)}</td>
                      <td className="px-4 py-3">
                        <span className={attendanceStatusBadge(session.status)}>
                          {attendanceStatusLabel(session.status)}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-muted">
                        {session.note || session.sheetNotes || "—"}
                      </td>
                    </tr>
                  ))}
                  {detail.sessions.length === 0 && (
                    <tr>
                      <td colSpan={4} className="px-4 py-10 text-center text-sm text-muted">
                        No attendance recorded in this period.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
};

export default AttendancePage;
