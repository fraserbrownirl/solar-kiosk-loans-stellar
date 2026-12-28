import { NavLink, Outlet } from "react-router-dom";

import { useApp } from "./context.js";
import { shortAddress } from "./format.js";

export function Layout() {
  const { config, address, connect, disconnect, error } = useApp();
  return (
    <div className="app-shell">
      <header className="site-header">
        <NavLink to="/" className="brand">
          <span className="brand-mark">
            <span />
          </span>
          <span>
            <strong>Light Up</strong>
            <small>Africa</small>
          </span>
        </NavLink>
        <nav className="main-nav" aria-label="Main navigation">
          <NavLink to="/" end>
            Marketplace
          </NavLink>
          <NavLink to="/portfolio">Portfolio</NavLink>
          <NavLink to="/operator">Operator</NavLink>
          <NavLink to="/admin">Admin</NavLink>
        </nav>
        <div className="wallet-area">
          {config && (
            <span className={`network-pill ${config.network}`}>
              <span />
              {config.network === "testnet" ? "Stellar Testnet" : "Stellar Mainnet"}
            </span>
          )}
          {address ? (
            <button className="wallet-button connected" onClick={disconnect} title="Sign out">
              <span className="wallet-dot" />
              {shortAddress(address)}
            </button>
          ) : (
            <button className="wallet-button" onClick={() => void connect()}>
              Connect wallet
            </button>
          )}
        </div>
      </header>
      {config?.network === "testnet" && (
        <div className="testnet-banner">
          <span>Demo with test funds</span>
          <a href="https://faucet.circle.com" target="_blank" rel="noreferrer">
            Get test USDC ↗
          </a>
          <a href="https://friendbot.stellar.org" target="_blank" rel="noreferrer">
            Get test XLM ↗
          </a>
        </div>
      )}
      {error && (
        <div className="global-error" role="alert">
          {error}
        </div>
      )}
      <main className="main-content">
        {config ? (
          <Outlet />
        ) : (
          !error && <div className="loading">Loading deployment configuration…</div>
        )}
      </main>
      <footer className="site-footer">
        <div className="brand footer-brand">
          <span className="brand-mark">
            <span />
          </span>
          <span>
            <strong>Light Up</strong>
            <small>Africa</small>
          </span>
        </div>
        <p>Real solar production. Transparent repayments. Open infrastructure.</p>
        <span>Built on Stellar + Victron VRM</span>
      </footer>
    </div>
  );
}
