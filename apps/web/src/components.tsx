import {
  formatKwh,
  formatToken,
  percentage,
  type LoanView,
  type Phase,
  type ReportView,
  type WeekView,
} from "@solar/shared";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";

import { invoiceAmount, loanName, loanPlace, safePhotoUrl, utcDate } from "./format.js";
import { satelliteMapUrl } from "./geo.js";
import { KioskIllustration } from "./KioskIllustration.js";

export function Amount({
  value,
  code,
  className = "",
}: {
  value: string;
  code: string;
  className?: string;
}) {
  return (
    <span className={`amount ${className}`}>
      {invoiceAmount(value)} <small>{code}</small>
    </span>
  );
}

export function PhaseBadge({ phase }: { phase: Phase }) {
  return (
    <span className={`phase phase-${phase.toLowerCase()}`}>
      <span />
      {phase}
    </span>
  );
}

export function DataSourceBadge({ source }: { source: "vrm" | "simulation" }) {
  return source === "simulation" ? <span className="simulation-pill">Synthetic demo</span> : null;
}

export function Progress({
  value,
  label,
  tone = "solar",
}: {
  value: number;
  label: string;
  tone?: "solar" | "green";
}) {
  const safe = Math.min(100, Math.max(0, value));
  return (
    <div className="progress-wrap">
      <div className="progress-label">
        <span>{label}</span>
        <strong>{safe.toFixed(1)}%</strong>
      </div>
      <div
        className={`progress progress-${tone}`}
        role="progressbar"
        aria-label={label}
        aria-valuenow={safe}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <span style={{ width: `${safe}%` }} />
      </div>
    </div>
  );
}

export function LoanCard({ loan, tokenCode }: { loan: LoanView; tokenCode: string }) {
  const funded = percentage(loan.raised, loan.terms.principal);
  const mapsUrl = satelliteMapUrl(loan.latitude, loan.longitude);
  const photoUrl = safePhotoUrl(loan.photo_url);
  return (
    <article className="loan-card-wrap">
      <Link to={`/loans/${loan.id}`} className="loan-card">
        <div
          className="loan-photo"
          style={photoUrl ? { backgroundImage: `url("${photoUrl}")` } : undefined}
        >
          {!photoUrl && <KioskIllustration />}
          <span className="loan-badges">
            <PhaseBadge phase={loan.phase} />
            <DataSourceBadge source={loan.data_source} />
          </span>
          <span className="loan-location">{loanPlace(loan)}</span>
        </div>
        <div className="loan-card-body">
          <div className="loan-card-heading">
            <div>
              <p className="eyebrow">Loan #{loan.id}</p>
              <h3>{loanName(loan)}</h3>
            </div>
            <span className="return-pill">{(loan.terms.return_bps / 100).toFixed(0)}% return</span>
          </div>
          <div className="loan-numbers">
            <div>
              <small>Raising</small>
              <Amount value={loan.terms.principal} code={tokenCode} />
            </div>
            <div>
              <small>Repayment rate</small>
              <Amount value={loan.terms.rate_per_kwh} code={`${tokenCode}/kWh`} />
            </div>
          </div>
          <Progress value={funded} label={`${formatToken(loan.raised)} ${tokenCode} funded`} />
          <div className="loan-card-footer">
            <span>{loan.operator_name || "Local operator"}</span>
            <span>
              {loan.phase === "Funding"
                ? `Closes ${new Date(loan.terms.funding_deadline * 1000).toLocaleDateString()}`
                : "View energy data →"}
            </span>
          </div>
        </div>
      </Link>
      {mapsUrl && (
        <a
          className="loan-map-link"
          href={mapsUrl}
          target="_blank"
          rel="noreferrer"
          aria-label={`Open ${loanName(loan)} in Google Maps satellite view`}
        >
          Satellite location ↗
        </a>
      )}
    </article>
  );
}

