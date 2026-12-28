import { useState } from "react";
import { Link } from "react-router-dom";

import { ConnectPanel, ErrorMessage } from "../../components.js";
import { useDeployment } from "../../context.js";
import { shortAddress } from "../../format.js";
import { friendlyError } from "../../stellar.js";
import { CreateLoan } from "./CreateLoan.js";
import { ManageLoans } from "./ManageLoans.js";
import { ReporterHealth } from "./ReporterHealth.js";

const TABS = {
  loans: { label: "Loan management", Panel: ManageLoans },
  create: { label: "Create loan", Panel: CreateLoan },
  reporter: { label: "Reporter & VRM", Panel: ReporterHealth },
};

export function AdminPage() {
  const { address: wallet, connect, adminToken, adminSignIn, adminSignOut } = useDeployment();
  const [tab, setTab] = useState<keyof typeof TABS>("loans");
  const [error, setError] = useState("");
  if (!wallet) {
    return (
      <ConnectPanel
        eyebrow="Admin workspace"
        title="Manage the lending platform."
        action="Connect admin wallet"
        onAction={() => void connect()}
      >
        <p className="muted">
          Connect a contract admin wallet. Admin sign-in uses SEP-53 message signing.
        </p>
      </ConnectPanel>
    );
  }
  if (!adminToken) {
    const signIn = async () => {
      setError("");
      try {
        await adminSignIn();
      } catch (reason) {
        setError(friendlyError(reason));
      }
    };
    return (
      <ConnectPanel
        eyebrow="Signed admin session"
        title={`Verify ${shortAddress(wallet)}.`}
        action="Sign in as admin"
        onAction={() => void signIn()}
      >
        <p className="muted">
          Sign a single-use, five-minute challenge. The session stays in memory and expires after
          one hour. The contract owner can go straight to{" "}
          <Link to="/admin/owner">owner settings</Link>.
        </p>
        <ErrorMessage>{error}</ErrorMessage>
      </ConnectPanel>
    );
  }
  const { Panel } = TABS[tab];
  return (
    <>
      <section className="page-hero">
        <div>
          <p className="eyebrow">Signed admin workspace</p>
          <h1>Operate with evidence.</h1>
          <p>
            Create loans, manage their lifecycle, inspect VRM health, and keep the reporter funded.
            Signed in as {shortAddress(wallet)}. The admin list is under{" "}
            <Link to="/admin/owner">owner settings</Link>.
          </p>
        </div>
        <button className="secondary-button" onClick={adminSignOut}>
          Sign out
        </button>
      </section>
      <div className="admin-tabs">
        {(Object.keys(TABS) as Array<keyof typeof TABS>).map((name) => (
          <button key={name} className={tab === name ? "active" : ""} onClick={() => setTab(name)}>
            {TABS[name].label}
          </button>
        ))}
      </div>
      <Panel />
    </>
  );
}
