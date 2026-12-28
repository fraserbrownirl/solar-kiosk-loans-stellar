import {
  address,
  i128,
  type OperatorLoanView,
  parseToken,
  tokenInputValue,
  u64,
} from "@solar/shared";
import { useState } from "react";

import { api } from "../api.js";
import {
  Amount,
  ConfirmedTransaction,
  ConnectPanel,
  EmptyState,
  ErrorMessage,
  InvoiceTable,
  PhaseBadge,
  Stat,
} from "../components.js";
import { useDeployment } from "../context.js";
import { loanName } from "../format.js";
import { useAction, useRefresh } from "../hooks.js";

export function OperatorPage() {
  const { config, client, address: wallet, connect, submit } = useDeployment();
  const {
    value: loans,
    loading,
    error,
    refresh,
  } = useRefresh(() => (wallet ? api.operatorLoans(wallet) : Promise.resolve([])), wallet);
  const action = useAction(refresh);
  if (!wallet) {
    return (
      <ConnectPanel
        eyebrow="Kiosk operator"
        title="Your solar meter sets your weekly bill."
        action="Connect operator wallet"
        onAction={() => void connect()}
      >
        <p className="muted">
          Connect the operator wallet to see open invoices and make a payment.
        </p>
      </ConnectPanel>
    );
  }
  const pay = (id: string, amount: string) =>
    action.run(id, async () => {
      const payment = i128(parseToken(amount));
      await client.requireTrustline(wallet);
      return (await submit("pay", [address(wallet), u64(id), payment])).hash;
    });
  return (
    <>
      <section className="page-hero">
        <div>
          <p className="eyebrow">Operator workspace</p>
          <h1>Open invoices and repayments.</h1>
          <p>
            Each week’s reported kWh multiplied by your loan rate sets the invoice, up to the loan
            total. Your payments cover the oldest invoices first. Lenders can claim their shares.
          </p>
        </div>
      </section>
      <ErrorMessage>{error}</ErrorMessage>
      <ErrorMessage>{action.error}</ErrorMessage>
      <ConfirmedTransaction hash={action.result} explorerUrl={config.explorerUrl} />
      {loading && <div className="loading">Loading operator loans…</div>}
      {loans?.length === 0 && (
        <EmptyState title="No operator loans">
          This wallet is not assigned as the operator on any current loan.
        </EmptyState>
      )}
      <div className="stack">
        {loans?.map((loan) => (
          <OperatorLoan
            key={loan.id}
            loan={loan}
            code={config.token.code}
            pending={action.pending}
            onPay={(amount) => void pay(loan.id, amount)}
          />
        ))}
      </div>
    </>
  );
}

function OperatorLoan({
  loan,
  code,
  pending,
  onPay,
}: {
  loan: OperatorLoanView;
  code: string;
  pending: string;
  onPay: (amount: string) => void;
}) {
  const [amount, setAmount] = useState("");
  const outstanding = tokenInputValue(loan.arrears);
  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">Loan #{loan.id}</p>
          <h2>{loanName(loan)}</h2>
        </div>
        <PhaseBadge phase={loan.phase} />
      </div>
      <div className="detail-stat-grid">
        <Stat label="Outstanding">
          <Amount value={loan.arrears} code={code} />
        </Stat>
        <Stat label="Total repaid">
          <Amount value={loan.total_paid} code={code} />
        </Stat>
        <Stat label="Open invoices">
          <strong>{loan.open_invoices.length}</strong>
        </Stat>
        <Stat label="Rate">
          <Amount value={loan.terms.rate_per_kwh} code={`${code}/kWh`} />
        </Stat>
      </div>
      {loan.open_invoices.length > 0 && (
        <div style={{ marginBottom: 20 }}>
          <InvoiceTable weeks={loan.open_invoices} code={code} />
        </div>
      )}
      {loan.phase === "Active" && BigInt(loan.arrears) > 0n && (
        <div className="field">
          <label htmlFor={`pay-${loan.id}`}>Payment in {code}</label>
          <div className="input-action">
            <input
              id={`pay-${loan.id}`}
              inputMode="decimal"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              placeholder={outstanding}
            />
            <button className="secondary-button" onClick={() => setAmount(outstanding)}>
              Full outstanding
            </button>
            <button
              className="primary-button"
              disabled={pending !== "" || !amount}
              onClick={() => onPay(amount)}
            >
              {pending === loan.id ? "Paying…" : "Pay"}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
