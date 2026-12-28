import { formatToken } from "@solar/shared";

import { api } from "../../api.js";
import { ErrorMessage } from "../../components.js";
import { useDeployment } from "../../context.js";
import { useRefresh } from "../../hooks.js";

export function ReporterHealth() {
  const { config, adminToken } = useDeployment();
  const { value: reporter, error } = useRefresh(() => api.reporter(adminToken), adminToken);
  const failures = reporter?.failures ?? [];
  return (
    <>
      <ErrorMessage>{error}</ErrorMessage>
      <div className="two-column">
        <section className="panel">
          <h2>Reporter health</h2>
          <dl className="terms-list">
            <div className="wide">
              <dt>Address</dt>
              <dd className="code">{config.reporterAddress}</dd>
            </div>
            <div>
              <dt>XLM balance</dt>
              <dd>{reporter ? `${formatToken(reporter.xlm_balance)} XLM` : "Loading…"}</dd>
            </div>
            <div>
              <dt>Unresolved problems</dt>
              <dd>{failures.length}</dd>
            </div>
          </dl>
          <div className="info-callout" style={{ marginTop: 20 }}>
            All report, week-close, and storage transactions use one PostgreSQL-backed serial queue.
            Fund this account with XLM for reserves, fees, and storage.
          </div>
        </section>
        <section className="panel">
          <h2>Unresolved problems</h2>
          {failures.length ? (
            <div className="status-list">
              {failures.map((failure) => (
                <div className="status-item" key={failure.id}>
                  <span>
                    Loan #{failure.loan_id} · {failure.kind}
                  </span>
                  <span className="muted">{failure.last_error}</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="chart-empty">No reporter problems recorded.</div>
          )}
        </section>
      </div>
    </>
  );
}
