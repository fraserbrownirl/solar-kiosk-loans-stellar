import { address, loanTermsScVal } from "@solar/shared";
import { useState } from "react";

import { api } from "../../api.js";
import { ErrorMessage } from "../../components.js";
import { useDeployment } from "../../context.js";
import { useAction } from "../../hooks.js";
import { satelliteMapUrl } from "../../geo.js";
import { friendlyError } from "../../stellar.js";
import { Field } from "./Field.js";
import { EMPTY_LOAN_FORM, type LoanForm, loanMetadata, loanTerms } from "./loan-form.js";

export function CreateLoan() {
  const { config, client, address: wallet, adminToken, submit } = useDeployment();
  const [form, setForm] = useState(EMPTY_LOAN_FORM);
  /** Set while a loan exists on Stellar but its details are not saved yet. */
  const [unsavedLoan, setUnsavedLoan] = useState("");
  const action = useAction(() => Promise.resolve());

  const field = (key: keyof LoanForm) => ({
    value: form[key],
    onChange: (value: string) => setForm((current) => ({ ...current, [key]: value })),
  });
  // Coordinates belong to one installation, so they must not outlive a change of site.
  const setSite = (vrm_site_id: string) =>
    setForm((current) => ({ ...current, vrm_site_id, latitude: "", longitude: "" }));
  const mapUrl =
    form.latitude && form.longitude
      ? satelliteMapUrl(Number(form.latitude), Number(form.longitude))
      : null;
  const saveDetails = async (id: string) => {
    await api.saveMetadata(adminToken, id, loanMetadata(form));
    setUnsavedLoan("");
    setForm(EMPTY_LOAN_FORM);
  };
  const create = () =>
    action.run("create", async () => {
      const terms = loanTerms(form, config.reporterAddress);
      // Everything that can be checked is checked before the loan exists.
      await Promise.all([
        client.requireTrustline(terms.supplier),
        client.requireTrustline(terms.operator),
        api.checkVrm(adminToken, form.vrm_site_id),
      ]);
      const { hash, result } = await submit("create_loan", [
        address(wallet),
        loanTermsScVal(terms),
      ]);
      const id = String(result);
      setUnsavedLoan(id);
      try {
        await saveDetails(id);
      } catch (reason) {
        throw new Error(
          `Loan #${id} was created on Stellar (${hash}), but its details were not saved: ` +
            `${friendlyError(reason)}. Use “Save details again”; do not create the loan twice.`,
          { cause: reason },
        );
      }
      return `Loan #${id} created. ${hash}`;
    });
  const saveAgain = () =>
    action.run("save", async () => {
      await saveDetails(unsavedLoan);
      return `Details saved for loan #${unsavedLoan}.`;
    });
  const checkVrm = () =>
    action.run("vrm", async () => {
      const { location } = await api.checkVrm(adminToken, form.vrm_site_id);
      if (!location) {
        return `VRM site ${form.vrm_site_id} is accessible. Victron has no location for it.`;
      }
      setForm((current) => ({
        ...current,
        latitude: String(location.latitude),
        longitude: String(location.longitude),
      }));
      return (
        `VRM site ${form.vrm_site_id} is accessible. Its location was filled in from Victron. ` +
        "Clear it if the operator does not want lenders to see it."
      );
    });

  return (
    <>
      <ErrorMessage>{action.error}</ErrorMessage>
      {action.result && <div className="form-success">{action.result}</div>}
      <div className="two-column">
        <section className="panel">
          <h2>On-chain terms</h2>
          <div className="form-grid">
            <Field label={`Principal (${config.token.code})`} decimal {...field("principal")} />
            <Field label="Fixed return (%)" decimal {...field("return_percent")} />
            <Field
              label={`Rate per kWh (${config.token.code})`}
              decimal
              {...field("rate_per_kwh")}
            />
            <Field label="Funding deadline" type="datetime-local" {...field("funding_deadline")} />
            <Field label="Supplier address" full placeholder="G…" {...field("supplier")} />
            <Field label="Operator address" full placeholder="G…" {...field("operator")} />
            <Field label="Reporter address" full value={config.reporterAddress} />
          </div>
        </section>
        <section className="panel">
          <h2>Marketplace details</h2>
          <Field label="Display name" {...field("display_name")} />
          <div className="form-grid">
            <Field label="Operator name" {...field("operator_name")} />
            <Field label="VRM site ID" value={form.vrm_site_id} onChange={setSite} />
            <Field label="Town" {...field("town")} />
            <Field label="Country" {...field("country")} />
            <Field label="Latitude (optional)" decimal {...field("latitude")} />
            <Field label="Longitude (optional)" decimal {...field("longitude")} />
          </div>
          <p className="muted">
            Lenders see these coordinates as a Google Maps link.{" "}
            {mapUrl && (
              <a className="tx-link" href={mapUrl} target="_blank" rel="noreferrer">
                Check the pin ↗
              </a>
            )}
          </p>
          <div className="field">
            <label htmlFor="data-source">Energy data</label>
            <select
              id="data-source"
              value={form.data_source}
              onChange={(event) => field("data_source").onChange(event.target.value)}
            >
              <option value="vrm">Measured by a real installation</option>
              <option value="simulation">Simulated for demonstration</option>
            </select>
          </div>
          <Field label="Description" multiline {...field("description")} />
          <Field label="Photo URL" type="url" {...field("photo_url")} />
          <Field label="Charging kit" multiline {...field("kit_description")} />
          <div className="action-row">
            <button
              className="secondary-button"
              disabled={action.busy}
              onClick={() => void checkVrm()}
            >
              Check VRM access
            </button>
            {unsavedLoan ? (
              <button
                className="primary-button solar"
                disabled={action.busy}
                onClick={() => void saveAgain()}
              >
                {action.busy ? "Saving…" : `Save details again (#${unsavedLoan})`}
              </button>
            ) : (
              <button
                className="primary-button solar"
                disabled={action.busy || !form.display_name || !form.supplier || !form.operator}
                onClick={() => void create()}
              >
                {action.pending === "create" ? "Creating…" : "Create on Stellar"}
              </button>
            )}
          </div>
        </section>
      </div>
    </>
  );
}
