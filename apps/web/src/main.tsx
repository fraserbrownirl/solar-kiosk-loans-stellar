import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router-dom";

import { AppProvider } from "./AppProvider.js";
import { Layout } from "./Layout.js";
import { AdminPage } from "./pages/admin/AdminPage.js";
import { OwnerPage } from "./pages/admin/OwnerPage.js";
import { LoanPage } from "./pages/loan/LoanPage.js";
import { MarketplacePage } from "./pages/MarketplacePage.js";
import { OperatorPage } from "./pages/OperatorPage.js";
import { PortfolioPage } from "./pages/PortfolioPage.js";
import "./styles.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <AppProvider>
      <BrowserRouter>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<MarketplacePage />} />
            <Route path="/loans/:id" element={<LoanPage />} />
            <Route path="/portfolio" element={<PortfolioPage />} />
            <Route path="/operator" element={<OperatorPage />} />
            <Route path="/admin" element={<AdminPage />} />
            <Route path="/admin/owner" element={<OwnerPage />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </AppProvider>
  </React.StrictMode>,
);
