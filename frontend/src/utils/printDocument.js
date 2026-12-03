import { formatDateTime, formatCurrency, formatDate } from "./format";
import {
  attendanceStatusLabel,
  classLabel,
  formatAttendancePercentage,
  periodLabel,
  summarizeAttendance,
} from "./attendance";

const PRINT_STYLES = `
  * { box-sizing: border-box; }
  body { margin: 0; color: #111827; font: 14px/1.5 Arial, sans-serif; }
  .sheet { max-width: 760px; margin: 36px auto; padding: 40px; border: 1px solid #d1d5db; }
  .brand { color: #0f766e; font-size: 13px; font-weight: 700; letter-spacing: .12em; text-transform: uppercase; }
  h1 { margin: 28px 0 4px; font-size: 25px; }
  .subtitle, .muted { color: #6b7280; }
  .reference { margin-top: 20px; padding: 12px 0; border-top: 1px solid #e5e7eb; border-bottom: 1px solid #e5e7eb; }
  .recipient { margin: 24px 0; }
  .recipient-label { margin-bottom: 3px; color: #6b7280; font-size: 11px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; }
  .recipient-name { font-size: 17px; font-weight: 700; }
  .detail { color: #4b5563; font-size: 12px; }
  table { width: 100%; border-collapse: collapse; }
  td { padding: 11px 0; border-bottom: 1px solid #e5e7eb; }
  td:last-child { text-align: right; }
  tr.total td { padding-top: 16px; border-bottom: 0; color: #0f766e; font-size: 17px; font-weight: 700; }
  .note { margin-top: 22px; color: #4b5563; font-size: 12px; }
  .signatures { display: flex; justify-content: space-between; gap: 48px; margin-top: 64px; }
  .signature { width: 45%; padding-top: 8px; border-top: 1px solid #9ca3af; color: #6b7280; font-size: 11px; }
  .footer { margin-top: 36px; color: #6b7280; font-size: 11px; text-align: center; }
  @media print {
    @page { margin: 16mm; }
    .sheet { max-width: none; margin: 0; padding: 0; border: 0; }
  }
`;

const TABLE_STYLES = `
  .meta { display: flex; flex-wrap: wrap; gap: 12px 30px; margin: 20px 0 6px; padding: 14px 0; border-top: 1px solid #e5e7eb; border-bottom: 1px solid #e5e7eb; }
  .meta-item { min-width: 120px; color: #4b5563; font-size: 12px; }
  .meta-label { display: block; margin-bottom: 2px; color: #6b7280; font-size: 10px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; }
  .attendance-table { margin-top: 18px; }
  .attendance-table th { padding: 8px 10px; border-bottom: 2px solid #d1d5db; color: #4b5563; font-size: 10px; letter-spacing: .06em; text-align: left; text-transform: uppercase; }
  .attendance-table td { padding: 8px 10px; border-bottom: 1px solid #e5e7eb; font-size: 12px; text-align: left; vertical-align: top; }
  .attendance-table td:last-child { text-align: left; }
  .attendance-table tfoot td { border-top: 2px solid #d1d5db; border-bottom: 0; font-weight: 700; }
  .summary-grid { display: flex; flex-wrap: wrap; gap: 10px 26px; margin-top: 18px; padding: 12px 0; border-top: 1px solid #e5e7eb; }
  .summary-item { min-width: 92px; }
  .summary-label { display: block; color: #6b7280; font-size: 10px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; }
  .summary-value { color: #111827; font-size: 15px; font-weight: 700; }
`;

const appendText = (document, parent, tag, text, className) => {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.textContent = text ?? "";
  parent.append(element);
  return element;
};

export const openPrintWindow = () =>
  window.open("", "_blank", "popup,width=800,height=760");

