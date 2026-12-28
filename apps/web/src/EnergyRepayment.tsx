import { formatKwh, parseToken } from "@solar/shared";
import { useEffect, useState } from "react";

import { invoiceAmount } from "./EnergyInvoice.js";
import { EnergyScene } from "./EnergyScene.js";
import { calculateEnergyInvoice } from "./energy-math.js";
import { MoneyTrail } from "./MoneyTrail.js";
import "./energy-repayment.css";

const END = 10_000;
const RATE = parseToken("0.10");
const FULL_INVOICE = parseToken("4");
const lenders = [
  { name: "Lender 1", stake: 25 },
  { name: "Lender 2", stake: 25 },
  { name: "Lender 3", stake: 50 },
];
const reduced = () => window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;

export function EnergyRepayment({ code }: { code: string }) {
  const [elapsed, setElapsed] = useState(() => (reduced() ? END : 0));
  const [paused, setPaused] = useState(false);
  const finished = elapsed >= END;
  const phase = elapsed < 4000 ? "production" : elapsed < 6000 ? "invoice" : "payment";
  const wh = elapsed >= 4000 ? 40_000n : BigInt(Math.floor(elapsed / 100)) * 1000n;
  const estimated = calculateEnergyInvoice(wh, RATE).due;
  const invoice = elapsed >= 4000 ? FULL_INVOICE : estimated;
  const paid = elapsed >= 6000 ? FULL_INVOICE : 0n;
  const shares = paid > 0n ? [parseToken("1"), parseToken("1"), parseToken("2")] : [0n, 0n, 0n];
  const action = finished ? "Replay" : paused ? "Play" : "Pause";

  useEffect(() => {
    if (paused || finished) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) setElapsed((time) => Math.min(END, time + 100));
    }, 100);
    return () => window.clearInterval(timer);
  }, [paused, finished]);

  return (
    <section
      className="energy-repayment"
      id="energy-repayment"
      aria-label="Energy to repayment explanation"
    >
      <div className="repayment-scene">
        <div className="scene-heading">
          <div>
            <p className="eyebrow">Energy to repayment</p>
            <h2>How solar production becomes lender repayments</h2>
            <span>Illustrative example</span>
          </div>
          <button
            type="button"
            className="secondary-button"
            aria-label={`${action} energy to repayment animation`}
            onClick={() => {
              if (finished) {
                setElapsed(0);
                setPaused(false);
              } else setPaused(!paused);
            }}
          >
            {action}
          </button>
        </div>
        <p className={`scene-status scene-${phase}`} aria-live="polite">
          {phase === "production" &&
            "Solar is charging the batteries. Energy production sets the estimated weekly bill."}
          {phase === "invoice" &&
            "The week closes. The operator now has an invoice; lenders have nothing to claim yet."}
          {phase === "payment" &&
            "The operator pays 4.00. Each lender’s proportional share is available to claim."}
        </p>
        <EnergyScene
          wh={wh}
          charging={phase === "production"}
          label={`Illustrative example. ${formatKwh(wh, 3)} kWh weekly output, invoice ${invoiceAmount(invoice)} ${code}, operator paid ${invoiceAmount(paid)} ${code}, ${invoiceAmount(paid)} ${code} available to claim.`}
        />
        <ol className="repayment-ledger">
          <li className={phase === "production" ? "is-current" : "is-done"}>
            <small>Weekly output</small>
            <strong>{formatKwh(wh, 3)} kWh</strong>
            <span>Measured at the kiosk</span>
          </li>
          <li
            className={phase === "production" ? "" : phase === "invoice" ? "is-current" : "is-done"}
          >
            <small>{phase === "production" ? "Estimated bill" : "Invoice"}</small>
            <strong>
              {invoiceAmount(invoice)} {code}
            </strong>
            <span>
              {invoiceAmount(RATE)} {code} per kWh
            </span>
          </li>
          <li className={paid > 0n ? "is-done" : ""}>
            <small>Operator paid</small>
            <strong>
              {invoiceAmount(paid)} {code}
            </strong>
            <span>{paid > 0n ? "Invoice settled" : "Awaiting payment"}</span>
          </li>
          <li className={`ledger-lenders ${paid > 0n ? "is-current" : ""}`}>
            <small>Available to claim</small>
            <div className="lender-split">
              {lenders.map((lender, index) => (
                <div className="lender-share" style={{ flexGrow: lender.stake }} key={lender.name}>
                  <strong>
                    {invoiceAmount(shares[index]!)} {code}
                  </strong>
                  <span>
                    {lender.name} · {lender.stake}%
                  </span>
                </div>
              ))}
            </div>
          </li>
        </ol>
        <div className="scene-footer">
          <div
            className="reporting-path"
            aria-label="Reporting path: VRM to signed daily report to Stellar"
          >
            <strong>Reporting path</strong>
            <span>Victron VRM</span>
            <b>→</b>
            <span>Signed daily report</span>
            <b>→</b>
            <span>Stellar</span>
          </div>
          <p className="scene-note">
            Sales and household counts do not set the bill. Shares become available after payment;
            each lender must claim their share.
          </p>
        </div>
      </div>
      <MoneyTrail />
    </section>
  );
}
