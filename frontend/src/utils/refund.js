const receiptTime = (receipt) => {
  const value = receipt.paidAt ?? receipt.createdAt;
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? 0 : time;
};

export const refundableAmount = (receipt, { editingReceiptId, editingAmount } = {}) => {
  const amount = Number(receipt?.amount) || 0;
  const refunded = Number(receipt?.refundedAmount) || 0;
  const alreadyRefunded =
    String(receipt?.id) === String(editingReceiptId) ? Number(editingAmount) || 0 : 0;
  return Math.max(0, Math.round((amount - refunded + alreadyRefunded) * 100) / 100);
};

export const refundSuggestionForStudent = (
  receipts,
  studentId,
  options = {},
) => {
  if (!studentId) {
    return { receiptId: "", amount: "" };
  }

  const studentReceipts = receipts
    .filter((receipt) => String(receipt.student?.id) === String(studentId))
    .map((receipt, index) => ({ receipt, index }))
    .sort(
      (a, b) =>
        receiptTime(b.receipt) - receiptTime(a.receipt) || b.index - a.index,
    )
    .map(({ receipt }) => receipt);

  if (studentReceipts.length === 0) {
    return { receiptId: "", amount: "" };
  }

  const receipt =
    studentReceipts.find((item) => refundableAmount(item, options) > 0) ??
    studentReceipts[0];
  const remaining = refundableAmount(receipt, options);
  const half = Math.round((remaining / 2) * 100) / 100;

  return {
    receiptId: String(receipt.id),
    amount: remaining > 0 ? String(half) : "",
  };
};