export const printDocument = (data, printWindow = openPrintWindow()) => {
  if (!printWindow) return false;

  printWindow.opener = null;
  const document = printWindow.document;
  document.title = data.title;

  const charset = document.createElement("meta");
  charset.charset = "UTF-8";
  const style = document.createElement("style");
  style.textContent = PRINT_STYLES;
  document.head.replaceChildren(charset, style);
  document.body.replaceChildren();

  const sheet = appendText(document, document.body, "main", "", "sheet");
  appendText(document, sheet, "div", "Jahan FMS", "brand");
  appendText(document, sheet, "h1", data.title);
  if (data.subtitle) appendText(document, sheet, "p", data.subtitle, "subtitle");

  const reference = appendText(document, sheet, "div", "", "reference");
  appendText(document, reference, "strong", data.referenceLabel ?? "Reference");
  appendText(
    document,
    reference,
    "span",
    ` ${data.reference ?? "—"}  |  Date and time: ${data.date ?? "—"}`,
  );

  const recipient = appendText(document, sheet, "section", "", "recipient");
  appendText(document, recipient, "div", data.recipientLabel ?? "Recipient", "recipient-label");
  appendText(document, recipient, "div", data.recipientName ?? "—", "recipient-name");
  (data.recipientDetails ?? []).forEach((detail) =>
    appendText(document, recipient, "div", detail, "detail"),
  );

  const table = document.createElement("table");
  const body = document.createElement("tbody");
  (data.rows ?? []).forEach((row) => {
    const tableRow = document.createElement("tr");
    if (row.total) tableRow.className = "total";
    appendText(document, tableRow, "td", row.label);
    appendText(document, tableRow, "td", row.value);
    body.append(tableRow);
  });
  table.append(body);
  sheet.append(table);

  if (data.note) appendText(document, sheet, "p", data.note, "note");

  const signatures = appendText(document, sheet, "div", "", "signatures");
  (data.signatures ?? ["Received by", "Authorized by"]).forEach((label) =>
    appendText(document, signatures, "div", label, "signature"),
  );
  if (data.footer) appendText(document, sheet, "p", data.footer, "footer");

  printWindow.focus();
  printWindow.print();
  return true;
};

const printTableDocument = (data, printWindow = openPrintWindow()) => {
  if (!printWindow) return false;

  printWindow.opener = null;
  const document = printWindow.document;
  document.title = data.title;

  const charset = document.createElement("meta");
  charset.charset = "UTF-8";
  const style = document.createElement("style");
  style.textContent = `${PRINT_STYLES}\n${TABLE_STYLES}`;
  document.head.replaceChildren(charset, style);
  document.body.replaceChildren();

  const sheet = appendText(document, document.body, "main", "", "sheet");
  appendText(document, sheet, "div", "Jahan FMS", "brand");
  appendText(document, sheet, "h1", data.title);
  if (data.subtitle) appendText(document, sheet, "p", data.subtitle, "subtitle");

  if (data.meta?.length) {
    const meta = appendText(document, sheet, "div", "", "meta");
    for (const item of data.meta) {
      const group = appendText(document, meta, "div", "", "meta-item");
      appendText(document, group, "span", item.label, "meta-label");
      appendText(document, group, "span", item.value);
    }
  }

  const table = appendText(document, sheet, "table", "", "attendance-table");
  if (data.columns?.length) {
    const head = document.createElement("thead");
    const headRow = document.createElement("tr");
    for (const column of data.columns) appendText(document, headRow, "th", column);
    head.append(headRow);
    table.append(head);
  }

  const body = document.createElement("tbody");
  for (const row of data.rows ?? []) {
    const tableRow = document.createElement("tr");
    for (const value of row) appendText(document, tableRow, "td", value ?? "—");
    body.append(tableRow);
  }
  table.append(body);

  if (data.footerRows?.length) {
    const foot = document.createElement("tfoot");
    for (const row of data.footerRows) {
      const tableRow = document.createElement("tr");
      for (const value of row) appendText(document, tableRow, "td", value ?? "");
      foot.append(tableRow);
    }
    table.append(foot);
  }

  if (data.summary?.length) {
    const summary = appendText(document, sheet, "div", "", "summary-grid");
    for (const item of data.summary) {
      const group = appendText(document, summary, "div", "", "summary-item");
      appendText(document, group, "span", item.label, "summary-label");
      appendText(document, group, "span", item.value, "summary-value");
    }
  }

  if (data.note) appendText(document, sheet, "p", data.note, "note");

  if (data.signatures?.length) {
    const signatures = appendText(document, sheet, "div", "", "signatures");
    data.signatures.forEach((label) =>
      appendText(document, signatures, "div", label, "signature"),
    );
  }
  if (data.footer) appendText(document, sheet, "p", data.footer, "footer");

  printWindow.focus();
  printWindow.print();
  return true;
};

export const printAttendanceSheet = (sheet, printWindow) => {
  const rows = sheet.students ?? [];
  const summary = summarizeAttendance(rows);
  return printTableDocument(
    {
      title: "Daily attendance sheet",
      subtitle: classLabel(sheet.class),
      meta: [
        { label: "Date", value: formatDate(sheet.date) },
        { label: "Period", value: periodLabel(sheet.period) },
        {
          label: "Marked by",
          value: sheet.session?.markedBy?.name ?? "Not saved yet",
        },
        { label: "Students", value: String(rows.length) },
      ],
      columns: ["#", "Admission no.", "Student", "Status", "Note"],
      rows: rows.map((student, index) => [
        String(index + 1),
        student.admissionNo ?? "—",
        student.name,
        attendanceStatusLabel(student.status),
        student.note || "—",
      ]),
      summary: [
        { label: "Present", value: String(summary.present) },
        { label: "Absent", value: String(summary.absent) },
        { label: "Late", value: String(summary.late) },
        { label: "Excused", value: String(summary.excused) },
        { label: "Attendance", value: formatAttendancePercentage(summary.percentage) },
      ],
      note: sheet.notes,
      signatures: ["Class teacher", "Authorized by"],
    },
    printWindow,
  );
};

