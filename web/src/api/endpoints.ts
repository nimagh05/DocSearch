import { apiDownloadBlob, apiRequest, apiUploadFile, buildApiUrl } from './client';
import { ApiError, parseProblemDetailsPayload } from './errors';
import { fa } from '../i18n/fa';
import type {
  AdminStatsResponse,
  AskRequestDto,
  AskResponse,
  CollectionDto,
  CollectionMemberDto,
  ConversationMessageDto,
  ConversationSummaryDto,
  CreateCollectionRequest,
  CurrentUserResponse,
  DocumentDetailResponse,
  DocumentResponse,
  DocumentStatus,
  HealthReadyResponse,
  HealthStatus,
  LoginRequest,
  LoginResponse,
  PagedCollectionsResponse,
  PagedResult,
  RegisterRequest,
  RegisterResponse,
  ReindexJobResponse,
  ReindexJobStatusResponse,
  ReindexJobSummaryDto,
  UpdateCollectionRequest,
  UpdateConversationRequest,
  UpsertMemberRequest,
} from './types';

export const authApi = {
  login(payload: LoginRequest, signal?: AbortSignal): Promise<LoginResponse> {
    return apiRequest<LoginResponse>('/api/v1/auth/login', {
      method: 'POST',
      body: payload,
      signal,
      attachAuth: false,
    });
  },

  register(payload: RegisterRequest, signal?: AbortSignal): Promise<RegisterResponse> {
    return apiRequest<RegisterResponse>('/api/v1/auth/register', {
      method: 'POST',
      body: payload,
      signal,
      attachAuth: false,
    });
  },

  me(signal?: AbortSignal): Promise<CurrentUserResponse> {
    return apiRequest<CurrentUserResponse>('/api/v1/auth/me', {
      method: 'GET',
      signal,
      attachAuth: true,
    });
  },
};

export const collectionsApi = {
  list(
    page = 1,
    pageSize = 20,
    signal?: AbortSignal,
    q?: string,
  ): Promise<PagedCollectionsResponse> {
    const params = new URLSearchParams({
      page: String(page),
      pageSize: String(pageSize),
    });
    const trimmedQuery = q?.trim();
    if (trimmedQuery) {
      params.set('q', trimmedQuery);
    }
    return apiRequest<PagedCollectionsResponse>(`/api/v1/collections?${params.toString()}`, {
      signal,
    });
  },

  get(id: string, signal?: AbortSignal): Promise<CollectionDto> {
    return apiRequest<CollectionDto>(`/api/v1/collections/${encodeURIComponent(id)}`, { signal });
  },

  create(payload: CreateCollectionRequest, signal?: AbortSignal): Promise<CollectionDto> {
    return apiRequest<CollectionDto>('/api/v1/collections', {
      method: 'POST',
      body: payload,
      signal,
    });
  },

  update(
    id: string,
    payload: UpdateCollectionRequest,
    signal?: AbortSignal,
  ): Promise<CollectionDto> {
    return apiRequest<CollectionDto>(`/api/v1/collections/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: payload,
      signal,
    });
  },

  delete(id: string, signal?: AbortSignal): Promise<void> {
    return apiRequest<void>(`/api/v1/collections/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      signal,
    });
  },

  listMembers(collectionId: string, signal?: AbortSignal): Promise<CollectionMemberDto[]> {
    return apiRequest<CollectionMemberDto[]>(
      `/api/v1/collections/${encodeURIComponent(collectionId)}/members`,
      { signal },
    );
  },

  upsertMember(
    collectionId: string,
    payload: UpsertMemberRequest,
    signal?: AbortSignal,
  ): Promise<CollectionMemberDto> {
    return apiRequest<CollectionMemberDto>(
      `/api/v1/collections/${encodeURIComponent(collectionId)}/members`,
      {
        method: 'PUT',
        body: payload,
        signal,
      },
    );
  },

  removeMember(collectionId: string, userId: string, signal?: AbortSignal): Promise<void> {
    return apiRequest<void>(
      `/api/v1/collections/${encodeURIComponent(collectionId)}/members/${encodeURIComponent(userId)}`,
      {
        method: 'DELETE',
        signal,
      },
    );
  },
};

