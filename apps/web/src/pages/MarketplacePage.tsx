import { formatToken, type Phase } from "@solar/shared";
import { useState } from "react";

import { SolarHero } from "../SolarHero.js";
import { EnergyRepayment } from "../EnergyRepayment.js";
import { api } from "../api.js";
import { EmptyState, ErrorMessage, LoanCard } from "../components.js";
import { useDeployment } from "../context.js";
import { useRefresh } from "../hooks.js";
import keynoteStill from "../kiosk-keynote.jpg";

const filters: Array<{ label: string; value: Phase | "All" }> = [
  { label: "All loans", value: "All" },
  { label: "Funding", value: "Funding" },
  { label: "Active", value: "Active" },
  { label: "Repaid", value: "Repaid" },
];

export function MarketplacePage() {
  const { config } = useDeployment();
  const { value: loans, loading, error } = useRefresh(api.loans);
  const [filter, setFilter] = useState<Phase | "All">("All");
  const [showHow, setShowHow] = useState(false);
  // Loans a lender can still fund come first, then the newest.
  const values = [...(loans ?? [])].sort(
    (left, right) =>
      Number(right.phase === "Funding") - Number(left.phase === "Funding") ||
      Number(right.id) - Number(left.id),
  );
  const visible = filter === "All" ? values : values.filter((loan) => loan.phase === filter);
  const totalPrincipal = values.reduce((sum, loan) => sum + BigInt(loan.terms.principal), 0n);
  const active = values.filter((loan) => loan.phase === "Active").length;
  return (
    <>
      <SolarHero
        code={config.token.code}
        onShowHow={() => setShowHow((current) => !current)}
        showHow={showHow}
      />
      {showHow && <EnergyRepayment code={config.token.code} />}
      <section className="kiosk-story" aria-label="Solar kiosk keynote">
        <span className="story-preview">
          <img src={keynoteStill} alt="" width="480" height="250" />
          <svg viewBox="0 0 36 36" aria-hidden="true">
            <circle cx="18" cy="18" r="18" fill="var(--solar)" />
            <path d="M14 10.5v15L26 18z" fill="var(--ink)" />
          </svg>
        </span>
        <span className="story-copy">
          <span className="eyebrow">Tether · Plan ₿ Forum 2026</span>
          <strong>How a family takes solar power home</strong>
          <span>
            Paolo Ardoino describes about 1,500 battery-swap kiosks serving 2 million people, and a
            plan for 100,000.
          </span>
          <small>
            Light Up Africa has no affiliation with Tether, Paolo Ardoino or the kiosk project he
            describes.
          </small>
        </span>
        <div className="story-links">
          <a
            className="story-watch"
            href="https://www.youtube.com/watch?v=kYogpV-XFdA&t=1033s"
            target="_blank"
            rel="noreferrer"
          >
            Watch on YouTube <span aria-hidden="true">↗</span>
          </a>
          <a
            className="story-source"
            href="https://x.com/paoloardoino/status/2115151361029611596"
            target="_blank"
            rel="noreferrer"
          >
            Source · Paolo Ardoino on X <span aria-hidden="true">↗</span>
          </a>
        </div>
      </section>
      <div className="opportunities" id="opportunities">
        <h2>Loan opportunities</h2>
        {loans && (
          <span>
            {formatToken(totalPrincipal)} {config.token.code} principal · {values.length} loans ·{" "}
            {active} active
          </span>
        )}
      </div>
      <div className="filter-row" aria-label="Filter loans">
        {filters.map((item) => (
          <button
            key={item.value}
            className={filter === item.value ? "active" : ""}
            onClick={() => setFilter(item.value)}
          >
            {item.label}
          </button>
        ))}
      </div>
      <ErrorMessage>{error}</ErrorMessage>
      {loading ? (
        <div className="loading">Loading loans from Stellar…</div>
      ) : visible.length ? (
        <div className="loan-grid">
          {visible.map((loan) => (
            <LoanCard key={loan.id} loan={loan} tokenCode={config.token.code} />
          ))}
        </div>
      ) : (
        !error && (
          <EmptyState
            title={
              values.length
                ? "No loans in this phase"
                : "The marketplace is ready for its first loan"
            }
          >
            {values.length
              ? "Choose another filter to see more kiosks."
              : "An admin can create and seed a loan from the admin workspace."}
          </EmptyState>
        )
      )}
    </>
  );
}
