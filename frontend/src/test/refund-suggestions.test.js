import { describe, expect, it } from "vitest";
import { refundableAmount, refundSuggestionForStudent } from "../utils/refund";

const receipt = (overrides) => ({
  id: 1,
  amount: 1000,
  refundedAmount: 0,
  paidAt: "2026-11-01T00:00:00.000Z",
  student: { id: 7 },
  ...overrides,
});

describe("refund suggestions", () => {
  it("selects the student's most recent receipt and half of its refundable amount", () => {
    const suggestion = refundSuggestionForStudent(
      [
        receipt({ id: 1, amount: 1000, paidAt: "2026-10-01T00:00:00.000Z" }),
        receipt({ id: 2, amount: 800, paidAt: "2026-11-15T00:00:00.000Z" }),
        receipt({ id: 3, student: { id: 9 }, paidAt: "2026-11-20T00:00:00.000Z" }),
      ],
      7,
    );

    expect(suggestion).toEqual({ receiptId: "2", amount: "400" });
  });

  it("uses the remaining amount when a receipt was partially refunded", () => {
    const suggestion = refundSuggestionForStudent(
      [receipt({ amount: 1000, refundedAmount: 300 })],
      7,
    );

    expect(suggestion).toEqual({ receiptId: "1", amount: "350" });
  });

  it("skips fully refunded receipts when an older receipt can still be refunded", () => {
    const suggestion = refundSuggestionForStudent(
      [
        receipt({ id: 1, amount: 500, paidAt: "2026-10-01T00:00:00.000Z" }),
        receipt({
          id: 2,
          amount: 800,
          refundedAmount: 800,
          paidAt: "2026-11-15T00:00:00.000Z",
        }),
      ],
      7,
    );

    expect(suggestion).toEqual({ receiptId: "1", amount: "250" });
  });

  it("adds the refund being edited back when calculating the remaining amount", () => {
    expect(
      refundableAmount(
        receipt({ id: 4, amount: 1000, refundedAmount: 400 }),
        { editingReceiptId: "4", editingAmount: 200 },
      ),
    ).toBe(800);
  });

  it("clears the suggestion when the student has no receipts", () => {
    expect(refundSuggestionForStudent([], 7)).toEqual({
      receiptId: "",
      amount: "",
    });
  });
});
