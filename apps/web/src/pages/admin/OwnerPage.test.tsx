import { scValToNative } from "@stellar/stellar-sdk";
import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { OTHER_WALLET, renderPage, WALLET } from "../../testing.js";
import { OwnerPage, parseAdmins } from "./OwnerPage.js";

const LIST = "1–10 addresses, one per line";

describe("OwnerPage", () => {
  it("starts from the current admins, so saving never drops one by accident", async () => {
    const { app } = renderPage(<OwnerPage />);
    const list = await screen.findByLabelText(LIST);
    expect(list).toHaveValue(OTHER_WALLET);
    fireEvent.change(list, { target: { value: `${OTHER_WALLET}\n${WALLET}` } });
    fireEvent.click(screen.getByRole("button", { name: "Replace admin list" }));
    await screen.findByText(/Transaction confirmed/);
    const [method, args] = app.submit.mock.calls[0]!;
    expect(method).toBe("set_admins");
    expect(scValToNative(args[0]!)).toEqual([OTHER_WALLET, WALLET]);
  });

  it("is read-only for everyone else", async () => {
    renderPage(<OwnerPage />, { app: { address: OTHER_WALLET } });
    expect(await screen.findByLabelText(LIST)).toHaveAttribute("readonly");
    expect(screen.getByRole("button")).toBeDisabled();
  });
});

describe("parseAdmins", () => {
  it("accepts one to ten distinct accounts", () => {
    expect(parseAdmins(` ${WALLET},\n${OTHER_WALLET} `)).toEqual([WALLET, OTHER_WALLET]);
    for (const invalid of ["", "nonsense", `${WALLET} ${WALLET}`]) {
      expect(() => parseAdmins(invalid)).toThrow("distinct, valid Stellar addresses");
    }
  });
});
