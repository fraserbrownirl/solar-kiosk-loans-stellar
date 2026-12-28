import { formatKwh, parseToken, tokenInputValue } from "@solar/shared";
import { useState } from "react";

import { invoiceAmount } from "../EnergyInvoice.js";
import { api } from "../api.js";
import { Amount, EmptyState, PhaseBadge } from "../components.js";
import { signTransaction, useApp, walletSession } from "../context.js";
import { useRefresh } from "../hooks.js";
import { address, friendlyError, i128, u64 } from "../stellar.js";

export function OperatorPage() {
  const { config, client, address: walletAddress, connect } = useApp();
  const {
    value: loans,
    loading,
    error,
    refresh,
  } = useRefresh(
    () => (walletAddress ? api.operatorLoans(walletAddress) : Promise.resolve([])),
    [walletAddress],
  );
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [pending, setPending] = useState("");
  const [actionError, setActionError] = useState("");
  const [hash, setHash] = useState("");
  if (!config || !client) return <div className="loading">Loading deployment configuration…</div>;
  if (!walletAddress)
    return (
      <div className="panel connect-panel">
        <p className="eyebrow">Kiosk operator</p>
        <h1>Your solar meter sets your weekly bill.</h1>
        <p className="muted">
          Connect the operator wallet to see open invoices and make a payment.
        </p>
        <button className="primary-button" onClick={() => void connect()}>
          Connect operator wallet
        </button>
      </div>
    );
  const pay = async (id: string) => {
    setPending(id);
    setActionError("");
    try {
      await client.checkAccountAndTrustline(walletAddress);
      const amount = parseToken(amounts[id] ?? "");
      const { hash: confirmed } = await client.submit(
        walletSession(walletAddress),
        signTransaction,
        "pay",
        [address(walletAddress), u64(id), i128(amount)],
      );
      setHash(confirmed);
      setAmounts((current) => ({ ...current, [id]: "" }));
      await refresh();
    } catch (reason) {
      setActionError(friendlyError(reason));
    } finally {
      setPending("");
    }
  };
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
      {error && <div className="form-error">{error}</div>}
      {actionError && <div className="form-error">{actionError}</div>}
      {hash && (
        <div className="form-success">
          Payment confirmed.{" "}
          <a href={`${config.explorerUrl}/tx/${hash}`} target="_blank" rel="noreferrer">
            View transaction ↗
          </a>
        </div>
      )}
      {loading ? (
        <div className="loading">Loading operator loans…</div>
      ) : loans?.length ? (
        <div className="stack">
          {loans.map((loan) => {
            const defaultAmount = amounts[loan.id] ?? "";
            return (
              <section className="panel" key={loan.id}>
                <div className="panel-heading">
                  <div>
                    <p className="eyebrow">Loan #{loan.id}</p>
                    <h2>{loan.display_name || `Solar kiosk #${loan.id}`}</h2>
                  </div>
                  <PhaseBadge phase={loan.phase} />
                </div>
                <div className="detail-stat-grid">
                  <div className="detail-stat">
                    <small>Outstanding</small>
                    <Amount value={loan.arrears} code={config.token.code} />
                  </div>
                  <div className="detail-stat">
                    <small>Total repaid</small>
                    <Amount value={loan.total_paid} code={config.token.code} />
                  </div>
                  <div className="detail-stat">
                    <small>Open invoices</small>
                    <strong>{loan.open_invoices.length}</strong>
                  </div>
                  <div className="detail-stat">
                    <small>Rate</small>
                    <Amount value={loan.terms.rate_per_kwh} code={`${config.token.code}/kWh`} />
                  </div>
                </div>
                {loan.open_invoices.length > 0 && (
                  <div style={{ overflowX: "auto", marginBottom: 20 }}>
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Week</th>
                          <th>Solar production</th>
                          <th>Due</th>
                          <th>Paid</th>
                          <th>Outstanding</th>
                        </tr>
                      </thead>
                      <tbody>
                        {loan.open_invoices.map((week) => (
                          <tr key={week.week}>
                            <td>
                              {new Date(week.week * 1000).toLocaleDateString(undefined, {
                                timeZone: "UTC",
                              })}
                            </td>
                            <td>{formatKwh(week.wh_total, 3)} kWh</td>
                            <td>{invoiceAmount(week.due)}</td>
                            <td>{invoiceAmount(week.paid)}</td>
                            <td>
                              {invoiceAmount(week.outstanding)} {config.token.code}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                {loan.phase === "Active" && BigInt(loan.arrears) > 0n && (
                  <div className="field">
                    <label htmlFor={`pay-${loan.id}`}>Payment in {config.token.code}</label>
                    <div className="input-action">
                      <input
                        id={`pay-${loan.id}`}
                        inputMode="decimal"
                        value={defaultAmount}
                        onChange={(event) =>
                          setAmounts((current) => ({ ...current, [loan.id]: event.target.value }))
                        }
                        placeholder={tokenInputValue(loan.arrears)}
                      />
                      <button
                        className="secondary-button"
                        onClick={() =>
                          setAmounts((current) => ({
                            ...current,
                            [loan.id]: tokenInputValue(loan.arrears),
                          }))
                        }
                      >
                        Full outstanding
                      </button>
                      <button
                        className="primary-button"
                        disabled={pending !== "" || !defaultAmount}
                        onClick={() => void pay(loan.id)}
                      >
                        {pending === loan.id ? "Paying…" : "Pay"}
                      </button>
                    </div>
                  </div>
                )}
              </section>
            );
          })}
        </div>
      ) : (
        <EmptyState title="No operator loans">
          This wallet is not assigned as the operator on any current loan.
        </EmptyState>
      )}
    </>
  );
}
