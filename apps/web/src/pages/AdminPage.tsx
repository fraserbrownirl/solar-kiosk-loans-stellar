import { formatToken, parseToken } from "@solar/shared";
import { xdr } from "@stellar/stellar-sdk";
import { useEffect, useState } from "react";

import { api } from "../api.js";
import { Amount, PhaseBadge, shortAddress } from "../components.js";
import { signTransaction, useApp, walletSession } from "../context.js";
import { useRefresh } from "../hooks.js";
import { address, friendlyError, loanTermsScVal, u64, validateAddress } from "../stellar.js";

const initialForm = {
  display_name: "",
  operator_name: "",
  town: "",
  country: "",
  description: "",
  photo_url: "",
  kit_description: "",
  vrm_site_id: "209689",
  principal: "5",
  return_percent: "25",
  rate_per_kwh: "0.01",
  funding_deadline: "",
  supplier: "",
  operator: "",
  reporter: "",
  latitude: "",
  longitude: "",
};

export function AdminPage() {
  const {
    config,
    client,
    address: walletAddress,
    connect,
    adminToken,
    adminSignIn,
    adminSignOut,
  } = useApp();
  const { value: loans, refresh } = useRefresh(api.loans, []);
  const { value: reporter, refresh: refreshReporter } = useRefresh(
    () => (adminToken ? api.reporter(adminToken) : Promise.resolve(null)),
    [adminToken],
  );
  const [tab, setTab] = useState("loans");
  const [form, setForm] = useState(initialForm);
  const [adminsText, setAdminsText] = useState("");
  const [activationDays, setActivationDays] = useState<Record<string, string>>({});
  const [reportDays, setReportDays] = useState<Record<string, string>>({});
  const [pending, setPending] = useState("");
  const [createdLoanId, setCreatedLoanId] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  useEffect(() => {
    if (config && !form.reporter)
      setForm((current) => ({ ...current, reporter: config.reporterAddress }));
  }, [config, form.reporter]);
  useEffect(() => {
    if (walletAddress && !adminsText) setAdminsText(walletAddress);
  }, [walletAddress, adminsText]);

  if (!config || !client) return <div className="loading">Loading deployment configuration…</div>;
  if (!walletAddress)
    return (
      <div className="panel connect-panel">
        <p className="eyebrow">Admin workspace</p>
        <h1>Manage the lending platform.</h1>
        <p className="muted">
          Connect a contract admin or owner wallet. Admin sign-in uses SEP-53 message signing.
        </p>
        <button className="primary-button" onClick={() => void connect()}>
          Connect admin wallet
        </button>
      </div>
    );
  if (!adminToken)
    return (
      <div className="panel connect-panel">
        <p className="eyebrow">Signed admin session</p>
        <h1>Verify {shortAddress(walletAddress)}.</h1>
        <p className="muted">
          Sign a single-use, five-minute challenge. The JWT stays in memory and expires after one
          hour.
        </p>
        {error && <div className="form-error">{error}</div>}
        <button
          className="primary-button"
          onClick={() => {
            setError("");
            void adminSignIn().catch((reason) => setError(friendlyError(reason)));
          }}
        >
          Sign in as admin
        </button>
      </div>
    );

  const run = async (name: string, action: () => Promise<unknown>) => {
    setPending(name);
    setError("");
    setSuccess("");
    try {
      await action();
      await Promise.all([refresh(), refreshReporter()]);
    } catch (reason) {
      setError(friendlyError(reason));
    } finally {
      setPending("");
    }
  };
  const update = (key: keyof typeof initialForm, value: string) =>
    setForm((current) => ({ ...current, [key]: value }));
  const metadata = {
    display_name: form.display_name,
    operator_name: form.operator_name,
    town: form.town,
    country: form.country,
    description: form.description,
    photo_url: form.photo_url,
    kit_description: form.kit_description,
    vrm_site_id: form.vrm_site_id,
    ...(form.latitude ? { latitude: Number(form.latitude) } : {}),
    ...(form.longitude ? { longitude: Number(form.longitude) } : {}),
  };
  const create = () =>
    run("create", async () => {
      for (const value of [form.supplier, form.operator, form.reporter]) {
        if (!validateAddress(value))
          throw new Error("Supplier, operator, and reporter must be valid Stellar accounts");
      }
      await Promise.all([
        client.checkAccountAndTrustline(form.supplier),
        client.checkAccountAndTrustline(form.operator),
      ]);
      await api.checkVrm(adminToken, form.vrm_site_id);
      const terms = {
        principal: parseToken(form.principal).toString(),
        return_bps: Math.round(Number(form.return_percent) * 100),
        rate_per_kwh: parseToken(form.rate_per_kwh).toString(),
        funding_deadline: Math.floor(Date.parse(form.funding_deadline) / 1000),
        supplier: form.supplier,
        operator: form.operator,
        reporter: form.reporter,
      };
      if (!Number.isSafeInteger(terms.funding_deadline))
        throw new Error("Choose a funding deadline");
      const { hash, result } = await client.submit(
        walletSession(walletAddress),
        signTransaction,
        "create_loan",
        [address(walletAddress), loanTermsScVal(terms)],
      );
      const id = BigInt(result as string | number | bigint).toString();
      setCreatedLoanId(id);
      try {
        await api.saveMetadata(adminToken, id, metadata);
        setCreatedLoanId("");
        setSuccess(`Loan #${id} created. ${hash}`);
        setForm({ ...initialForm, reporter: config.reporterAddress });
      } catch (reason) {
        throw new Error(
          `Loan #${id} created on Stellar (${hash}), but saving metadata failed: ${friendlyError(reason)}. Use "Retry metadata save" instead of creating a duplicate loan.`,
        );
      }
    });
  const retryMetadata = () =>
    run("retry-metadata", async () => {
      if (!createdLoanId) return;
      await api.saveMetadata(adminToken, createdLoanId, metadata);
      const id = createdLoanId;
      setCreatedLoanId("");
      setSuccess(`Metadata saved for loan #${id}.`);
      setForm({ ...initialForm, reporter: config.reporterAddress });
    });
  const disburse = (id: string, supplier: string, operator: string) =>
    run(`disburse-${id}`, async () => {
      await Promise.all([
        client.checkAccountAndTrustline(supplier),
        client.checkAccountAndTrustline(operator),
      ]);
      const { hash } = await client.submit(
        walletSession(walletAddress),
        signTransaction,
        "disburse",
        [u64(id)],
      );
      setSuccess(`Loan #${id} disbursed. ${hash}`);
    });
  const activate = (id: string) =>
    run(`activate-${id}`, async () => {
      const date = activationDays[id];
      if (!date) throw new Error("Choose the first reporting day");
      const firstDay = Math.floor(Date.parse(`${date}T00:00:00Z`) / 1000);
      const { hash } = await client.submit(
        walletSession(walletAddress),
        signTransaction,
        "activate",
        [u64(id), u64(firstDay)],
      );
      setSuccess(`Loan #${id} activated. ${hash}`);
    });
  const setAdmins = () =>
    run("admins", async () => {
      const admins = adminsText.split(/[\s,]+/).filter(Boolean);
      if (
        admins.length < 1 ||
        admins.length > 10 ||
        new Set(admins).size !== admins.length ||
        admins.some((value) => !validateAddress(value))
      ) {
        throw new Error("Enter 1–10 distinct, valid Stellar addresses");
      }
      const { hash } = await client.submit(
        walletSession(walletAddress),
        signTransaction,
        "set_admins",
        [xdr.ScVal.scvVec(admins.map(address))],
      );
      setSuccess(`Admin list updated. ${hash}`);
    });
  const checkVrm = () =>
    run("vrm", async () => {
      await api.checkVrm(adminToken, form.vrm_site_id);
      setSuccess(`VRM site ${form.vrm_site_id} is accessible`);
    });
  const queueReport = (id: string) =>
    run(`report-${id}`, async () => {
      const day = reportDays[id];
      if (!day) throw new Error("Choose a UTC report day");
      const timestamp = Math.floor(Date.parse(`${day}T00:00:00Z`) / 1000);
      await api.queueReport(adminToken, id, timestamp);
      setSuccess(`Report for ${day} joined the serial reporter queue`);
    });
  return (
    <>
      <section className="page-hero">
        <div>
          <p className="eyebrow">Signed admin workspace</p>
          <h1>Operate with evidence.</h1>
          <p>
            Create loans, manage their lifecycle, inspect VRM health, and keep the reporter funded.
            Signed in as {shortAddress(walletAddress)}.
          </p>
        </div>
        <button className="secondary-button" onClick={adminSignOut}>
          Sign out
        </button>
      </section>
      <div className="admin-tabs">
        {["loans", "create", "reporter", "owner"].map((item) => (
          <button key={item} className={tab === item ? "active" : ""} onClick={() => setTab(item)}>
            {item === "create"
              ? "Create loan"
              : item === "loans"
                ? "Loan management"
                : item === "reporter"
                  ? "Reporter & VRM"
                  : "Owner settings"}
          </button>
        ))}
      </div>
      {error && (
        <div className="form-error" role="alert">
          {error}
        </div>
      )}
      {success && <div className="form-success">{success}</div>}
      {tab === "create" && (
        <div className="two-column">
          <section className="panel">
            <h2>On-chain terms</h2>
            <div className="form-grid">
              <div className="field">
                <label>Principal ({config.token.code})</label>
                <input
                  inputMode="decimal"
                  value={form.principal}
                  onChange={(e) => update("principal", e.target.value)}
                />
              </div>
              <div className="field">
                <label>Fixed return (%)</label>
                <input
                  inputMode="decimal"
                  value={form.return_percent}
                  onChange={(e) => update("return_percent", e.target.value)}
                />
              </div>
              <div className="field">
                <label>Rate per kWh ({config.token.code})</label>
                <input
                  inputMode="decimal"
                  value={form.rate_per_kwh}
                  onChange={(e) => update("rate_per_kwh", e.target.value)}
                />
              </div>
              <div className="field">
                <label>Funding deadline</label>
                <input
                  type="datetime-local"
                  value={form.funding_deadline}
                  onChange={(e) => update("funding_deadline", e.target.value)}
                />
              </div>
              <div className="field full">
                <label>Supplier address</label>
                <input
                  value={form.supplier}
                  onChange={(e) => update("supplier", e.target.value)}
                  placeholder="G…"
                />
              </div>
              <div className="field full">
                <label>Operator address</label>
                <input
                  value={form.operator}
                  onChange={(e) => update("operator", e.target.value)}
                  placeholder="G…"
                />
              </div>
              <div className="field full">
                <label>Reporter address</label>
                <input value={form.reporter} readOnly />
              </div>
            </div>
          </section>
          <section className="panel">
            <h2>Marketplace metadata</h2>
            <div className="field">
              <label>Display name</label>
              <input
                value={form.display_name}
                onChange={(e) => update("display_name", e.target.value)}
              />
            </div>
            <div className="form-grid">
              <div className="field">
                <label>Operator name</label>
                <input
                  value={form.operator_name}
                  onChange={(e) => update("operator_name", e.target.value)}
                />
              </div>
              <div className="field">
                <label>VRM site ID</label>
                <input
                  value={form.vrm_site_id}
                  onChange={(e) => update("vrm_site_id", e.target.value)}
                />
              </div>
            </div>
            <div className="form-grid">
              <div className="field">
                <label>Town</label>
                <input value={form.town} onChange={(e) => update("town", e.target.value)} />
              </div>
              <div className="field">
                <label>Country</label>
                <input value={form.country} onChange={(e) => update("country", e.target.value)} />
              </div>
            </div>
            <div className="form-grid">
              <div className="field">
                <label>Latitude (optional)</label>
                <input
                  inputMode="decimal"
                  value={form.latitude}
                  onChange={(e) => update("latitude", e.target.value)}
                />
              </div>
              <div className="field">
                <label>Longitude (optional)</label>
                <input
                  inputMode="decimal"
                  value={form.longitude}
                  onChange={(e) => update("longitude", e.target.value)}
                />
              </div>
            </div>
            <div className="field">
              <label>Description</label>
              <textarea
                value={form.description}
                onChange={(e) => update("description", e.target.value)}
              />
            </div>
            <div className="field">
              <label>Photo URL</label>
              <input
                type="url"
                value={form.photo_url}
                onChange={(e) => update("photo_url", e.target.value)}
              />
            </div>
            <div className="field">
              <label>Charging kit</label>
              <textarea
                value={form.kit_description}
                onChange={(e) => update("kit_description", e.target.value)}
              />
            </div>
            <div className="action-row">
              <button
                className="secondary-button"
                disabled={pending !== ""}
                onClick={() => void checkVrm()}
              >
                Check VRM access
              </button>
              {createdLoanId ? (
                <button
                  className="primary-button solar"
                  disabled={pending !== ""}
                  onClick={() => void retryMetadata()}
                >
                  {pending === "retry-metadata"
                    ? "Saving…"
                    : `Retry metadata save (#${createdLoanId})`}
                </button>
              ) : (
                <button
                  className="primary-button solar"
                  disabled={
                    pending !== "" || !form.display_name || !form.supplier || !form.operator
                  }
                  onClick={() => void create()}
                >
                  {pending === "create" ? "Creating…" : "Create on Stellar"}
                </button>
              )}
            </div>
          </section>
        </div>
      )}
      {tab === "loans" && (
        <div className="stack">
          {loans?.map((loan) => (
            <section className="panel" key={loan.id}>
              <div className="panel-heading">
                <div>
                  <p className="eyebrow">
                    Loan #{loan.id} · Manager {shortAddress(loan.manager)}
                  </p>
                  <h2>{loan.display_name || `Solar kiosk #${loan.id}`}</h2>
                </div>
                <PhaseBadge phase={loan.phase} />
              </div>
              <div className="detail-stat-grid">
                <div className="detail-stat">
                  <small>Raised</small>
                  <Amount value={loan.raised} code={config.token.code} />
                </div>
                <div className="detail-stat">
                  <small>Arrears</small>
                  <Amount value={loan.arrears} code={config.token.code} />
                </div>
                <div className="detail-stat">
                  <small>VRM site</small>
                  <strong>{loan.vrm_site_id}</strong>
                </div>
                <div className="detail-stat">
                  <small>Last VRM data</small>
                  <strong>
                    {loan.last_vrm_data_at
                      ? new Date(loan.last_vrm_data_at * 1000).toLocaleDateString()
                      : "No data"}
                  </strong>
                </div>
              </div>
              {loan.vrm_error && <div className="form-error">{loan.vrm_error}</div>}
              <div className="action-row">
                {loan.phase === "Funded" && (
                  <button
                    className="primary-button"
                    disabled={pending !== ""}
                    onClick={() => void disburse(loan.id, loan.terms.supplier, loan.terms.operator)}
                  >
                    Disburse principal
                  </button>
                )}
                {loan.phase === "Disbursed" && (
                  <>
                    <input
                      type="date"
                      aria-label={`First day for loan ${loan.id}`}
                      value={activationDays[loan.id] ?? ""}
                      onChange={(e) =>
                        setActivationDays((current) => ({ ...current, [loan.id]: e.target.value }))
                      }
                    />
                    <button
                      className="primary-button"
                      disabled={pending !== ""}
                      onClick={() => void activate(loan.id)}
                    >
                      Activate & backfill
                    </button>
                  </>
                )}
                {loan.phase === "Active" && (
                  <>
                    <input
                      type="date"
                      aria-label={`Report day for loan ${loan.id}`}
                      value={reportDays[loan.id] ?? ""}
                      onChange={(e) =>
                        setReportDays((current) => ({ ...current, [loan.id]: e.target.value }))
                      }
                    />
                    <button
                      className="secondary-button"
                      disabled={pending !== ""}
                      onClick={() => void queueReport(loan.id)}
                    >
                      Queue daily report
                    </button>
                  </>
                )}
              </div>
            </section>
          ))}
        </div>
      )}
      {tab === "reporter" && (
        <div className="two-column">
          <section className="panel">
            <h2>Reporter health</h2>
            <dl className="terms-list">
              <div className="wide">
                <dt>Address</dt>
                <dd className="code">{reporter?.address ?? config.reporterAddress}</dd>
              </div>
              <div>
                <dt>XLM balance</dt>
                <dd>{reporter ? `${formatToken(reporter.xlm_balance)} XLM` : "Loading…"}</dd>
              </div>
              <div>
                <dt>Failed attempts</dt>
                <dd>{reporter?.failures.length ?? 0}</dd>
              </div>
            </dl>
            <div className="info-callout" style={{ marginTop: 20 }}>
              All report, week-close, and TTL transactions use one PostgreSQL-backed serial queue.
              Fund this account with XLM for reserves, fees, and storage.
            </div>
          </section>
          <section className="panel">
            <h2>Recent failures</h2>
            {reporter?.failures.length ? (
              <div className="status-list">
                {reporter.failures.map((failure) => (
                  <div className="status-item" key={failure.id}>
                    <span>
                      Loan #{failure.loan_id} · {failure.kind}
                    </span>
                    <span className="muted">{failure.last_error}</span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="chart-empty">No reporter failures recorded.</div>
            )}
          </section>
        </div>
      )}
      {tab === "owner" && (
        <section className="panel">
          <h2>Contract admin list</h2>
          <p className="muted">
            Only the contract owner can replace this list. Removing an admin blocks new loans but
            preserves their manager role on existing loans.
          </p>
          <div className="field">
            <label>1–10 addresses, one per line</label>
            <textarea
              style={{ minHeight: 180 }}
              value={adminsText}
              onChange={(e) => setAdminsText(e.target.value)}
            />
          </div>
          <button
            className="primary-button"
            disabled={pending !== ""}
            onClick={() => void setAdmins()}
          >
            {pending === "admins" ? "Updating…" : "Replace admin list"}
          </button>
        </section>
      )}
    </>
  );
}
