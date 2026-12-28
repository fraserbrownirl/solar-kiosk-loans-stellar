import { address, type PositionView, refundAvailable, u64 } from "@solar/shared";
import { Link } from "react-router-dom";

import { api } from "../api.js";
import {
  Amount,
  ConfirmedTransaction,
  ConnectPanel,
  EmptyState,
  ErrorMessage,
  PhaseBadge,
} from "../components.js";
import { useDeployment } from "../context.js";
import { loanName } from "../format.js";
import { useAction, useNow, useRefresh } from "../hooks.js";

type Method = "claim" | "refund";

export function PortfolioPage() {
  const { config, address: wallet, connect, submit } = useDeployment();
  const now = useNow();
  const {
    value: positions,
    loading,
    error,
    refresh,
  } = useRefresh(() => (wallet ? api.positions(wallet) : Promise.resolve([])), wallet);
  const action = useAction(refresh);
  if (!wallet) {
    return (
      <ConnectPanel
        eyebrow="Lender portfolio"
        title="Your positions, in one place."
        action="Connect wallet"
        onAction={() => void connect()}
      >
        <p className="muted">
          Connect your Stellar wallet to see contributions, live claimable repayments, and refunds.
        </p>
      </ConnectPanel>
    );
  }
  const send = (method: Method, id: string) =>
    action.run(`${method}-${id}`, async () => {
      const { hash } = await submit(method, [address(wallet), u64(id)]);
      return hash;
    });
  return (
    <>
      <section className="page-hero">
        <div>
          <p className="eyebrow">Lender portfolio</p>
          <h1>Your energy-backed positions.</h1>
          <p>
            Claimable values are read live from the contract. Refunds return exactly your original
            contribution when a raise expires unfilled or the money is never sent to the supplier.
          </p>
        </div>
      </section>
      <ErrorMessage>{error}</ErrorMessage>
      <ErrorMessage>{action.error}</ErrorMessage>
      <ConfirmedTransaction hash={action.result} explorerUrl={config.explorerUrl} />
      {loading && <div className="loading">Loading positions…</div>}
      {positions?.length === 0 && (
        <EmptyState title="No lender positions yet">
          Choose a kiosk in the <Link to="/">marketplace</Link> and make your first contribution.
        </EmptyState>
      )}
      <div className="stack">
        {positions?.map((position) => (
          <PositionCard
            key={position.id}
            position={position}
            code={config.token.code}
            refundable={refundAvailable(position, now)}
            pending={action.pending}
            onSend={(method) => void send(method, position.id)}
          />
        ))}
      </div>
    </>
  );
}

function PositionCard({
  position,
  code,
  refundable,
  pending,
  onSend,
}: {
  position: PositionView;
  code: string;
  refundable: boolean;
  pending: string;
  onSend: (method: Method) => void;
}) {
  return (
    <section className="panel position-card">
      <div>
        <p className="eyebrow">Loan #{position.id}</p>
        <h3>
          <Link to={`/loans/${position.id}`}>{loanName(position)}</Link>
        </h3>
        <PhaseBadge phase={position.phase} />
      </div>
      <div>
        <small className="muted">Contributed</small>
        <Amount value={position.contributed} code={code} />
      </div>
      <div>
        <small className="muted">Claimed / claimable</small>
        <Amount value={position.claimed} code={code} />
        <div>
          <Amount value={position.claimable} code={code} className="muted" />
        </div>
      </div>
      <div className="action-row">
        {position.refunded ? (
          <span className="muted">Refunded</span>
        ) : refundable ? (
          <button
            className="danger-button"
            disabled={pending !== ""}
            onClick={() => onSend("refund")}
          >
            {pending === `refund-${position.id}` ? "Refunding…" : "Refund"}
          </button>
        ) : (
          <button
            className="primary-button"
            disabled={pending !== "" || BigInt(position.claimable) <= 0n}
            onClick={() => onSend("claim")}
          >
            {pending === `claim-${position.id}` ? "Claiming…" : "Claim"}
          </button>
        )}
      </div>
    </section>
  );
}
