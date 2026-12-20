import { ApiRequestError, API_TIMEOUT_MS, callApi } from '../../services/api/client';
import { getApiUrl, getDevelopmentTenantSlug, getGestorToken } from '../../services/api/config';

export const USAR_MOCK = (import.meta.env.VITE_USE_MOCK as string | undefined) === 'true';
let sessaoExpirada: (() => void) | undefined;

export function aoExpirarSessaoTecnico(callback?: () => void): void {
  sessaoExpirada = callback;
}

export async function requisitar<T>(acao: string, dados: Record<string, unknown> = {}): Promise<T> {
  if (USAR_MOCK) {
    throw new ApiRequestError('O mock está desabilitado nesta frente.', 'TECHNICIAN_MOCK_DISABLED');
  }
  const token = getGestorToken();
  if (!token) {
    throw new ApiRequestError('Sessão do Técnico não encontrada. Entre novamente pela Gestão.', 'GESTOR_SESSION_MISSING');
  }
  let resposta;
  try {
    resposta = await callApi<T>(acao, { ...dados, token }, undefined, {
      timeoutMs: acao.endsWith('.list') || acao === 'admin.listar' ? API_TIMEOUT_MS.DETAIL_READ : API_TIMEOUT_MS.CRITICAL_WRITE,
    });
  } catch (error) {
    if (error instanceof ApiRequestError && ['UNAUTHORIZED', 'AUTHENTICATION_REQUIRED', 'SESSION_EXPIRED'].includes(error.code)) sessaoExpirada?.();
    throw error;
  }
  if (!resposta.ok) {
    throw new ApiRequestError(
      resposta.error?.message ?? `A API não concluiu ${acao}.`,
      resposta.error?.code ?? 'API_ACTION_FAILED',
      resposta.error?.details,
    );
  }
  if (resposta.data === undefined) {
    throw new ApiRequestError(`A API não retornou dados para ${acao}.`, 'API_EMPTY_RESPONSE', { acao });
  }
  return resposta.data;
}

export async function requisitarRota<T>(metodo: 'GET' | 'POST' | 'PATCH' | 'PUT', caminho: string, corpo?: unknown): Promise<T> {
  const base = getApiUrl().replace(/\/+$/u, '');
  const token = getGestorToken();
  if (!base || !token) throw new ApiRequestError('URL da API ou sessão da Gestão não encontrada.', 'GESTOR_API_CONTEXT_MISSING');
  const tenant = getDevelopmentTenantSlug();
  const headers = new Headers({ Authorization: `Bearer ${token}` });
  if (tenant) headers.set('X-VORQIX-DEV-TENANT', tenant);
  const isForm = typeof FormData !== 'undefined' && corpo instanceof FormData;
  if (corpo !== undefined && !isForm) headers.set('Content-Type', 'application/json');
  let response: Response;
  try {
    response = await fetch(`${base}${caminho}`, {
      method: metodo,
      headers,
      body: corpo === undefined ? undefined : isForm ? corpo as FormData : JSON.stringify(corpo),
    });
  } catch (error) {
    throw new ApiRequestError('Não foi possível alcançar a API da Gestão.', 'NETWORK_ERROR', error);
  }
  const payload = response.status === 204 ? undefined : await response.json() as { ok?: boolean; data?: T; error?: { code?: string; message?: string; details?: unknown } };
  if (!response.ok || payload?.ok === false) {
    if (response.status === 401 || response.status === 403) sessaoExpirada?.();
    throw new ApiRequestError(payload?.error?.message ?? `A API respondeu HTTP ${response.status}.`, payload?.error?.code ?? 'HTTP_ERROR', payload?.error?.details);
  }
  return (payload?.data ?? payload) as T;
}

export { ApiRequestError };
