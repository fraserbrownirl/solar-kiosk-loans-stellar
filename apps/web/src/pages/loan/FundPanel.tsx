import {
  address,
  formatToken,
  i128,
  type LoanView,
  parseToken,
  tokenInputValue,
  u64,
} from "@solar/shared";
import { useState } from "react";

import { useDeployment } from "../../context.js";
import type { useAction } from "../../hooks.js";
import { friendlyError } from "../../stellar.js";

export function FundPanel({
  loan,
  action,
}: {
  loan: LoanView;
  action: ReturnType<typeof useAction>;
}) {
  const { config, client, address: wallet, submit, addTrustline } = useDeployment();
  const [amount, setAmount] = useState("");
  const [balanceError, setBalanceError] = useState("");
  const { code } = config.token;
  const remaining = BigInt(loan.terms.principal) - BigInt(loan.raised);

  const fillMaximum = async () => {
    try {
      const balance = BigInt(await client.tokenBalance(wallet));
      setAmount(tokenInputValue(balance < remaining ? balance : remaining));
      setBalanceError("");
    } catch (reason) {
      setBalanceError(friendlyError(reason));
    }
  };
  const contribute = () =>
    action.run("contribute", async () => {
      const contribution = parseToken(amount);
      if (contribution <= 0n || contribution > remaining) {
        throw new Error(`Enter an amount up to ${formatToken(remaining, 7)} ${code}`);
      }
      await client.requireTrustline(wallet);
      const args = [address(wallet), u64(loan.id), i128(contribution)];
      const { hash } = await submit("contribute", args);
      setAmount("");
      return hash;
    });

  return (
    <section className="panel">
      <h2>Fund this kiosk</h2>
      <p className="muted">
        Contribute {code}. Your repayment share is proportional to your contribution. Nothing can
        force the operator to pay. If they stop, lenders carry the loss.
      </p>
      <div className="field">
        <label htmlFor="contribution">Amount in {code}</label>
        <div className="input-action">
          <input
            id="contribution"
            inputMode="decimal"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            placeholder="0.00"
          />
          <button
            className="secondary-button"
            disabled={!wallet}
            onClick={() => void fillMaximum()}
          >
            Max
          </button>
        </div>
        <small>
          {balanceError || (
            <>
              Up to {formatToken(remaining, 7)} {code} remaining
            </>
          )}
        </small>
      </div>
      <button
        className="primary-button solar full-button"
        disabled={action.busy || !wallet || !amount}
        onClick={() => void contribute()}
      >
        {!wallet
          ? "Connect a wallet to contribute"
          : action.pending === "contribute"
            ? "Preparing transaction…"
            : `Contribute ${code}`}
      </button>
      <button
        className="secondary-button full-button"
        style={{ marginTop: 8 }}
        disabled={action.busy || !wallet}
        onClick={() => void action.run("trustline", async () => (await addTrustline()).hash)}
      >
        Add {code} trustline
      </button>
    </section>
  );
}
