import {
  formatKwh,
  isVictronDemoSite,
  type LoanView,
  type ReportView,
  type VictronComparison,
  victronDashboardUrl,
} from "@solar/shared";
import { useEffect, useState } from "react";

import { api } from "./api.js";
import "./victron-proof.css";

// Earlier reports counted battery and grid energy as solar. They stay in Stellar’s history.
const SOLAR_ONLY_SINCE = Date.UTC(2026, 11, 28, 10) / 1000;

const sum = (readings: number[]) =>
  readings.reduce((total, reading) => total + BigInt(reading), 0n);

function lastSeen(devices: VictronComparison["devices"]): string {
  const latest = Math.max(0, ...devices.map((device) => device.lastSeen ?? 0));
  if (!latest) return "";
  const minutes = Math.max(0, Math.round((Date.now() / 1000 - latest) / 60));
  if (minutes < 60) return `Online · seen ${minutes < 2 ? "just now" : `${minutes} minutes ago`}`;
  return `Last seen ${new Date(latest * 1000).toLocaleString(undefined, { timeZone: "UTC" })} UTC`;
}

export function VictronProof({
  loan,
  report,
  explorerUrl,
}: {
  loan: LoanView;
  report: ReportView;
  explorerUrl: string;
}) {
  const siteId = loan.vrm_site_id;
  const key = `${loan.id}:${siteId}:${report.day}`;
  // `comparison` is null when Victron's data could not be read. The key ignores results that
  // belong to a loan or day no longer shown.
  const [result, setResult] = useState<{ key: string; comparison: VictronComparison | null }>();
  const { comparison = null } = result?.key === key ? result : {};
  const unavailable = result?.key === key && !comparison;
  useEffect(() => {
    if (!siteId) return;
    let current = true;
    const finish = (comparison: VictronComparison | null) => {
      if (current) setResult({ key, comparison });
    };
    api.victron(loan.id, report.day).then(finish, () => finish(null));
    return () => {
      current = false;
    };
  }, [key, loan.id, siteId, report.day]);

  if (!siteId) return null;
  const date = new Date(report.day * 1000).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  const dashboard = victronDashboardUrl(siteId);
  const matching = comparison
    ? comparison.readings.filter((reading, hour) => reading === report.readings[hour]).length
    : 0;
  const matches = matching === 24;
  const recordedTotal = BigInt(report.wh_total);
  const liveTotal = sum(comparison?.readings ?? []);
  const max = Math.max(1, ...report.readings, ...(comparison?.readings ?? []));

  return (
    <section className="panel victron-proof" id="victron-proof">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">Check it yourself</p>
          <h2>Victron’s data against Stellar’s record</h2>
        </div>
        {comparison && (
          <span className={`proof-verdict ${matches ? "is-match" : "is-different"}`} role="status">
            {matches ? "✓ All 24 hours match" : `${matching} of 24 hours match`}
          </span>
        )}
      </div>
      {!comparison && !unavailable && <p className="muted">Reading Victron site {siteId}…</p>}
      {unavailable && (
        <p className="muted">
          Victron’s data isn’t available right now. The signed reports are still on Stellar.
        </p>
      )}
      {comparison && (
        <>
          <div className="proof-totals">
            <div className="proof-victron">
              <small>Victron shows · site {siteId}</small>
              <strong>{formatKwh(liveTotal, 2)} kWh</strong>
              <span>Solar on {date}, read live from Victron</span>
            </div>
            <b aria-hidden="true" className={matches ? "" : "is-different"}>
              {matches ? "=" : "≠"}
            </b>
            <div className="proof-stellar">
              <small>Stellar recorded · loan #{loan.id}</small>
              <strong>{formatKwh(report.wh_total, 2)} kWh</strong>
              <span>Signed report for the same day</span>
            </div>
          </div>
          {liveTotal > recordedTotal && (
            <p className="proof-note">
              Victron now shows more solar for this day than was signed. That happens when a system
              sends more data after its report. What was signed stays public on Stellar, so the
              difference stays visible here.
            </p>
          )}
          {liveTotal < recordedTotal && report.submitted_at < SOLAR_ONLY_SINCE && (
            <p className="proof-note">
              This report was signed before we fixed our reader, which counted battery and grid
              energy as solar. What was signed stays public on Stellar, so the difference stays
              visible here.
            </p>
          )}
          <svg
            viewBox="0 0 720 150"
            role="img"
            aria-label={`Hourly solar on ${date}. ${matching} of 24 hours match between Victron and Stellar.`}
          >
            <line x1="0" x2="720" y1="130" y2="130" className="chart-grid" />
            {report.readings.map((recorded, hour) => {
              const live = comparison.readings[hour] ?? 0;
              const height = (value: number) => Math.max(value > 0 ? 2 : 0, (value / max) * 118);
              return (
                <g key={hour} transform={`translate(${hour * 30 + 3} 0)`}>
                  <title>{`${String(hour).padStart(2, "0")}:00 UTC · Victron ${formatKwh(BigInt(live), 3)} kWh · Stellar ${formatKwh(BigInt(recorded), 3)} kWh`}</title>
                  <rect
                    className="bar-victron"
                    x="0"
                    y={130 - height(live)}
                    width="11"
                    height={height(live)}
                    rx="1.5"
                  />
                  <rect
                    className="bar-stellar"
                    x="12"
                    y={130 - height(recorded)}
                    width="11"
                    height={height(recorded)}
                    rx="1.5"
                  />
                  {hour % 6 === 0 && (
                    <text x="0" y="146">
                      {String(hour).padStart(2, "0")}:00
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
          <div className="proof-legend">
            <span className="key-victron">Victron</span>
            <span className="key-stellar">Stellar</span>
            <span>Hours in UTC</span>
          </div>
          <div className="proof-devices">
            <small>
              Equipment Victron reports at this site
              {lastSeen(comparison.devices) && (
                <>
                  {" "}
                  · <em>{lastSeen(comparison.devices)}</em>
                </>
              )}
            </small>
            <ul>
              {comparison.devices.slice(0, 6).map((device, index) => (
                <li key={index}>
                  <strong>{device.product}</strong>
                  <span>{device.type}</span>
                </li>
              ))}
            </ul>
          </div>
        </>
      )}
      <div className="proof-links">
        {dashboard && (
          <a className="primary-button" href={dashboard} target="_blank" rel="noreferrer">
            Open the Victron dashboard ↗
          </a>
        )}
        {report.tx_hash && (
          <a
            className="secondary-button"
            href={`${explorerUrl}/tx/${report.tx_hash}`}
            target="_blank"
            rel="noreferrer"
          >
            See the signed report on Stellar ↗
          </a>
        )}
      </div>
      {dashboard && isVictronDemoSite(siteId) && (
        <p className="proof-hint">
          This is Victron’s public demo system, not one of our kiosks. A kiosk needs far less: a
          solar charge controller and a small cellular link. If Victron asks you to log in, choose
          “Try our free demo”, then open this link again. No account needed.
        </p>
      )}
    </section>
  );
}
