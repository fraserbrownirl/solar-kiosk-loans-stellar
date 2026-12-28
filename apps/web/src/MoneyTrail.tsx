import { formatToken } from "@solar/shared";

import evidence from "../../../deployments/testnet.json" with { type: "json" };

interface EvidenceTransaction {
  step: string;
  hash: string;
  explorer: string;
}

const loanId =
  (evidence.transactions as EvidenceTransaction[]).reduce<string | null>((latest, transaction) => {
    const match = transaction.step.match(/^Create E2E loan #(\d+)$/);
    return match?.[1] ?? latest;
  }, null) ?? "";

const transactions = (evidence.transactions as EvidenceTransaction[]).filter((transaction) =>
  transaction.step.includes(`loan #${loanId}`),
);
const dataSource =
  (evidence.loans as Record<string, { dataSource?: "vrm" | "simulation" } | undefined>)[loanId]
    ?.dataSource ??
  (evidence.verification as { dataSource?: "vrm" | "simulation" } | undefined)?.dataSource ??
  "vrm";

const verification = evidence.verification as {
  principal?: string;
  returnBps?: number;
  totalPaid: string;
  claims: string[];
};
const principal = verification.principal ?? "50000000";
const returnPercent = (verification.returnBps ?? 2500) / 100;

const groups = {
  funding: transactions.filter((transaction) => /Create E2E|contributes/.test(transaction.step)),
  disbursement: transactions.filter((transaction) => /Disburse/.test(transaction.step)),
  activation: transactions.filter((transaction) => /Activate/.test(transaction.step)),
  reports: transactions.filter((transaction) => /Submit VRM report/.test(transaction.step)),
  closes: transactions.filter((transaction) => /Close and invoice/.test(transaction.step)),
  payment: transactions.filter((transaction) => /Operator pays/.test(transaction.step)),
  claims: transactions.filter((transaction) => /claims/.test(transaction.step)),
};

function TransactionRows({ records }: { records: EvidenceTransaction[] }) {
  return (
    <ul className="money-transactions">
      {records.map((transaction) => (
        <li key={`${transaction.step}-${transaction.hash}`}>
          <span>{transaction.step}</span>
          <a href={transaction.explorer} target="_blank" rel="noreferrer">
            {transaction.hash.slice(0, 6)}…{transaction.hash.slice(-4)} ↗
          </a>
        </li>
      ))}
    </ul>
  );
}

function MoneyGroup({ title, records }: { title: string; records: EvidenceTransaction[] }) {
  return (
    <section className="money-group">
      <h3>{title}</h3>
      <TransactionRows records={records} />
    </section>
  );
}

export function MoneyTrail() {
  return (
    <div className="money-trail">
      <div className="money-heading">
        <div>
          <p className="eyebrow">Follow the money</p>
          <h2>A completed loan, transaction by transaction</h2>
        </div>
        <span>
          Stellar testnet · Loan #{loanId} · Test USDC ·{" "}
          {dataSource === "simulation" ? "Synthetic VRM data" : "Victron demo data"}
        </span>
      </div>
      <div className="money-summary" aria-label={`Loan ${loanId} summary`}>
        <div>
          <small>Principal</small>
          <strong>{formatToken(principal)} USDC</strong>
        </div>
        <div>
          <small>Fixed return</small>
          <strong>{returnPercent}%</strong>
        </div>
        <div>
          <small>Total paid</small>
          <strong>{formatToken(verification.totalPaid)} USDC</strong>
        </div>
        <div>
          <small>Outstanding</small>
          <strong>{formatToken("0")} USDC</strong>
        </div>
      </div>
      <div className="money-claims" aria-label="Lender claims">
        <span>Lender claims</span>
        {verification.claims.map((claim, index) => (
          <strong key={index}>
            {formatToken(claim)}
            {index === verification.claims.length - 1 ? " USDC" : ""}
          </strong>
        ))}
      </div>
      <MoneyGroup
        title={`Funding · three lenders fill the ${formatToken(principal)} USDC raise`}
        records={groups.funding}
      />
      <MoneyGroup title="Supplier disbursement" records={groups.disbursement} />
      <MoneyGroup title="Activation and historical VRM backfill" records={groups.activation} />
      <details className="money-group money-reports">
        <summary>
          {groups.reports.length} backfilled daily reports{" "}
          <span>{groups.reports.length} transactions</span>
        </summary>
        <TransactionRows records={groups.reports} />
      </details>
      <MoneyGroup title="Week closes and invoices" records={groups.closes} />
      <MoneyGroup
        title={`Explicit operator payment · ${formatToken(verification.totalPaid)} USDC`}
        records={groups.payment}
      />
      <MoneyGroup title="Available shares claimed by all three lenders" records={groups.claims} />
      <p className="money-note">
        This {dataSource === "simulation" ? "synthetic" : "historical"} testnet loan is separate
        from the illustrative 40 kWh example above.
      </p>
    </div>
  );
}
