import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { shortAddress } from "./format.js";
import { Layout } from "./Layout.js";
import { renderPage, WALLET } from "./testing.js";

describe("Layout", () => {
  it("waits for the deployment configuration, and says when it cannot be loaded", () => {
    renderPage(<Layout />, { app: { config: null, client: null } });
    expect(screen.getByText(/Loading deployment configuration/)).toBeInTheDocument();
    renderPage(<Layout />, { app: { config: null, client: null, error: "API is down" } });
    expect(screen.getByRole("alert")).toHaveTextContent("API is down");
  });

  it("names the network and disconnects the wallet", () => {
    const { app } = renderPage(<Layout />);
    expect(screen.getByText("Stellar Testnet")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: shortAddress(WALLET) }));
    expect(app.disconnect).toHaveBeenCalled();
  });
});
