import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Login from "../pages/Login";

const { login, verifyMfa } = vi.hoisted(() => ({
  login: vi.fn(),
  verifyMfa: vi.fn(),
}));

vi.mock("../auth/auth-context", () => ({
  useAuth: () => ({ login, verifyMfa, isAuthenticated: false, loading: false }),
}));

describe("MFA login screen", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    login.mockResolvedValue({ mfaRequired: true, mfaToken: "challenge-token" });
    verifyMfa.mockResolvedValue({ id: 7 });
  });

  it("asks for a one-time code after a successful password challenge", async () => {
    render(<MemoryRouter initialEntries={["/login"]}><Login /></MemoryRouter>);

    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "finance@example.com" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "Password123!" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    const codeField = await screen.findByLabelText("Verification code");
    expect(login).toHaveBeenCalledWith("finance@example.com", "Password123!");

    fireEvent.change(codeField, { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "Verify and sign in" }));

    await vi.waitFor(() => {
      expect(verifyMfa).toHaveBeenCalledWith("challenge-token", "123456");
    });
  });
});
