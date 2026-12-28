import { formatKwh, parseToken } from "@solar/shared";
import { useEffect, useState } from "react";

import { calculateEnergyInvoice } from "./energy-math.js";
import { invoiceAmount } from "./format.js";
import { MoneyTrail } from "./MoneyTrail.js";
import "./energy-repayment.css";

const END = 10_000;
const RATE = parseToken("0.10");
const FULL_INVOICE = parseToken("4");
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
        <div className="scene-metrics">
          <div>
            <small>Weekly output</small>
            <strong>{formatKwh(wh, 3)} kWh</strong>
          </div>
          <div>
            <small>{phase === "production" ? "Estimated bill" : "Invoice"}</small>
            <strong>
              {invoiceAmount(invoice)} {code}
            </strong>
          </div>
          <div>
            <small>Operator paid</small>
            <strong>
              {invoiceAmount(paid)} {code}
            </strong>
          </div>
          <div>
            <small>Available to claim</small>
            <strong>
              {invoiceAmount(paid)} {code}
            </strong>
          </div>
        </div>
        <p className={`scene-status scene-${phase}`} aria-live="polite">
          {phase === "production" &&
            "Solar is charging the battery. Energy production sets the estimated weekly bill."}
          {phase === "invoice" &&
            "The week closes. The operator now has an invoice; lenders have nothing to claim yet."}
          {phase === "payment" &&
            "The operator pays 4.00. Each lender’s proportional share is available to claim."}
        </p>
        <svg
          viewBox="0 0 900 390"
          role="img"
          aria-label={[
            `Illustrative example. ${formatKwh(wh, 3)} kWh weekly output`,
            `invoice ${invoiceAmount(invoice)} ${code}`,
            `operator paid ${invoiceAmount(paid)} ${code}`,
            `${invoiceAmount(paid)} ${code} available to claim.`,
          ].join(", ")}
        >
          <defs>
            <linearGradient id="panel-fill" x2="0" y2="1">
              <stop stopColor="#27615c" />
              <stop offset="1" stopColor="#153d40" />
            </linearGradient>
          </defs>
          <g className={`energy-lines ${phase === "production" ? "is-active" : ""}`}>
            <path d="M178 112H257M365 112H443M548 112H635M548 142H760" />
          </g>
          <g className="solar-panels" transform="translate(45 55)">
            <circle cx="18" cy="0" r="18" fill="#f4b83f" />
            <path d="M20 50L130 35l22 75-112 15Z" fill="url(#panel-fill)" stroke="#f4b83f" />
            <path d="M58 44l19 75M94 40l20 74M33 78l109-15" stroke="#9cdcc1" opacity=".55" />
            <text x="0" y="150">
              Solar panels
            </text>
          </g>
          <g className="vrm-controller" transform="translate(260 65)">
            <rect width="105" height="96" rx="12" />
            <circle cx="28" cy="32" r="10" />
            <circle cx="72" cy="32" r="10" />
            <path d="M25 67h55" />
            <text x="52" y="122" textAnchor="middle">
              Victron controller
            </text>
          </g>
          <g className="battery" transform="translate(445 70)">
            <rect width="103" height="82" rx="10" />
            <rect x="103" y="27" width="9" height="28" rx="3" />
            <rect
              className="battery-level"
              x="12"
              y="12"
              width={(79 * Number(wh)) / 40000}
              height="58"
              rx="5"
            />
            <path d="M55 20L40 47h18l-7 24 24-35H57Z" />
            <text x="52" y="112" textAnchor="middle">
              Rechargeable battery
            </text>
          </g>
          <g className="kiosk-operator" transform="translate(630 58)">
            <path d="M0 48L55 0l55 48M15 40v75h80V40" />
            <rect x="43" y="69" width="26" height="46" />
            <circle cx="112" cy="65" r="14" />
            <path d="M112 80v43M93 96h38M112 122l-18 30M112 122l18 30" />
            <text x="55" y="140" textAnchor="middle">
              Kiosk operator
            </text>
          </g>
          <g className="household" transform="translate(770 45)">
            <path d="M0 48L45 8l45 48M13 40v66h64V40" />
            <rect x="33" y="65" width="24" height="41" />
            <path d="M25 28h38" className="home-light" />
            <text x="45" y="132" textAnchor="middle">
              Household
            </text>
          </g>
          <g className={`payment-lines ${phase === "payment" ? "is-active" : ""}`}>
            <path d="M682 200L530 270M682 200L680 270M682 200L830 270" />
          </g>
          <g className="operator-payment" transform="translate(610 182)">
            <rect width="145" height="38" rx="19" />
            <text x="72" y="24" textAnchor="middle">
              {paid > 0n ? `Paid ${invoiceAmount(paid)} ${code}` : "Awaiting payment"}
            </text>
          </g>
          {[
            { x: 530, stake: "25%" },
            { x: 680, stake: "25%" },
            { x: 830, stake: "50%" },
          ].map((lender, index) => (
            <g
              className={`lender-share ${paid > 0n ? "is-active" : ""}`}
              transform={`translate(${lender.x} 270)`}
              key={lender.x}
            >
              <circle r="38" />
              <text y="-5" textAnchor="middle">
                {lender.stake} stake
              </text>
              <text y="15" textAnchor="middle">
                {invoiceAmount(shares[index]!)} {code}
              </text>
              <text y="58" textAnchor="middle">
                Available to claim
              </text>
            </g>
          ))}
        </svg>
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
      <MoneyTrail />
    </section>
  );
}
