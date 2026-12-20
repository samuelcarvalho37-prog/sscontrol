import { getApiUrl, getDevelopmentTenantSlug, usesNodeApi } from "./config";

export interface PlatformTenantSummary {
  tenant_id: string;
  display_name: string;
  slug: string;
  tenant_status: string;
  environment: string;
  created_at: string;
  plan_code: string | null;
  plan_name: string | null;
  subscription_status: string | null;
  subscription_ends_at: string | null;
  subscription_id: string | null;
  monthly_price: number | string | null;
  discount_percent: number | string | null;
  implementation_days: number | null;
  feature_codes: string[];
  initial_admin_created?: boolean;
}

export interface PlatformPlan {
  plan_id: string;
  code: string;
  name: string;
  description: string;
  status: "DRAFT" | "ACTIVE" | "RETIRED";
  version: number;
  monthly_price: number | string;
  features: Array<{ code: string; name: string; description: string; module: string }>;
}

export interface PlatformFeature {
  code: string;
  name: string;
  description: string;
  module: string;
}

export interface PlatformModuleMetric {
  module: string;
  calls: number;
  serverErrors: number;
  deniedRequests: number;
  p95Ms: number;
  averageMs: number;
  state: "INSUFFICIENT_DATA" | "HEALTHY" | "WARNING" | "CRITICAL";
  capabilities: Array<{
    capability: string;
    calls: number;
    p95Ms: number;
    serverErrors: number;
    state: string;
  }>;
}

export interface PlatformSupportRequest {
  request_id: string;
  tenant_id: string;
  tenant_name: string;
  requester_id: string;
  topic: string;
  module: string;
  summary: string;
  technical_context: string;
  request_id_header: string | null;
  status: "OPEN" | "IN_PROGRESS" | "WAITING_CUSTOMER" | "RESOLVED" | "CLOSED";
  created_at: string;
  updated_at: string;
  scheduled_at: string | null;
  service_mode: "REMOTE" | "ONSITE";
  response_note?: string | null;
  responded_at?: string | null;
  attachments?: Array<{ object_id: string; original_name: string; media_type: string }>;
}

export interface PlatformSession {
  token: string;
  expires_at: string;
  operator: { id: string; login: string; name: string };
  password_change_required?: boolean;
}

export type PlatformSalesStage =
  | "NEW"
  | "ANALYSIS"
  | "PROPOSAL"
  | "CLOSED_TO_ACTIVATE"
  | "ACTIVATED"
  | "LOST";

export interface PlatformSalesOpportunity {
  opportunity_id: string;
  company_name: string;
  contact_name: string;
  contact_email: string | null;
  city: string;
  state_code: string;
  plan_name: string;
  monthly_revenue: number | string;
  user_count: number;
  equipment_count: number;
  summary: string;
  stage: PlatformSalesStage;
  owner_operator_id: string | null;
  owner_name: string | null;
  activated_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface PlatformOperatorSummary {
  operator_id: string;
  login_name: string;
  display_name: string;
  status: "ACTIVE";
  last_login_at: string | null;
}

const API_TIMEOUT_MS = 20_000;

function apiRoot(): string {
  const configured = getApiUrl().trim();
  if (!configured)
    throw new Error("Configure a URL da API antes de acessar este console.");
  if (!usesNodeApi())
    throw new Error("O console da plataforma requer a API Node.");
  return configured.replace(/\/+$/u, "").replace(/\/v1$/u, "");
}

function devHeaders(): Record<string, string> {
  const slug = getDevelopmentTenantSlug();
  return slug ? { "X-VORQIX-DEV-TENANT": slug } : {};
}

async function request<T>(
  path: string,
  options: { method?: string; token?: string; body?: unknown; signal?: AbortSignal } = {},
): Promise<T> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), API_TIMEOUT_MS);
  const headers: Record<string, string> = {
    Accept: "application/json",
    ...devHeaders(),
  };
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  try {
    const response = await fetch(`${apiRoot()}${path}`, {
      method: options.method ?? "GET",
      headers,
      body:
        options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: options.signal ? AbortSignal.any([controller.signal, options.signal]) : controller.signal,
      cache: "no-store",
    });
    const envelope = (await response.json()) as {
      ok?: boolean;
      data?: T;
      error?: { message?: string };
    };
    if (!response.ok || !envelope.ok || envelope.data === undefined) {
      throw new Error(
        envelope.error?.message ||
          `A API respondeu com HTTP ${response.status}.`,
      );
    }
    return envelope.data;
  } finally {
    window.clearTimeout(timeout);
  }
}