export const printAttendanceClassReport = (report, printWindow) => {
  const classes = report.classes ?? [];
  const totals = classes.reduce(
    (sum, item) => ({
      sessions: sum.sessions + item.sessionCount,
      present: sum.present + item.present,
      absent: sum.absent + item.absent,
      late: sum.late + item.late,
      excused: sum.excused + item.excused,
      total: sum.total + item.total,
    }),
    { sessions: 0, present: 0, absent: 0, late: 0, excused: 0, total: 0 },
  );
  const attended = totals.present + totals.late;
  const percentage = totals.total
    ? Math.round((attended / totals.total) * 1000) / 10
    : 0;

  return printTableDocument(
    {
      title: "Class attendance summary",
      subtitle: `${formatDate(report.period.from)} – ${formatDate(report.period.to)}`,
      columns: ["Class", "Sheets", "Present", "Absent", "Late", "Excused", "Attendance"],
      rows: classes.map((item) => [
        classLabel(item),
        String(item.sessionCount),
        String(item.present),
        String(item.absent),
        String(item.late),
        String(item.excused),
        formatAttendancePercentage(item.percentage),
      ]),
      footerRows: [
        [
          "All classes",
          String(totals.sessions),
          String(totals.present),
          String(totals.absent),
          String(totals.late),
          String(totals.excused),
          formatAttendancePercentage(percentage),
        ],
      ],
      signatures: ["Academic coordinator", "Authorized by"],
    },
    printWindow,
  );
};

export const printAttendanceStudentReport = (report, printWindow) =>
  printTableDocument(
    {
      title: "Student attendance report",
      subtitle: classLabel(report.class),
      meta: [{ label: "Period", value: `${formatDate(report.period.from)} – ${formatDate(report.period.to)}` }],
      columns: ["Admission no.", "Student", "Present", "Absent", "Late", "Excused", "Total", "Attendance"],
      rows: (report.students ?? []).map((student) => [
        student.admissionNo ?? "—",
        student.name,
        String(student.present),
        String(student.absent),
        String(student.late),
        String(student.excused),
        String(student.total),
        formatAttendancePercentage(student.percentage),
      ]),
      footerRows: report.totals
        ? [[
            "",
            "Total",
            String(report.totals.present),
            String(report.totals.absent),
            String(report.totals.late),
            String(report.totals.excused),
            String(report.totals.total),
            formatAttendancePercentage(report.totals.percentage),
          ]]
        : [],
      signatures: ["Class teacher", "Authorized by"],
    },
    printWindow,
  );

export const printFeeReceipt = (receipt, printWindow) =>
  printDocument(
    {
      title: "Student fee receipt",
      subtitle: "Payment received",
      referenceLabel: "Receipt number",
      reference: receipt.number,
      date: formatDateTime(receipt.paidAt),
      recipientLabel: "Received from",
      recipientName: receipt.student?.name ?? "Student",
      recipientDetails: receipt.student?.admissionNo
        ? [`Admission number: ${receipt.student.admissionNo}`]
        : [],
      rows: [
        { label: "Fee", value: receipt.feeType?.name ?? "Student fees" },
        ...(receipt.discountAmount > 0
          ? [{ label: "Plan discount (total)", value: formatCurrency(receipt.discountAmount) }]
          : []),
        { label: "Amount received", value: formatCurrency(receipt.amount), total: true },
      ],
      note: receipt.notes || "Thank you. Please retain this receipt for your records.",
      signatures: ["Cashier", "Student / guardian"],
    },
    printWindow,
  );

export const printSalaryVoucher = (payment, printWindow) =>
  printDocument(
    {
      title: "Salary payment voucher",
      subtitle: "Staff salary payment",
      referenceLabel: "Voucher number",
      reference: `SV-${String(payment.id).padStart(6, "0")}`,
      date: formatDateTime(payment.paidOn),
      recipientLabel: "Paid to",
      recipientName: payment.staff?.name ?? "Staff member",
      recipientDetails: [
        payment.staff?.staffNo ? `Staff number: ${payment.staff.staffNo}` : "",
        payment.staff?.designation ? `Designation: ${payment.staff.designation}` : "",
      ].filter(Boolean),
      rows: [
        { label: "Salary month", value: payment.periodMonth },
        { label: "Amount paid", value: formatCurrency(payment.amount), total: true },
      ],
      note: payment.notes || "Please retain this voucher as proof of salary payment.",
      signatures: ["Paid by", "Staff member"],
    },
    printWindow,
  );
