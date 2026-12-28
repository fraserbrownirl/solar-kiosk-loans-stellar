import {
  type EnergyDataSource,
  type LoanMetadataInput,
  type LoanTerms,
  parseToken,
} from "@solar/shared";

import { validateAddress } from "../../stellar.js";

export const EMPTY_LOAN_FORM = {
  display_name: "",
  operator_name: "",
  town: "",
  country: "",
  description: "",
  photo_url: "",
  kit_description: "",
  vrm_site_id: "209689",
  data_source: "vrm" as EnergyDataSource,
  latitude: "",
  longitude: "",
  principal: "5",
  return_percent: "10",
  rate_per_kwh: "0.01",
  funding_deadline: "",
  supplier: "",
  operator: "",
};

export type LoanForm = typeof EMPTY_LOAN_FORM;

/** The on-chain terms. Throws a message for the admin when a value is unusable. */
export function loanTerms(form: LoanForm, reporter: string): LoanTerms {
  if (![form.supplier, form.operator, reporter].every(validateAddress)) {
    throw new Error("Supplier, operator, and reporter must be valid Stellar accounts");
  }
  const deadline = Math.floor(Date.parse(form.funding_deadline) / 1000);
  if (!Number.isSafeInteger(deadline)) throw new Error("Choose a funding deadline");
  const returnBps = Math.round(Number(form.return_percent) * 100);
  if (!form.return_percent.trim() || !(returnBps >= 0 && returnBps <= 10_000)) {
    throw new Error("Fixed return must be between 0% and 100%");
  }
  return {
    principal: parseToken(form.principal).toString(),
    return_bps: returnBps,
    rate_per_kwh: parseToken(form.rate_per_kwh).toString(),
    funding_deadline: deadline,
    supplier: form.supplier,
    operator: form.operator,
    reporter,
  };
}

/** The off-chain details shown in the marketplace. */
export function loanMetadata(form: LoanForm): LoanMetadataInput {
  return {
    display_name: form.display_name,
    operator_name: form.operator_name,
    town: form.town,
    country: form.country,
    description: form.description,
    photo_url: form.photo_url,
    kit_description: form.kit_description,
    vrm_site_id: form.vrm_site_id,
    data_source: form.data_source,
    ...(form.latitude ? { latitude: Number(form.latitude) } : {}),
    ...(form.longitude ? { longitude: Number(form.longitude) } : {}),
  };
}
