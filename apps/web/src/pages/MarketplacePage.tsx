import { formatToken, type Phase } from "@solar/shared";
import { useState } from "react";

import { SolarHero } from "../SolarHero.js";
import { api } from "../api.js";
import { EmptyState, LoanCard } from "../components.js";
import { useApp } from "../context.js";
import { useRefresh } from "../hooks.js";

const filters: Array<{ label: string; value: Phase | "All" }> = [
  { label: "All loans", value: "All" },
  { label: "Funding", value: "Funding" },
  { label: "Active", value: "Active" },
  { label: "Repaid", value: "Repaid" },
];

export function MarketplacePage() {
  const { config } = useApp();
  const { value: loans, loading, error } = useRefresh(api.loans, []);
  const [filter, setFilter] = useState<Phase | "All">("All");
  if (!config) return <div className="loading">Loading deployment configuration…</div>;
  const values = loans ?? [];
  const visible = filter === "All" ? values : values.filter((loan) => loan.phase === filter);
  const totalPrincipal = values.reduce((sum, loan) => sum + BigInt(loan.terms.principal), 0n);
  const active = values.filter((loan) => loan.phase === "Active").length;
  return (
    <>
      <SolarHero />
      <div className="opportunities" id="opportunities">
        <h2>Loan opportunities</h2>
        {loans && <span>{formatToken(totalPrincipal)} {config.token.code} principal · {values.length} loans · {active} active</span>}
      </div>
      <div className="filter-row" aria-label="Filter loans">
        {filters.map((item) => <button key={item.value} className={filter === item.value ? "active" : ""} onClick={() => setFilter(item.value)}>{item.label}</button>)}
      </div>
      {error && <div className="form-error">{error}</div>}
      {loading ? <div className="loading">Loading loans from Stellar…</div> : visible.length ? (
        <div className="loan-grid">{visible.map((loan) => <LoanCard key={loan.id} loan={loan} tokenCode={config.token.code} />)}</div>
      ) : (
        <EmptyState title={values.length ? "No loans in this phase" : "The marketplace is ready for its first loan"}>
          {values.length ? "Choose another filter to see more kiosks." : "An admin can create and seed a loan from the admin workspace."}
        </EmptyState>
      )}
    </>
  );
}
