import { formatKwh, formatToken, parseToken, percentage, tokenInputValue } from "@solar/shared";
import { useState } from "react";
import { useParams } from "react-router-dom";

import { EnergyInvoice, invoiceAmount } from "../EnergyInvoice.js";
import { api } from "../api.js";
import {
  Amount,
  DataSourceBadge,
  EnergyChart,
  PhaseBadge,
  Progress,
  shortAddress,
  TransactionLink,
} from "../components.js";
import { VictronProof } from "../VictronProof.js";
import { signTransaction, useApp, walletSession } from "../context.js";
import { useRefresh } from "../hooks.js";
import { address, friendlyError, i128, u64 } from "../stellar.js";

export function LoanPage() {
  const { id = "" } = useParams();
  const { config, client, address: walletAddress } = useApp();
  const { value, loading, error, refresh } = useRefresh(
    () => Promise.all([api.loan(id), api.reports(id), api.weeks(id)]),
    [id],
  );
  const [amount, setAmount] = useState("");
  const [pending, setPending] = useState("");
  const [actionError, setActionError] = useState("");
  const [hash, setHash] = useState("");
  if (!config || !client) return <div className="loading">Loading deployment configuration…</div>;
  if (loading && !value) return <div className="loading">Loading loan from Stellar…</div>;
  if (!value) return <div className="form-error">{error || "Loan not found"}</div>;
  const [loan, reports, weeks] = value;
  const latestReport = reports[0];
  const code = config.token.code;
  const remaining = BigInt(loan.terms.principal) - BigInt(loan.raised);
  const fundingOpen = loan.phase === "Funding";
  const refundAvailable =
    loan.phase === "Refunding" || (fundingOpen && loan.terms.funding_deadline * 1000 < Date.now());

  const run = async (
    name: string,
    action: () => Promise<{ hash: string; result?: unknown } | string>,
  ) => {
    setPending(name);
    setActionError("");
    setHash("");
    try {
      const result = await action();
      setHash(typeof result === "string" ? result : result.hash);
      await refresh();
    } catch (reason) {
      setActionError(friendlyError(reason));
    } finally {
      setPending("");
    }
  };
  const contribute = () =>
    run("contribute", async () => {
      if (!walletAddress) throw new Error("Connect a lender wallet first");
      await client.checkAccountAndTrustline(walletAddress);
      const baseUnits = parseToken(amount);
      if (baseUnits <= 0n || baseUnits > remaining)
        throw new Error(`Enter an amount up to ${formatToken(remaining, 7)} ${code}`);
      return client.submit(walletSession(walletAddress), signTransaction, "contribute", [
        address(walletAddress),
        u64(id),
        i128(baseUnits),
      ]);
    });
  const refund = () =>
    run("refund", () =>
      client.submit(walletSession(walletAddress), signTransaction, "refund", [
        address(walletAddress),
        u64(id),
      ]),
    );
  const addTrustline = () =>
    run("trustline", () => client.addTrustline(walletSession(walletAddress), signTransaction));
  const max = async () => {
    if (!walletAddress) return setActionError("Connect a lender wallet first");
    try {
      const balance = BigInt(await client.trustlineBalance(walletAddress));
      setAmount(tokenInputValue(balance < remaining ? balance : remaining));
    } catch (reason) {
      setActionError(friendlyError(reason));
    }
  };
  return (
    <>
      <div className="detail-title">
        <div>
          <p className="eyebrow">
            Loan #{loan.id} ·{" "}
            {loan.town && loan.country ? `${loan.town}, ${loan.country}` : "Solar charging kiosk"}
          </p>
          <h1>{loan.display_name || `Solar kiosk #${loan.id}`}</h1>
          <p className="muted">
            {loan.description || "Solar battery charging with metered, energy-based repayments."}
          </p>
        </div>
        <span className="loan-badges">
          <PhaseBadge phase={loan.phase} />
          <DataSourceBadge source={loan.data_source} />
        </span>
      </div>
      {error && <div className="form-error">The latest refresh failed: {error}</div>}
      <div className="detail-stat-grid">
        <div className="detail-stat">
          <small>Principal</small>
          <Amount value={loan.terms.principal} code={code} />
        </div>
        <div className="detail-stat">
          <small>Fixed return · total, not yearly</small>
          <strong>{(loan.terms.return_bps / 100).toFixed(2)}%</strong>
        </div>
        <div className="detail-stat">
          <small>Repayment per kWh</small>
          <Amount value={loan.terms.rate_per_kwh} code={code} />
        </div>
        <div className="detail-stat">
          <small>Arrears</small>
          <Amount value={loan.arrears} code={code} />
        </div>
      </div>
      <div className="two-column loan-details">
        <div className="stack">
          <section className="panel">
            <h2>How solar production sets the bill</h2>
            <div className="invoice-explainer">
              {(weeks.length > 0 || loan.phase === "Funding" || loan.phase === "Active") && (
                <EnergyInvoice key={loan.id} code={code} loan={loan} week={weeks.at(-1)} />
              )}
              <p>
                The smart contract multiplies the week’s reported solar output by the fixed rate per
                kWh. The bill depends on energy generated, even if the kiosk makes no sales. Total
                invoices stop at {invoiceAmount(loan.total_owed)} {code}, including the fixed
                return.
              </p>
            </div>
            {latestReport && (
              <div className="report-provenance">
                <div>
                  <small>VRM installation</small>
                  <strong className="code">
                    {loan.vrm_site_id || "Not recorded for this loan"}
                  </strong>
                </div>
                <div>
                  <small>Latest reported UTC day</small>
                  <strong>
                    {new Date(latestReport.day * 1000).toLocaleDateString(undefined, {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                      timeZone: "UTC",
                    })}
                  </strong>
                </div>
                <div>
                  <small>Submitted on Stellar (UTC)</small>
                  <strong>
                    {new Date(latestReport.submitted_at * 1000).toLocaleString(undefined, {
                      timeZone: "UTC",
                    })}{" "}
                    UTC
                  </strong>
                </div>
                <div>
                  <small>Daily report transaction</small>
                  <TransactionLink hash={latestReport.tx_hash} explorerUrl={config.explorerUrl} />
                </div>
              </div>
            )}
            <p className="report-caption">
              Latest historical daily report · 24 hourly UTC readings
            </p>
            <EnergyChart report={latestReport} />
          </section>
          {latestReport && (
            <VictronProof loan={loan} report={latestReport} explorerUrl={config.explorerUrl} />
          )}
          <section className="panel">
            <div className="panel-heading">
              <h2>Weekly invoices</h2>
              <span className="muted">{weeks.length} weeks</span>
            </div>
            <p className="muted">Weekly totals are calculated from the daily reports above.</p>
            {weeks.length ? (
              <div style={{ overflowX: "auto" }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Week starting</th>
                      <th>Energy</th>
                      <th>Due</th>
                      <th>Paid</th>
                      <th>Outstanding</th>
                      <th>Tx</th>
                    </tr>
                  </thead>
                  <tbody>
                    {weeks.map((week) => (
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
                          {invoiceAmount(week.outstanding)} {code}
                        </td>
                        <td>
                          <TransactionLink hash={week.tx_hash} explorerUrl={config.explorerUrl} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="chart-empty">No weeks have been invoiced yet.</div>
            )}
          </section>
          <section className="panel">
            <div className="panel-heading">
              <h2>Loan terms</h2>
              <span className="code">On-chain</span>
            </div>
            <dl className="terms-list">
              <div>
                <dt>Total owed</dt>
                <dd>
                  {formatToken(loan.total_owed)} {code}
                </dd>
              </div>
              <div>
                <dt>Funding deadline</dt>
                <dd>{new Date(loan.terms.funding_deadline * 1000).toLocaleString()}</dd>
              </div>
              <div>
                <dt>Supplier</dt>
                <dd className="code">{shortAddress(loan.terms.supplier)}</dd>
              </div>
              <div>
                <dt>Operator</dt>
                <dd className="code">{shortAddress(loan.terms.operator)}</dd>
              </div>
              <div className="wide">
                <dt>Charging kit</dt>
                <dd>{loan.kit_description || "Victron-monitored solar battery-charging kit"}</dd>
              </div>
              <div className="wide">
                <dt>Victron VRM site</dt>
                <dd className="code">{loan.vrm_site_id || "Not recorded for this loan"}</dd>
              </div>
            </dl>
          </section>
          <details className="panel monthly-economics">
            <summary>Illustrative monthly economics</summary>
            <p>
              Hypothetical assumptions only. These figures are excluded from all loan calculations.
            </p>
            <div>
              <span>100 households × $4</span>
              <strong>$400 revenue</strong>
            </div>
            <div>
              <span>Operating costs</span>
              <strong>− $150</strong>
            </div>
            <div>
              <span>Assumed loan payment</span>
              <strong>− $100</strong>
            </div>
            <div className="economics-total">
              <span>Remaining</span>
              <strong>$150</strong>
            </div>
          </details>
        </div>
        <div className="stack">
          <section className="panel">
            <Progress
              value={percentage(loan.raised, loan.terms.principal)}
              label={`${formatToken(loan.raised)} of ${formatToken(loan.terms.principal)} ${code} raised`}
            />
            <Progress
              value={percentage(loan.total_paid, loan.total_owed)}
              label={`${formatToken(loan.total_paid)} of ${formatToken(loan.total_owed)} ${code} repaid`}
              tone="green"
            />
          </section>
          {fundingOpen && (
            <section className="panel">
              <h2>Fund this kiosk</h2>
              <p className="muted">
                Contribute {code}. Your repayment share is proportional to your contribution.
              </p>
              <div className="field">
                <label htmlFor="contribution">Amount in {code}</label>
                <div className="input-action">
                  <input
                    id="contribution"
                    inputMode="decimal"
                    value={amount}
                    onChange={(event) => setAmount(event.target.value)}
                    placeholder="0.00"
                  />
                  <button className="secondary-button" onClick={() => void max()}>
                    Max
                  </button>
                </div>
                <small>
                  Up to {formatToken(remaining, 7)} {code} remaining
                </small>
              </div>
              <button
                className="primary-button solar full-button"
                disabled={pending !== "" || !amount}
                onClick={() => void contribute()}
              >
                {pending === "contribute" ? "Preparing transaction…" : `Contribute ${code}`}
              </button>
              <button
                className="secondary-button full-button"
                style={{ marginTop: 8 }}
                disabled={pending !== "" || !walletAddress}
                onClick={() => void addTrustline()}
              >
                Add {code} trustline
              </button>
            </section>
          )}
          {refundAvailable && walletAddress && (
            <section className="panel">
              <h2>Funding did not complete</h2>
              <p className="muted">Withdraw exactly what you contributed.</p>
              <button
                className="danger-button full-button"
                disabled={pending !== ""}
                onClick={() => void refund()}
              >
                {pending === "refund" ? "Refunding…" : "Claim refund"}
              </button>
            </section>
          )}
          <section className="panel">
            <h3>Built for verification</h3>
            <p className="muted">
              The kiosk’s Victron controller measures solar production. Our reporting service reads
              hourly figures from Victron VRM and signs a daily report on Stellar.
            </p>
            <p className="muted">
              The operator must pay each invoice. Payments cover the oldest bills first. Lenders can
              then claim a share proportional to their contribution.
            </p>
            <a
              href={`${config.explorerUrl}/contract/${config.contractId}`}
              target="_blank"
              rel="noreferrer"
              className="tx-link"
            >
              Inspect contract ↗
            </a>
          </section>
          {actionError && (
            <div className="form-error" role="alert">
              {actionError}
            </div>
          )}
          {hash && (
            <div className="form-success">
              Transaction confirmed.{" "}
              <a href={`${config.explorerUrl}/tx/${hash}`} target="_blank" rel="noreferrer">
                View on Stellar Expert ↗
              </a>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