export interface DownloadFileOptions {
  inline?: boolean;
  signal?: AbortSignal;
}

export const documentsApi = {
  list(
    collectionId: string,
    options: {
      page?: number;
      pageSize?: number;
      status?: DocumentStatus | '';
      q?: string;
      signal?: AbortSignal;
    } = {},
  ): Promise<PagedResult<DocumentResponse>> {
    const params = new URLSearchParams({
      page: String(options.page ?? 1),
      pageSize: String(options.pageSize ?? 20),
    });
    if (options.status) {
      params.set('status', options.status);
    }
    const trimmedQuery = options.q?.trim();
    if (trimmedQuery) {
      params.set('q', trimmedQuery);
    }
    return apiRequest<PagedResult<DocumentResponse>>(
      `/api/v1/collections/${encodeURIComponent(collectionId)}/documents?${params.toString()}`,
      { signal: options.signal },
    );
  },

  get(id: string, signal?: AbortSignal): Promise<DocumentDetailResponse> {
    return apiRequest<DocumentDetailResponse>(`/api/v1/documents/${encodeURIComponent(id)}`, {
      signal,
    });
  },

  upload(
    collectionId: string,
    file: File,
    options: { onProgress?: (percent: number) => void; signal?: AbortSignal } = {},
  ): Promise<DocumentResponse> {
    return apiUploadFile<DocumentResponse>(
      `/api/v1/collections/${encodeURIComponent(collectionId)}/documents`,
      file,
      options,
    );
  },

  downloadFile(
    id: string,
    optionsOrSignal?: AbortSignal | DownloadFileOptions,
  ): Promise<Blob> {
    const isSignal =
      typeof AbortSignal !== 'undefined' && optionsOrSignal instanceof AbortSignal;
    const inline = !isSignal && optionsOrSignal?.inline === true;
    const signal = isSignal ? optionsOrSignal : optionsOrSignal?.signal;
    const basePath = `/api/v1/documents/${encodeURIComponent(id)}/file`;
    const path = inline ? `${basePath}?inline=true` : basePath;
    return apiDownloadBlob(path, signal);
  },

  delete(id: string, signal?: AbortSignal): Promise<void> {
    return apiRequest<void>(`/api/v1/documents/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      signal,
    });
  },

  reprocess(id: string, signal?: AbortSignal): Promise<DocumentResponse> {
    return apiRequest<DocumentResponse>(`/api/v1/documents/${encodeURIComponent(id)}/reprocess`, {
      method: 'POST',
      signal,
    });
  },
};

export const askApi = {
  ask(payload: AskRequestDto, signal?: AbortSignal): Promise<AskResponse> {
    return apiRequest<AskResponse>('/api/v1/ask', {
      method: 'POST',
      body: payload,
      signal,
    });
  },
};

export const conversationsApi = {
  list(page = 1, pageSize = 20, signal?: AbortSignal): Promise<ConversationSummaryDto[]> {
    const params = new URLSearchParams({
      page: String(page),
      pageSize: String(pageSize),
    });
    return apiRequest<ConversationSummaryDto[]>(`/api/v1/conversations?${params.toString()}`, {
      signal,
    });
  },

  getMessages(conversationId: string, signal?: AbortSignal): Promise<ConversationMessageDto[]> {
    return apiRequest<ConversationMessageDto[]>(
      `/api/v1/conversations/${encodeURIComponent(conversationId)}/messages`,
      { signal },
    );
  },

  rename(
    conversationId: string,
    title: string,
    signal?: AbortSignal,
  ): Promise<ConversationSummaryDto> {
    const payload: UpdateConversationRequest = { title };
    return apiRequest<ConversationSummaryDto>(
      `/api/v1/conversations/${encodeURIComponent(conversationId)}`,
      {
        method: 'PATCH',
        body: payload,
        signal,
      },
    );
  },

  delete(conversationId: string, signal?: AbortSignal): Promise<void> {
    return apiRequest<void>(`/api/v1/conversations/${encodeURIComponent(conversationId)}`, {
      method: 'DELETE',
      signal,
    });
  },
};

function isHealthStatus(value: unknown): value is HealthStatus {
  return value === 'Healthy' || value === 'Degraded' || value === 'Unhealthy';
}

function parseHealthReadyPayload(rawText: string): HealthReadyResponse | null {
  if (!rawText) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(rawText);
    if (!parsed || typeof parsed !== 'object') {
      return null;
    }
    const candidate = parsed as Record<string, unknown>;
    if (!isHealthStatus(candidate.status) || !Array.isArray(candidate.checks)) {
      return null;
    }
    const checks = candidate.checks
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((item) => ({
        name: typeof item.name === 'string' ? item.name : 'unknown',
        status: isHealthStatus(item.status) ? item.status : 'Unhealthy',
        description: typeof item.description === 'string' ? item.description : null,
        durationMs: typeof item.durationMs === 'number' ? item.durationMs : 0,
      }));
    return { status: candidate.status, checks };
  } catch {
    return null;
  }
}

export const adminApi = {
  getStats(signal?: AbortSignal): Promise<AdminStatsResponse> {
    return apiRequest<AdminStatsResponse>('/api/v1/admin/stats', { signal });
  },

  listReindexJobs(
    page = 1,
    pageSize = 20,
    signal?: AbortSignal,
  ): Promise<PagedResult<ReindexJobSummaryDto>> {
    const params = new URLSearchParams({
      page: String(page),
      pageSize: String(pageSize),
    });
    return apiRequest<PagedResult<ReindexJobSummaryDto>>(
      `/api/v1/admin/reindex-jobs?${params.toString()}`,
      { signal },
    );
  },

  getReindexJob(jobId: string, signal?: AbortSignal): Promise<ReindexJobStatusResponse> {
    return apiRequest<ReindexJobStatusResponse>(
      `/api/v1/admin/reindex-jobs/${encodeURIComponent(jobId)}`,
      { signal },
    );
  },

  reindexCollection(collectionId: string, signal?: AbortSignal): Promise<ReindexJobResponse> {
    return apiRequest<ReindexJobResponse>(
      `/api/v1/admin/collections/${encodeURIComponent(collectionId)}/reindex`,
      {
        method: 'POST',
        signal,
      },
    );
  },

  startReindex(collectionId: string, signal?: AbortSignal): Promise<ReindexJobResponse> {
    return adminApi.reindexCollection(collectionId, signal);
  },

  async getHealthReady(signal?: AbortSignal): Promise<HealthReadyResponse> {
    let response: Response;
    try {
      response = await fetch(buildApiUrl('/health/ready'), {
        method: 'GET',
        headers: {
          Accept: 'application/json',
        },
        signal,
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      throw new ApiError({
        status: 0,
        code: 'network.error',
        detail: fa.errors.network,
        isNetworkError: true,
      });
    }

    const rawText = await response.text();
    if (response.ok || response.status === 503) {
      const report = parseHealthReadyPayload(rawText);
      if (report) {
        return report;
      }
    }

    throw parseProblemDetailsPayload(rawText, response.status);
  },
};

export function triggerPdfAction(blob: Blob, fileName: string, mode: 'open' | 'download'): void {
  const url = URL.createObjectURL(blob);

  if (mode === 'open') {
    const opened = window.open(url, '_blank', 'noopener,noreferrer');
    if (!opened) {
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
    }
  } else {
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  // Delay revoking so browsers finish loading/downloading the PDF Blob URL.
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 60_000);
}
