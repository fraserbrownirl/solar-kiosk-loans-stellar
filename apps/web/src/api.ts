import type {
  LoanMetadataInput,
  LoanView,
  OperatorLoanView,
  PositionView,
  PublicConfig,
  ReporterStatus,
  ReportView,
  VictronComparison,
  VrmSiteCheck,
  WeekView,
} from "@solar/shared";

export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body) headers.set("content-type", "application/json");
  const response = await fetch(`/api${path}`, { ...init, headers });
  const body = (await response.json().catch(() => ({}))) as { error?: string };
  if (!response.ok) throw new Error(body.error ?? `Request failed with HTTP ${response.status}`);
  return body as T;
}

const authorized = (token: string) => ({ headers: { authorization: `Bearer ${token}` } });
const post = (body: unknown) => ({ method: "POST", body: JSON.stringify(body) });

export const api = {
  config: () => request<PublicConfig>("/config"),
  loans: () => request<LoanView[]>("/loans"),
  loan: (id: string) => request<LoanView>(`/loans/${encodeURIComponent(id)}`),
  reports: (id: string) => request<ReportView[]>(`/loans/${encodeURIComponent(id)}/reports`),
  weeks: (id: string) => request<WeekView[]>(`/loans/${encodeURIComponent(id)}/weeks`),
  victron: (id: string, day: number) =>
    request<VictronComparison>(`/loans/${encodeURIComponent(id)}/victron/${day}`),
  positions: (address: string) => request<PositionView[]>(`/lenders/${address}/positions`),
  operatorLoans: (address: string) => request<OperatorLoanView[]>(`/operators/${address}/loans`),

  challenge: (wallet: string) =>
    request<{ id: string; message: string }>("/auth/challenge", post({ wallet })),
  login: (credentials: { id: string; wallet: string; signature: string }) =>
    request<{ token: string }>("/auth/login", post(credentials)),

  reporter: (token: string) => request<ReporterStatus>("/admin/reporter", authorized(token)),
  checkVrm: (token: string, siteId: string) =>
    request<VrmSiteCheck>(`/admin/vrm/${encodeURIComponent(siteId)}`, authorized(token)),
  saveMetadata: (token: string, id: string, metadata: LoanMetadataInput) =>
    request<LoanView>(`/admin/loans/${id}/metadata`, { ...authorized(token), ...post(metadata) }),
  queueReport: (token: string, id: string, day: number) =>
    request<{ status: string }>(`/admin/loans/${id}/reports/${day}`, {
      ...authorized(token),
      method: "POST",
    }),
};