export function EnergyChart({ report }: { report?: ReportView | undefined }) {
  if (!report)
    return (
      <div className="chart-empty">No daily VRM reports have been submitted for this loan yet.</div>
    );
  const values = report.readings;
  const max = Math.max(...values, 1);
  const points = values
    .map((value, hour) => `${(hour / 23) * 720},${180 - (value / max) * 150}`)
    .join(" ");
  return (
    <div className="energy-chart">
      <div className="chart-heading">
        <div>
          <p className="eyebrow">On-chain energy</p>
          <h3>{utcDate(report.day, "long")}</h3>
        </div>
        <strong>
          {formatKwh(report.wh_total)} <small>kWh</small>
        </strong>
      </div>
      <svg
        viewBox="0 0 720 210"
        role="img"
        aria-label={`24 hourly solar readings totaling ${formatKwh(report.wh_total)} kWh`}
      >
        <defs>
          <linearGradient id="energy-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#f6b73c" stopOpacity=".45" />
            <stop offset="100%" stopColor="#f6b73c" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[30, 80, 130, 180].map((y) => (
          <line key={y} x1="0" x2="720" y1={y} y2={y} className="chart-grid" />
        ))}
        <polygon points={`0,200 ${points} 720,200`} fill="url(#energy-fill)" />
        <polyline points={points} fill="none" className="chart-line" />
        {values.map((value, hour) => (
          <circle
            key={hour}
            cx={(hour / 23) * 720}
            cy={180 - (value / max) * 150}
            r="4"
            className="chart-dot"
          >
            <title>{`${hour}:00 UTC — ${formatKwh(BigInt(value))} kWh`}</title>
          </circle>
        ))}
      </svg>
      <div className="chart-axis">
        <span>00:00 UTC</span>
        <span>06:00</span>
        <span>12:00</span>
        <span>18:00</span>
        <span>23:00</span>
      </div>
    </div>
  );
}

export function TransactionLink({
  hash,
  explorerUrl,
}: {
  hash: string | null;
  explorerUrl: string;
}) {
  if (!hash) return <span className="muted">Indexed</span>;
  return (
    <a href={`${explorerUrl}/tx/${hash}`} target="_blank" rel="noreferrer" className="tx-link">
      {hash.slice(0, 6)}…{hash.slice(-4)} ↗
    </a>
  );
}

export function EmptyState({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="empty-state">
      <span className="empty-icon">→</span>
      <h3>{title}</h3>
      <p>{children}</p>
    </div>
  );
}

/** Prompts for a wallet, or for whatever else a page needs before it can show anything. */
export function ConnectPanel({
  eyebrow,
  title,
  children,
  action,
  onAction,
}: {
  eyebrow: string;
  title: string;
  children: ReactNode;
  action: string;
  onAction: () => void;
}) {
  return (
    <div className="panel connect-panel">
      <p className="eyebrow">{eyebrow}</p>
      <h1>{title}</h1>
      {children}
      <button className="primary-button" onClick={onAction}>
        {action}
      </button>
    </div>
  );
}

export function ErrorMessage({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <div className="form-error" role="alert">
      {children}
    </div>
  );
}

export function ConfirmedTransaction({ hash, explorerUrl }: { hash: string; explorerUrl: string }) {
  if (!hash) return null;
  return (
    <div className="form-success" role="status">
      Transaction confirmed.{" "}
      <a href={`${explorerUrl}/tx/${hash}`} target="_blank" rel="noreferrer">
        View on Stellar Expert ↗
      </a>
    </div>
  );
}

export function Stat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="detail-stat">
      <small>{label}</small>
      {children}
    </div>
  );
}

/** Weekly invoices; `explorerUrl` adds a column of transaction links. */
export function InvoiceTable({
  weeks,
  code,
  explorerUrl,
}: {
  weeks: WeekView[];
  code: string;
  explorerUrl?: string;
}) {
  return (
    <div style={{ overflowX: "auto" }}>
      <table className="data-table">
        <thead>
          <tr>
            <th>Week starting</th>
            <th>Solar production</th>
            <th>Due</th>
            <th>Paid</th>
            <th>Outstanding</th>
            {explorerUrl && <th>Tx</th>}
          </tr>
        </thead>
        <tbody>
          {weeks.map((week) => (
            <tr key={week.week}>
              <td>{utcDate(week.week)}</td>
              <td>{formatKwh(week.wh_total, 3)} kWh</td>
              <td>{invoiceAmount(week.due)}</td>
              <td>{invoiceAmount(week.paid)}</td>
              <td>
                {invoiceAmount(week.outstanding)} {code}
              </td>
              {explorerUrl && (
                <td>
                  <TransactionLink hash={week.tx_hash} explorerUrl={explorerUrl} />
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
