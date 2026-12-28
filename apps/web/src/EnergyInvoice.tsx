import { formatKwh, formatToken, parseToken, type LoanView, type WeekView } from "@solar/shared";
import { useState } from "react";

import { calculateEnergyInvoice } from "./energy-math.js";
import "./energy-invoice.css";

// Keep at least two decimals, without hiding small rates or partial payments.
export function invoiceAmount(value: string | bigint) {
  return formatToken(value, 7).replace(/(\.\d{2}\d*?)0+$/, "$1");
}

type Props = { code: string } & (
  { loan?: never; week?: never } | { loan: LoanView; week?: WeekView | undefined }
);

export function EnergyInvoice({ code, loan, week }: Props) {
  const [production, setProduction] = useState(40);
  const rate = BigInt(loan?.terms.rate_per_kwh ?? parseToken("0.10"));
  const wh = week ? BigInt(week.wh_total) : BigInt(production) * 1000n;
  const { calculated, due } = calculateEnergyInvoice(
    wh,
    rate,
    loan ? BigInt(loan.total_owed) : undefined,
    loan ? BigInt(loan.total_invoiced) : 0n,
  );
  const recordedDue = week ? BigInt(week.due) : due;
  const energy = formatKwh(wh, 3).replace(/\.?0+$/, "");
  const date =
    week &&
    new Date(week.week * 1000).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: "UTC",
    });

  return (
    <div className="energy-invoice">
      <div className="invoice-caption">
        {week ? `Week of ${date}` : "Example week"} · {invoiceAmount(rate)} {code} per kWh
      </div>
      <div className="invoice-flow">
        <div>
          <small>Solar production</small>
          <strong>{energy} kWh</strong>
        </div>
        <svg viewBox="0 0 64 16" aria-hidden="true">
          <path d="M1 8H62M55 1l7 7-7 7" fill="none" stroke="currentColor" strokeWidth="1.5" />
        </svg>
        <div>
          <small>Operator invoice</small>
          <strong>
            {invoiceAmount(recordedDue)} {code}
          </strong>
        </div>
      </div>
      {week ? (
        <div className="invoice-payment">
          Operator paid{" "}
          <b>
            {invoiceAmount(week.paid)} {code}
          </b>{" "}
          · Outstanding{" "}
          <b>
            {invoiceAmount(week.outstanding)} {code}
          </b>
        </div>
      ) : (
        <input
          type="range"
          min="0"
          max="100"
          value={production}
          aria-label="Example weekly solar production"
          aria-valuetext={`${energy} kWh, invoice ${invoiceAmount(recordedDue)} ${code}`}
          onChange={(event) => setProduction(Number(event.target.value))}
        />
      )}
      {recordedDue < calculated && (
        <div>The invoice is capped at the portion of principal and return still to be billed.</div>
      )}
    </div>
  );
}
