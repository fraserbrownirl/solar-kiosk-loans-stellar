import { formatToken, type LoanView } from "@solar/shared";
import type { ReactNode } from "react";

import { shortAddress } from "../../format.js";

function Term({
  name,
  className,
  wide = false,
  children,
}: {
  name: string;
  className?: string;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={wide ? "wide" : undefined}>
      <dt>{name}</dt>
      <dd className={className}>{children}</dd>
    </div>
  );
}

export function LoanTerms({ loan, code }: { loan: LoanView; code: string }) {
  return (
    <section className="panel">
      <div className="panel-heading">
        <h2>Loan terms</h2>
        <span className="code">On-chain</span>
      </div>
      <dl className="terms-list">
        <Term name="Total owed">
          {formatToken(loan.total_owed)} {code}
        </Term>
        <Term name="Funding deadline">
          {new Date(loan.terms.funding_deadline * 1000).toLocaleString()}
        </Term>
        <Term name="Supplier" className="code">
          {shortAddress(loan.terms.supplier)}
        </Term>
        <Term name="Operator" className="code">
          {shortAddress(loan.terms.operator)}
        </Term>
        <Term name="Charging kit" wide>
          {loan.kit_description || "Victron-monitored solar battery-charging kit"}
        </Term>
        <Term name="Victron VRM site" className="code" wide>
          {loan.vrm_site_id || "Not recorded for this loan"}
        </Term>
      </dl>
    </section>
  );
}

export function MonthlyEconomics() {
  return (
    <details className="panel monthly-economics">
      <summary>Illustrative monthly economics</summary>
      <p>Hypothetical assumptions only. These figures are excluded from all loan calculations.</p>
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
  );
}

export function VerificationNote({ contractUrl }: { contractUrl: string }) {
  return (
    <section className="panel">
      <h3>Built for verification</h3>
      <p className="muted">
        The kiosk’s Victron controller measures solar production. Our reporting service reads hourly
        figures from Victron VRM and signs a daily report on Stellar.
      </p>
      <p className="muted">
        The operator must pay each invoice. Payments cover the oldest bills first. Lenders can then
        claim a share proportional to their contribution.
      </p>
      <a href={contractUrl} target="_blank" rel="noreferrer" className="tx-link">
        Inspect contract ↗
      </a>
    </section>
  );
}
