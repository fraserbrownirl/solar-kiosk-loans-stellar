import { address } from "@solar/shared";
import { xdr } from "@stellar/stellar-sdk";
import { useState } from "react";

import { ConfirmedTransaction, ConnectPanel, ErrorMessage } from "../../components.js";
import { useDeployment } from "../../context.js";
import { useAction, useRefresh } from "../../hooks.js";
import { validateAddress } from "../../stellar.js";
import { Field } from "./Field.js";

const MAX_ADMINS = 10;

export function parseAdmins(text: string): string[] {
  const admins = text.split(/[\s,]+/).filter(Boolean);
  const distinct = new Set(admins).size === admins.length;
  if (!admins.length || admins.length > MAX_ADMINS || !distinct || !admins.every(validateAddress)) {
    throw new Error(`Enter 1–${MAX_ADMINS} distinct, valid Stellar addresses`);
  }
  return admins;
}

/** Lets the contract owner replace the admin list. The owner need not be an admin. */
export function OwnerPage() {
  const { config, client, address: wallet, connect, submit } = useDeployment();
  const { value: roles, loading, error, refresh } = useRefresh(() => client.roles());
  const [draft, setDraft] = useState<string | null>(null);
  const action = useAction(refresh);
  if (!wallet) {
    return (
      <ConnectPanel
        eyebrow="Owner settings"
        title="Choose who runs the platform."
        action="Connect owner wallet"
        onAction={() => void connect()}
      >
        <p className="muted">Only the contract owner can change the admin list.</p>
      </ConnectPanel>
    );
  }
  if (loading) return <div className="loading">Reading roles from the contract…</div>;
  if (!roles) return <ErrorMessage>{error}</ErrorMessage>;

  const isOwner = wallet === roles.owner;
  const text = draft ?? roles.admins.join("\n");
  const save = () =>
    action.run("admins", async () => {
      const admins = parseAdmins(text);
      const { hash } = await submit("set_admins", [xdr.ScVal.scvVec(admins.map(address))]);
      setDraft(null);
      return hash;
    });
  return (
    <section className="panel">
      <h2>Contract admin list</h2>
      <p className="muted">
        Saving replaces the whole list. A removed admin can no longer create loans, disburse, or
        activate, including on loans they manage. Before activation, another admin can take over
        such a loan with the contract’s <code>set_manager</code> function.
      </p>
      <p>
        Contract owner: <span className="code">{roles.owner}</span>
      </p>
      <Field
        label="1–10 addresses, one per line"
        multiline
        minHeight={180}
        value={text}
        {...(isOwner ? { onChange: setDraft } : {})}
      />
      <ErrorMessage>{action.error}</ErrorMessage>
      <ConfirmedTransaction hash={action.result} explorerUrl={config.explorerUrl} />
      <button
        className="primary-button"
        disabled={!isOwner || action.busy || draft === null}
        onClick={() => void save()}
      >
        {!isOwner
          ? "Connect the owner wallet to edit"
          : action.busy
            ? "Updating…"
            : "Replace admin list"}
      </button>
    </section>
  );
}