export function loginPlatform(
  login: string,
  password: string,
  code: string,
): Promise<PlatformSession> {
  return request("/v1/platform/auth/login", {
    method: "POST",
    body: { login, password, code },
  });
}

export function changePlatformPassword(
  token: string,
  currentPassword: string,
  newPassword: string,
): Promise<{ changed: boolean }> {
  return request('/v1/platform/auth/change-password', {
    method: 'POST',
    token,
    body: { current_password: currentPassword, new_password: newPassword },
  });
}

export function getPlatformSession(token: string) {
  return request<{
    operator: PlatformSession['operator'];
    password_change_required: boolean;
  }>(
    "/v1/platform/auth/session",
    { token },
  );
}

export function logoutPlatform(
  token: string,
): Promise<{ logged_out: boolean }> {
  return request("/v1/platform/auth/logout", {
    method: "POST",
    token,
    body: {},
  });
}

export function listPlatformTenants(
  token: string,
): Promise<{ items: PlatformTenantSummary[] }> {
  return request("/v1/platform/tenants", { token });
}

export function listPlatformSalesOpportunities(token: string): Promise<{ items: PlatformSalesOpportunity[] }> {
  return request("/v1/platform/sales-opportunities", { token });
}

export function listPlatformOperators(token: string): Promise<{ items: PlatformOperatorSummary[] }> {
  return request("/v1/platform/operators", { token });
}

export function createPlatformSalesOpportunity(token: string, input: {
  company_name: string;
  contact_name: string;
  contact_email?: string;
  city?: string;
  state_code?: string;
  plan_name?: string;
  monthly_revenue: number;
  user_count: number;
  equipment_count: number;
  summary?: string;
}): Promise<{ opportunity_id: string }> {
  return request("/v1/platform/sales-opportunities", { method: "POST", token, body: input });
}

export function updatePlatformSalesOpportunityStage(
  token: string,
  opportunityId: string,
  stage: PlatformSalesStage,
): Promise<{ updated: boolean }> {
  return request(`/v1/platform/sales-opportunities/${encodeURIComponent(opportunityId)}/stage`, {
    method: "PATCH", token, body: { stage },
  });
}

export function createPlatformTenant(token: string, input: {
  display_name: string;
  legal_name: string;
  tax_identifier?: string;
  slug: string;
  environment: "DEVELOPMENT" | "HOMOLOGATION" | "PRODUCTION";
  plan_id?: string;
  monthly_price?: number;
  discount_percent?: number;
  implementation_days?: number;
  feature_codes?: string[];
}): Promise<{ tenant_id: string; subscription_id: string | null }> {
  return request("/v1/platform/tenants", { method: "POST", token, body: input });
}

export function createPlatformTenantInitialAdmin(token: string, tenantId: string, input: {
  name: string;
  employee_number: string;
  email: string;
}): Promise<{ user_id: string; login: string; temporary_password: string }> {
  return request(`/v1/platform/tenants/${encodeURIComponent(tenantId)}/initial-admin`, {
    method: "POST", token, body: input,
  });
}

export function resetPlatformTenantInitialAdmin(token: string, tenantId: string): Promise<{
  user_id: string;
  login: string;
  name: string;
  email: string | null;
  temporary_password: string;
}> {
  return request(`/v1/platform/tenants/${encodeURIComponent(tenantId)}/initial-admin/reset`, {
    method: "POST", token, body: {},
  });
}

export function listPlatformPlans(token: string) {
  return request<{ items: PlatformPlan[] }>("/v1/platform/plans", { token });
}

export function listPlatformFeatures(token: string) {
  return request<{ items: PlatformFeature[] }>("/v1/platform/features", { token });
}

export function savePlatformPlan(token: string, input: Omit<PlatformPlan, "plan_id" | "version" | "features"> & { plan_id?: string; feature_codes: string[]; permission_policy?: PlatformPermissionPolicy }) {
  const { plan_id, ...body } = input;
  return request<{ plan_id: string }>(plan_id ? `/v1/platform/plans/${encodeURIComponent(plan_id)}` : "/v1/platform/plans", {
    method: plan_id ? "PUT" : "POST", token, body,
  });
}

export function updatePlatformTenantSubscription(token: string, tenantId: string, input: {
  plan_id: string; status: string; monthly_price: number; discount_percent: number;
  implementation_days: number; feature_codes: string[];
}) {
  return request<{ subscription_id: string }>(`/v1/platform/tenants/${encodeURIComponent(tenantId)}/subscription`, {
    method: "PATCH", token, body: input,
  });
}

