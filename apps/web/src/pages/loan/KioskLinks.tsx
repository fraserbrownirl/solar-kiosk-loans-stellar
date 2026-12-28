import { type LoanView, victronDashboardUrl, victronShareToken } from "@solar/shared";

import { satelliteMapUrl } from "../../geo.js";

/** Lets a lender see the kiosk for themselves, including before it has reported any energy. */
export function KioskLinks({ loan }: { loan: LoanView }) {
  const map = satelliteMapUrl(loan.latitude, loan.longitude);
  // Demo systems need a Victron login first, which the comparison panel explains.
  const dashboard = victronShareToken(loan.vrm_site_id) && victronDashboardUrl(loan.vrm_site_id);
  if (!map && !dashboard) return null;
  return (
    <div className="kiosk-links">
      {map && (
        <a className="secondary-button" href={map} target="_blank" rel="noreferrer">
          See {loan.town || "the kiosk"} on Google Maps ↗
        </a>
      )}
      {dashboard && (
        <a className="secondary-button" href={dashboard} target="_blank" rel="noreferrer">
          Live Victron dashboard ↗
        </a>
      )}
      {map && loan.data_source === "simulation" && (
        <small>The place is real. This kiosk is a simulation.</small>
      )}
    </div>
  );
}
