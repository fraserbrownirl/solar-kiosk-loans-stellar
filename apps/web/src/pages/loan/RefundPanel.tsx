import { address, u64 } from "@solar/shared";

import { useDeployment } from "../../context.js";
import type { useAction } from "../../hooks.js";

export function RefundPanel({
  loanId,
  action,
}: {
  loanId: string;
  action: ReturnType<typeof useAction>;
}) {
  const { address: wallet, submit } = useDeployment();
  const refund = () =>
    action.run("refund", async () => {
      const { hash } = await submit("refund", [address(wallet), u64(loanId)]);
      return hash;
    });
  return (
    <section className="panel">
      <h2>This loan did not go ahead</h2>
      <p className="muted">Withdraw exactly what you contributed.</p>
      <button
        className="danger-button full-button"
        disabled={action.busy}
        onClick={() => void refund()}
      >
        {action.pending === "refund" ? "Refunding…" : "Claim refund"}
      </button>
    </section>
  );
}