export function updatePlatformTenantStatus(token: string, tenantId: string, status: 'ACTIVE' | 'SUSPENDED') {
  return request<{ status: string }>(`/v1/platform/tenants/${encodeURIComponent(tenantId)}/status`, {
    method: 'PATCH', token, body: { status },
  });
}

export function readPlatformTelemetry(token: string): Promise<{
  window_minutes: number;
  source: string;
  tenants: Array<{ tenant_id: string; modules: PlatformModuleMetric[] }>;
  backup_storage: Array<{ tenant_id: string; backups_count: number; bytes_total: string; latest_backup_at: string | null }>;
}> {
  return request("/v1/platform/telemetry", { token });
}

export function listPlatformSupportRequests(
  token: string,
): Promise<{ items: PlatformSupportRequest[] }> {
  return request("/v1/platform/support-requests", { token });
}

export function updatePlatformSupportRequest(
  token: string,
  requestId: string,
  status: PlatformSupportRequest["status"],
  scheduledAt?: string | null,
  serviceMode?: "REMOTE" | "ONSITE",
  responseNote?: string | null,
): Promise<{ updated: boolean }> {
  return request(
    `/v1/platform/support-requests/${encodeURIComponent(requestId)}`,
    { method: "PATCH", token, body: { status, scheduled_at: scheduledAt, service_mode: serviceMode, response_note: responseNote } },
  );
}

export function createTenantSupportRequest(
  token: string,
  input: {
    topic: string;
    module: string;
    summary: string;
    technical_context: string;
    screenshots: File[];
  },
): Promise<{ id: string; status: string }> {
  const body = new FormData();
  body.set("topic", input.topic);
  body.set("module", input.module);
  body.set("summary", input.summary);
  body.set("technical_context", input.technical_context);
  input.screenshots.forEach((file) => body.append("screenshots", file, file.name));
  return multipartRequest("/v1/platform/support-requests", token, body);
}

export function listTenantSupportRequests(token: string) {
  return request<{ items: PlatformSupportRequest[] }>("/v1/platform/my-support-requests", { token });
}

export async function fetchSupportAttachment(token: string, objectId: string, audience: "platform" | "tenant" = "platform"): Promise<Blob> {
  const path = audience === "tenant" ? "my-support-attachments" : "support-attachments";
  const response = await fetch(`${apiRoot()}/v1/platform/${path}/${encodeURIComponent(objectId)}`, {
    headers: { Accept: "image/*", Authorization: `Bearer ${token}`, ...devHeaders() },
    cache: "no-store",
  });
  if (!response.ok) throw new Error("Não foi possível abrir a imagem do chamado.");
  return response.blob();
}

async function multipartRequest<T>(path: string, token: string, body: FormData): Promise<T> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 90_000);
  try {
    const response = await fetch(`${apiRoot()}${path}`, {
      method: "POST", headers: { Accept: "application/json", Authorization: `Bearer ${token}`, ...devHeaders() },
      body, signal: controller.signal, cache: "no-store",
    });
    const envelope = await response.json() as { ok?: boolean; data?: T; error?: { message?: string } };
    if (!response.ok || !envelope.ok || envelope.data === undefined)
      throw new Error(envelope.error?.message ?? `A API respondeu com HTTP ${response.status}.`);
    return envelope.data;
  } finally {
    window.clearTimeout(timeout);
  }
}

export interface PlatformPermissionDefinition {
  id: string;
  nome: string;
  grupo: string;
  acao: string;
  impacto: string;
  critico: boolean;
  dependencias: string[];
  feature: string | null;
}

export interface PlatformPermissionPolicy {
  personalizavel: boolean;
  permissoes: string[] | null;
}

export function getPlatformPermissionCatalog(token: string, signal?: AbortSignal) {
  return request<{ items: PlatformPermissionDefinition[] }>("/v1/platform/permissions/catalog", { token, signal });
}

export function getPlatformPlanPermissions(token: string, planId: string, signal?: AbortSignal) {
  return request<PlatformPermissionPolicy>(`/v1/platform/plans/${encodeURIComponent(planId)}/permissions`, { token, signal });
}

export interface PlatformAuditEvent {
  event_id: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  tenant_id: string | null;
  tenant_name: string | null;
  operator_name: string | null;
  request_id: string | null;
  created_at: string;
}

export function listPlatformAuditEvents(token: string, limit = 100, signal?: AbortSignal) {
  return request<{ items: PlatformAuditEvent[]; limit: number }>(
    `/v1/platform/audit-events?limit=${encodeURIComponent(String(limit))}`,
    { token, signal },
  );
}
