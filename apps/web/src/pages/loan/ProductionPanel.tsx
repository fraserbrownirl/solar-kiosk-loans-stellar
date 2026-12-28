import type { LoanView, ReportView, WeekView } from "@solar/shared";

import { EnergyChart, TransactionLink } from "../../components.js";
import { EnergyInvoice } from "../../EnergyInvoice.js";
import { invoiceAmount, utcDate } from "../../format.js";

/** How the latest reported energy became a bill, with the source of every figure. */
export function ProductionPanel({
  loan,
  report,
  week,
  code,
  explorerUrl,
}: {
  loan: LoanView;
  report: ReportView | undefined;
  week: WeekView | undefined;
  code: string;
  explorerUrl: string;
}) {
  const showInvoice = week || loan.phase === "Funding" || loan.phase === "Active";
  return (
    <section className="panel">
      <h2>How solar production sets the bill</h2>
      <div className="invoice-explainer">
        {showInvoice && <EnergyInvoice key={loan.id} code={code} loan={loan} week={week} />}
        <p>
          The smart contract multiplies the week’s reported solar output by the fixed rate per kWh.
          The bill depends on energy generated, even if the kiosk makes no sales. Total invoices
          stop at {invoiceAmount(loan.total_owed)} {code}, including the fixed return.
        </p>
      </div>
      {report && (
        <div className="report-provenance">
          <div>
            <small>VRM installation</small>
            <strong className="code">{loan.vrm_site_id || "Not recorded for this loan"}</strong>
          </div>
          <div>
            <small>Latest reported UTC day</small>
            <strong>{utcDate(report.day, "short")}</strong>
          </div>
          <div>
            <small>Submitted on Stellar (UTC)</small>
            <strong>
              {new Date(report.submitted_at * 1000).toLocaleString(undefined, { timeZone: "UTC" })}{" "}
              UTC
            </strong>
          </div>
          <div>
            <small>Daily report transaction</small>
            <TransactionLink hash={report.tx_hash} explorerUrl={explorerUrl} />
          </div>
        </div>
      )}
      <p className="report-caption">Latest historical daily report · 24 hourly UTC readings</p>
      <EnergyChart report={report} />
    </section>
  );
}
