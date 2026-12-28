import type {
  LoanMetadataInput,
  LoanView,
  PositionView,
  ReportView,
  ReporterStatus,
  VictronComparison,
  WeekView,
} from "@solar/shared";

export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`/api${path}`, {
    ...init,
    headers: { "content-type": "application/json", ...init.headers },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error ?? `Request failed with HTTP ${response.status}`);
  return body as T;
}

export const api = {
  loans: () => request<LoanView[]>("/loans"),
  loan: (id: string) => request<LoanView>(`/loans/${encodeURIComponent(id)}`),
  reports: (id: string) => request<ReportView[]>(`/loans/${encodeURIComponent(id)}/reports`),
  weeks: (id: string) => request<WeekView[]>(`/loans/${encodeURIComponent(id)}/weeks`),
  victron: (id: string, day: number) =>
    request<VictronComparison>(`/loans/${encodeURIComponent(id)}/victron/${day}`),
  positions: (address: string) =>
    request<PositionView[]>(`/lenders/${encodeURIComponent(address)}/positions`),
  operatorLoans: (address: string) =>
    request<Array<LoanView & { open_invoices: WeekView[] }>>(
      `/operators/${encodeURIComponent(address)}/loans`,
    ),
  reporter: (token: string) =>
    request<ReporterStatus>("/admin/reporter", { headers: { authorization: `Bearer ${token}` } }),
  saveMetadata: (token: string, id: string, metadata: LoanMetadataInput) =>
    request<LoanView>(`/admin/loans/${encodeURIComponent(id)}/metadata`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      body: JSON.stringify(metadata),
    }),
  checkVrm: (token: string, siteId: string) =>
    request<{ accessible: boolean }>(`/admin/vrm/${encodeURIComponent(siteId)}`, {
      headers: { authorization: `Bearer ${token}` },
    }),
  queueReport: (token: string, id: string, day: number) =>
    request<{ status: string }>(
      `/admin/loans/${encodeURIComponent(id)}/reports/${encodeURIComponent(String(day))}`,
      {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
      },
    ),
};
