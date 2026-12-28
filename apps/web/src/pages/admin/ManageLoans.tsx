import { type LoanView, u64 } from "@solar/shared";
import { useState } from "react";

import { api } from "../../api.js";
import { Amount, ErrorMessage, PhaseBadge, Stat } from "../../components.js";
import { useDeployment } from "../../context.js";
import { loanName, shortAddress } from "../../format.js";
import { useAction, useRefresh } from "../../hooks.js";

const utcMidnight = (date: string) => Date.parse(`${date}T00:00:00Z`) / 1000;

export function ManageLoans() {
  const { value: loans, loading, error, refresh } = useRefresh(api.loans);
  const action = useAction(refresh);
  return (
    <>
      <ErrorMessage>{error}</ErrorMessage>
      <ErrorMessage>{action.error}</ErrorMessage>
      {action.result && <div className="form-success">{action.result}</div>}
      {loading && <div className="loading">Loading loans…</div>}
      <div className="stack">
        {loans?.map((loan) => (
          <ManagedLoan key={loan.id} loan={loan} action={action} />
        ))}
      </div>
    </>
  );
}

function ManagedLoan({ loan, action }: { loan: LoanView; action: ReturnType<typeof useAction> }) {
  const { config, client, address: wallet, adminToken, submit } = useDeployment();
  const { id, terms } = loan;
  const { code } = config.token;

  const disburse = () =>
    action.run("disburse", async () => {
      await Promise.all([
        client.requireTrustline(terms.supplier),
        client.requireTrustline(terms.operator),
      ]);
      const { hash } = await submit("disburse", [u64(id)]);
      return `Loan #${id} disbursed. ${hash}`;
    });
  const activate = (date: string) =>
    action.run("activate", async () => {
      const { hash } = await submit("activate", [u64(id), u64(utcMidnight(date))]);
      return `Loan #${id} activated. ${hash}`;
    });
  const queueReport = (date: string) =>
    action.run("report", async () => {
      await api.queueReport(adminToken, id, utcMidnight(date));
      return `The report for ${date} joined the reporter queue`;
    });

  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">
            Loan #{id} · Manager {shortAddress(loan.manager)}
          </p>
          <h2>{loanName(loan)}</h2>
        </div>
        <PhaseBadge phase={loan.phase} />
      </div>
      <div className="detail-stat-grid">
        <Stat label="Raised">
          <Amount value={loan.raised} code={code} />
        </Stat>
        <Stat label="Arrears">
          <Amount value={loan.arrears} code={code} />
        </Stat>
        <Stat label="VRM site">
          <strong>{loan.vrm_site_id}</strong>
        </Stat>
        <Stat label="Last VRM data">
          <strong>
            {loan.last_vrm_data_at
              ? new Date(loan.last_vrm_data_at * 1000).toLocaleDateString()
              : "No data"}
          </strong>
        </Stat>
      </div>
      <ErrorMessage>{loan.vrm_error}</ErrorMessage>
      {/* The contract accepts these calls from the loan's manager only. */}
      {loan.manager === wallet && (
        <div className="action-row">
          {loan.phase === "Funded" && (
            <button
              className="primary-button"
              disabled={action.busy}
              onClick={() => void disburse()}
            >
              Disburse principal
            </button>
          )}
          {loan.phase === "Disbursed" && (
            <DateAction
              label={`First day for loan ${id}`}
              action="Activate & backfill"
              disabled={action.busy}
              onSubmit={(date) => void activate(date)}
            />
          )}
          {loan.phase === "Active" && (
            <DateAction
              label={`Report day for loan ${id}`}
              action="Queue daily report"
              disabled={action.busy}
              onSubmit={(date) => void queueReport(date)}
            />
          )}
        </div>
      )}
    </section>
  );
}

function DateAction({
  label,
  action,
  disabled,
  onSubmit,
}: {
  label: string;
  action: string;
  disabled: boolean;
  onSubmit: (date: string) => void;
}) {
  const [date, setDate] = useState("");
  return (
    <>
      <input
        type="date"
        aria-label={label}
        value={date}
        onChange={(event) => setDate(event.target.value)}
      />
      <button
        className="primary-button"
        disabled={disabled || !date}
        onClick={() => onSubmit(date)}
      >
        {action}
      </button>
    </>
  );
}
