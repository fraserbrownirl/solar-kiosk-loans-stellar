import type { LoanView } from "@solar/shared";
import { scValToNative } from "@stellar/stellar-sdk";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../../api.js";
import { HASH, loanView, OTHER_WALLET, renderPage, WALLET } from "../../testing.js";
import { AdminPage } from "./AdminPage.js";

vi.mock("../../api.js");

const signedIn = { adminToken: "token" };
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

describe("AdminPage", () => {
  beforeEach(() => {
    vi.mocked(api.loans).mockResolvedValue([]);
    vi.mocked(api.checkVrm).mockResolvedValue({ accessible: true, location: null });
  });

  it("asks for a wallet, then a signature, and explains a refusal", async () => {
    renderPage(<AdminPage />, { app: { address: "" } });
    expect(screen.getByRole("button", { name: "Connect admin wallet" })).toBeInTheDocument();
    const adminSignIn = vi.fn(() => Promise.reject(new Error("Wallet is not a contract admin")));
    renderPage(<AdminPage />, { app: { adminSignIn } });
    press("Sign in as admin");
    expect(await screen.findByRole("alert")).toHaveTextContent("not a contract admin");
  });

  describe("loan management", () => {
    const show = (loan: Partial<LoanView>) => {
      vi.mocked(api.loans).mockResolvedValue([loanView({ manager: WALLET, ...loan })]);
      return renderPage(<AdminPage />, { app: signedIn });
    };

    it("disburses after checking that both parties can hold the token", async () => {
      const { app, client } = show({ phase: "Funded" });
      fireEvent.click(await screen.findByRole("button", { name: "Disburse principal" }));
      expect(await screen.findByText(`Loan #1 disbursed. ${HASH}`)).toBeInTheDocument();
      expect(client.requireTrustline).toHaveBeenCalledTimes(2);
      expect(app.submit).toHaveBeenCalledWith("disburse", expect.anything());
    });

    it("activates from a UTC midnight", async () => {
      const { app } = show({ phase: "Disbursed" });
      await screen.findByText("Activate & backfill");
      type("First day for loan 1", "2026-01-05");
      press("Activate & backfill");
      await screen.findByText(/activated/);
      const [, args] = app.submit.mock.calls[0]!;
      expect(args.map((value) => scValToNative(value) as unknown)).toEqual([1n, 1_767_571_200n]);
    });

    it("queues a report", async () => {
      show({ phase: "Active" });
      await screen.findByText("Queue daily report");
      type("Report day for loan 1", "2026-01-05");
      press("Queue daily report");
      await screen.findByText(/joined the reporter queue/);
      expect(api.queueReport).toHaveBeenCalledWith("token", "1", 1_767_571_200);
    });

    it("hides actions that the contract would refuse from this wallet", async () => {
      show({ phase: "Funded", manager: OTHER_WALLET });
      await screen.findByText("Kibera Solar Hub");
      expect(screen.queryByRole("button", { name: "Disburse principal" })).toBeNull();
    });
  });

  describe("loan creation", () => {
    const show = () => {
      const { app } = renderPage(<AdminPage />, { app: signedIn });
      app.submit.mockResolvedValue({ hash: HASH, result: 7n });
      press("Create loan");
      type("Display name", "Nakuru kiosk");
      type("Supplier address", OTHER_WALLET);
      type("Operator address", WALLET);
      type("Funding deadline", "2030-01-01T00:00");
      return app;
    };

    it("creates the loan with exact terms and saves its details", async () => {
      const app = show();
      type("Energy data", "simulation");
      press("Create on Stellar");
      expect(await screen.findByText(`Loan #7 created. ${HASH}`)).toBeInTheDocument();
      const terms = scValToNative(app.submit.mock.calls[0]![1][1]!) as Record<string, unknown>;
      expect(terms).toMatchObject({
        principal: 50_000_000n,
        return_bps: 1000,
        rate_per_kwh: 100_000n,
        reporter: OTHER_WALLET,
      });
      expect(api.saveMetadata).toHaveBeenCalledWith(
        "token",
        "7",
        expect.objectContaining({ display_name: "Nakuru kiosk", data_source: "simulation" }),
      );
      expect(screen.getByLabelText("Display name")).toHaveValue("");
    });

    it("saves details again instead of creating the loan twice", async () => {
      vi.mocked(api.saveMetadata).mockRejectedValueOnce(new Error("API is down"));
      const app = show();
      press("Create on Stellar");
      expect(await screen.findByRole("alert")).toHaveTextContent("Loan #7 was created on Stellar");
      expect(screen.queryByRole("button", { name: "Create on Stellar" })).toBeNull();
      press("Save details again (#7)");
      expect(await screen.findByText("Details saved for loan #7.")).toBeInTheDocument();
      expect(app.submit).toHaveBeenCalledOnce();
    });

    it.each([
      ["Supplier address", "not-an-account", "valid Stellar accounts"],
      ["Funding deadline", "", "Choose a funding deadline"],
      ["Fixed return (%)", "101", "between 0% and 100%"],
      ["Principal (USDC)", "five", "amount"],
    ])("checks %s before asking the wallet", async (label, value, message) => {
      const app = show();
      type(label, value);
      press("Create on Stellar");
      expect((await screen.findByRole("alert")).textContent).toMatch(new RegExp(message, "i"));
      expect(app.submit).not.toHaveBeenCalled();
    });

    it("fills in the location Victron holds, and drops it when the site changes", async () => {
      show();
      press("Check VRM access");
      expect(await screen.findByText(/Victron has no location/)).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: /Check the pin/ })).toBeNull();

      const location = { latitude: -0.14653, longitude: 34.12924 };
      vi.mocked(api.checkVrm).mockResolvedValue({ accessible: true, location });
      press("Check VRM access");
      expect(await screen.findByText(/filled in from Victron/)).toBeInTheDocument();
      expect(screen.getByLabelText("Latitude (optional)")).toHaveValue("-0.14653");
      expect(screen.getByRole("link", { name: /Check the pin/ })).toHaveAttribute(
        "href",
        expect.stringContaining("q=-0.14653,34.12924"),
      );

      type("VRM site ID", "42");
      expect(screen.getByLabelText("Latitude (optional)")).toHaveValue("");
      expect(screen.getByLabelText("Longitude (optional)")).toHaveValue("");
    });

    it("does not create a loan whose VRM site cannot be read", async () => {
      vi.mocked(api.checkVrm).mockRejectedValue(new Error("VRM installation is not readable"));
      const app = show();
      press("Create on Stellar");
      expect(await screen.findByRole("alert")).toHaveTextContent("not readable");
      expect(app.submit).not.toHaveBeenCalled();
    });
  });

  it("shows the reporter's balance and problems", async () => {
    vi.mocked(api.reporter).mockResolvedValue({
      address: OTHER_WALLET,
      xlm_balance: "50000000",
      failures: [
        {
          id: 1,
          kind: "report",
          loan_id: "4",
          day: 0,
          week: null,
          last_error: "Reporter XLM balance is too low",
          updated_at: "2026-01-01T00:00:00Z",
        },
      ],
    });
    renderPage(<AdminPage />, { app: signedIn });
    press("Reporter & VRM");
    await waitFor(() => expect(screen.getByText("5.00 XLM")).toBeInTheDocument());
    expect(screen.getByText("Reporter XLM balance is too low")).toBeInTheDocument();
  });
});
