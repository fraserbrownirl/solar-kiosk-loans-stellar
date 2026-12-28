import { formatToken, fundingOpen, percentage, refundAvailable } from "@solar/shared";
import { useParams } from "react-router-dom";

import { api } from "../../api.js";
import {
  Amount,
  ConfirmedTransaction,
  DataSourceBadge,
  ErrorMessage,
  InvoiceTable,
  PhaseBadge,
  Progress,
  Stat,
} from "../../components.js";
import { useDeployment } from "../../context.js";
import { loanName, loanPlace } from "../../format.js";
import { useAction, useNow, useRefresh } from "../../hooks.js";
import { VictronProof } from "../../VictronProof.js";
import { FundPanel } from "./FundPanel.js";
import { KioskLinks } from "./KioskLinks.js";
import { LoanTerms, MonthlyEconomics, VerificationNote } from "./LoanDetails.js";
import { ProductionPanel } from "./ProductionPanel.js";
import { RefundPanel } from "./RefundPanel.js";

export function LoanPage() {
  const { id = "" } = useParams();
  const { config, address: wallet } = useDeployment();
  const now = useNow();
  const { value, loading, error, refresh } = useRefresh(async () => {
    const [loan, reports, weeks, positions] = await Promise.all([
      api.loan(id),
      api.reports(id),
      api.weeks(id),
      wallet ? api.positions(wallet) : [],
    ]);
    return { loan, reports, weeks, position: positions.find((position) => position.id === id) };
  }, `${id}:${wallet}`);
  const action = useAction(refresh);

  if (loading) return <div className="loading">Loading loan from Stellar…</div>;
  if (!value) return <ErrorMessage>{error}</ErrorMessage>;
  const { loan, reports, weeks, position } = value;
  const { code } = config.token;
  const funding = {
    phase: loan.phase,
    funding_deadline: loan.terms.funding_deadline,
    funded_at: loan.funded_at,
  };
  const refundable = BigInt(position?.contributed ?? 0) > 0n && refundAvailable(funding, now);

  return (
    <>
      <div className="detail-title">
        <div>
          <p className="eyebrow">
            Loan #{loan.id} · {loanPlace(loan)}
          </p>
          <h1>{loanName(loan)}</h1>
          <p className="muted">
            {loan.description || "Solar battery charging with metered, energy-based repayments."}
          </p>
          <KioskLinks loan={loan} />
        </div>
        <span className="loan-badges">
          <PhaseBadge phase={loan.phase} />
          <DataSourceBadge source={loan.data_source} />
        </span>
      </div>
      {error && <ErrorMessage>The latest refresh failed: {error}</ErrorMessage>}
      <div className="detail-stat-grid">
        <Stat label="Principal">
          <Amount value={loan.terms.principal} code={code} />
        </Stat>
        <Stat label="Fixed return · total, not yearly">
          <strong>{(loan.terms.return_bps / 100).toFixed(2)}%</strong>
        </Stat>
        <Stat label="Repayment per kWh">
          <Amount value={loan.terms.rate_per_kwh} code={code} />
        </Stat>
        <Stat label="Arrears">
          <Amount value={loan.arrears} code={code} />
        </Stat>
      </div>
      <div className="two-column loan-details">
        <div className="stack">
          <ProductionPanel
            loan={loan}
            report={reports[0]}
            week={weeks.at(-1)}
            code={code}
            explorerUrl={config.explorerUrl}
          />
          {reports[0] && (
            <VictronProof loan={loan} report={reports[0]} explorerUrl={config.explorerUrl} />
          )}
          <section className="panel">
            <div className="panel-heading">
              <h2>Weekly invoices</h2>
              <span className="muted">{weeks.length} weeks</span>
            </div>
            <p className="muted">Weekly totals are calculated from the daily reports above.</p>
            {weeks.length ? (
              <InvoiceTable weeks={weeks} code={code} explorerUrl={config.explorerUrl} />
            ) : (
              <div className="chart-empty">No weeks have been invoiced yet.</div>
            )}
          </section>
          <LoanTerms loan={loan} code={code} />
          <MonthlyEconomics />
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
          {fundingOpen(funding, now) && <FundPanel loan={loan} action={action} />}
          {refundable && <RefundPanel loanId={loan.id} action={action} />}
          <VerificationNote contractUrl={`${config.explorerUrl}/contract/${config.contractId}`} />
          <ErrorMessage>{action.error}</ErrorMessage>
          <ConfirmedTransaction hash={action.result} explorerUrl={config.explorerUrl} />
        </div>
      </div>
    </>
  );
}
