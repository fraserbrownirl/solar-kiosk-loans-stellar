import type { LoanMetadataInput, LoanView, PositionView, ReportView, ReporterStatus, WeekView } from "@solar/shared";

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
  loan: (id: string) => request<LoanView>(`/loans/${id}`),
  reports: (id: string) => request<ReportView[]>(`/loans/${id}/reports`),
  weeks: (id: string) => request<WeekView[]>(`/loans/${id}/weeks`),
  positions: (address: string) => request<PositionView[]>(`/lenders/${address}/positions`),
  operatorLoans: (address: string) => request<Array<LoanView & { open_invoices: WeekView[] }>>(`/operators/${address}/loans`),
  reporter: (token: string) => request<ReporterStatus>("/admin/reporter", { headers: { authorization: `Bearer ${token}` } }),
  saveMetadata: (token: string, id: string, metadata: LoanMetadataInput) => request<LoanView>(`/admin/loans/${id}/metadata`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
    body: JSON.stringify(metadata),
  }),
  checkVrm: (token: string, siteId: string) => request<{ accessible: boolean }>(`/admin/vrm/${siteId}`, { headers: { authorization: `Bearer ${token}` } }),
  queueReport: (token: string, id: string, day: number) => request<{ status: string }>(`/admin/loans/${id}/reports/${day}`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
  }),
};
