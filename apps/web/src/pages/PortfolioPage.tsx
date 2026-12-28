import { useState } from "react";
import { Link } from "react-router-dom";

import { api } from "../api.js";
import { Amount, EmptyState, PhaseBadge } from "../components.js";
import { signTransaction, useApp, walletSession } from "../context.js";
import { useRefresh } from "../hooks.js";
import { address, friendlyError, u64 } from "../stellar.js";

export function PortfolioPage() {
  const { config, client, address: walletAddress, connect } = useApp();
  const {
    value: positions,
    loading,
    error,
    refresh,
  } = useRefresh(
    () => (walletAddress ? api.positions(walletAddress) : Promise.resolve([])),
    [walletAddress],
  );
  const [pending, setPending] = useState("");
  const [actionError, setActionError] = useState("");
  const [hash, setHash] = useState("");
  if (!config || !client) return <div className="loading">Loading deployment configuration…</div>;
  if (!walletAddress)
    return (
      <div className="panel connect-panel">
        <p className="eyebrow">Lender portfolio</p>
        <h1>Your positions, in one place.</h1>
        <p className="muted">
          Connect your Stellar wallet to see contributions, live claimable repayments, and refunds.
        </p>
        <button className="primary-button" onClick={() => void connect()}>
          Connect wallet
        </button>
      </div>
    );
  const act = async (key: string, method: "claim" | "refund", id: string) => {
    setPending(`${method}-${key}`);
    setActionError("");
    try {
      const { hash: confirmed } = await client.submit(
        walletSession(walletAddress),
        signTransaction,
        method,
        [address(walletAddress), u64(id)],
      );
      setHash(confirmed);
      await refresh();
    } catch (reason) {
      setActionError(friendlyError(reason));
    } finally {
      setPending("");
    }
  };
  return (
    <>
      <section className="page-hero">
        <div>
          <p className="eyebrow">Lender portfolio</p>
          <h1>Your energy-backed positions.</h1>
          <p>
            Claimable values are read live from the contract. Refunds return exactly your original
            contribution when a raise expires unfilled.
          </p>
        </div>
      </section>
      {error && <div className="form-error">{error}</div>}
      {actionError && <div className="form-error">{actionError}</div>}
      {hash && (
        <div className="form-success">
          Confirmed:{" "}
          <a
            className="tx-link"
            href={`${config.explorerUrl}/tx/${hash}`}
            target="_blank"
            rel="noreferrer"
          >
            {hash} ↗
          </a>
        </div>
      )}
      {loading ? (
        <div className="loading">Loading positions…</div>
      ) : positions?.length ? (
        <div className="stack">
          {positions.map((position) => {
            const refund =
              position.phase === "Refunding" ||
              (position.phase === "Funding" && position.funding_deadline * 1000 < Date.now());
            return (
              <section className="panel position-card" key={position.id}>
                <div>
                  <p className="eyebrow">Loan #{position.id}</p>
                  <h3>
                    <Link to={`/loans/${position.id}`}>
                      {position.display_name || `Solar kiosk #${position.id}`}
                    </Link>
                  </h3>
                  <PhaseBadge phase={position.phase} />
                </div>
                <div>
                  <small className="muted">Contributed</small>
                  <Amount value={position.contributed} code={config.token.code} />
                </div>
                <div>
                  <small className="muted">Claimed / claimable</small>
                  <Amount value={position.claimed} code={config.token.code} />
                  <div>
                    <Amount value={position.claimable} code={config.token.code} className="muted" />
                  </div>
                </div>
                <div className="action-row">
                  {refund ? (
                    <button
                      className="danger-button"
                      disabled={pending !== ""}
                      onClick={() => void act(position.id, "refund", position.id)}
                    >
                      {pending === `refund-${position.id}` ? "Refunding…" : "Refund"}
                    </button>
                  ) : (
                    <button
                      className="primary-button"
                      disabled={pending !== "" || BigInt(position.claimable) <= 0n}
                      onClick={() => void act(position.id, "claim", position.id)}
                    >
                      {pending === `claim-${position.id}` ? "Claiming…" : "Claim"}
                    </button>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        <EmptyState title="No lender positions yet">
          Choose a kiosk in the <Link to="/">marketplace</Link> and make your first contribution.
        </EmptyState>
      )}
    </>
  );
}
