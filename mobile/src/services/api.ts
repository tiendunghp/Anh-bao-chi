import {
  BackendBatchJob,
  DriveAccountSummary,
  DriveDestination,
  DriveFolderInfo,
  LocalQueueItem,
  ProcessingOptions,
} from '../types';

export const DEFAULT_API_BASE_URL = 'http://localhost:8000';

async function handleResponse<T>(resp: Response): Promise<T> {
  if (!resp.ok) {
    let detail = `HTTP ${resp.status}`;
    try {
      const json = await resp.json();
      detail = json.detail || json.message || detail;
    } catch {
      // ignore non-json error body
    }
    throw new Error(detail);
  }
  return resp.json() as Promise<T>;
}

export class PressApiClient {
  constructor(public baseUrl: string = DEFAULT_API_BASE_URL) {}

  private url(path: string): string {
    return `${this.baseUrl.replace(/\/+$/, '')}${path}`;
  }

  absoluteUrl(relativePath: string): string {
    if (relativePath.startsWith('http://') || relativePath.startsWith('https://')) {
      return relativePath;
    }
    return this.url(relativePath);
  }

  async checkHealth(): Promise<{ status: string; app_name: string; google_oauth_configured: boolean }> {
    const resp = await fetch(this.url('/api/v1/health'));
    return handleResponse(resp);
  }

  // ---- Multi-account Google Drive OAuth & Public Folders ----
  async listDriveAccounts(): Promise<DriveAccountSummary[]> {
    const resp = await fetch(this.url('/api/v1/drive/accounts'));
    return handleResponse(resp);
  }

  async getDriveAuthUrl(mobileRedirect = 'anhbaochi://oauth-done'): Promise<{ auth_url: string; state: string }> {
    const qs = new URLSearchParams({ mobile_redirect: mobileRedirect }).toString();
    const resp = await fetch(this.url(`/api/v1/drive/auth-url?${qs}`));
    return handleResponse(resp);
  }

  async removeDriveAccount(accountId: string): Promise<void> {
    const resp = await fetch(this.url(`/api/v1/drive/accounts/${encodeURIComponent(accountId)}`), {
      method: 'DELETE',
    });
    await handleResponse(resp);
  }

  async listDriveFolders(accountId: string, parentId?: string, query?: string): Promise<DriveFolderInfo[]> {
    const params = new URLSearchParams();
    if (parentId && parentId !== 'root') params.set('parent_id', parentId);
    if (query) params.set('q', query);
    const qs = params.toString() ? `?${params.toString()}` : '';
    const resp = await fetch(this.url(`/api/v1/drive/accounts/${encodeURIComponent(accountId)}/folders${qs}`));
    return handleResponse(resp);
  }

  async createDriveFolder(
    accountId: string,
    name: string,
    makePublic: boolean,
    parentId?: string,
  ): Promise<DriveFolderInfo> {
    const resp = await fetch(this.url(`/api/v1/drive/accounts/${encodeURIComponent(accountId)}/folders`), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name,
        make_public: makePublic,
        parent_id: parentId && parentId !== 'root' ? parentId : null,
      }),
    });
    return handleResponse(resp);
  }

  async toggleFolderPublic(
    accountId: string,
    folderId: string,
    isPublic: boolean,
  ): Promise<DriveFolderInfo> {
    const resp = await fetch(
      this.url(
        `/api/v1/drive/accounts/${encodeURIComponent(accountId)}/folders/${encodeURIComponent(folderId)}/public`,
      ),
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_public: isPublic }),
      },
    );
    return handleResponse(resp);
  }

  // ---- Optional Image Watermark Upload ----
  async uploadWatermarkImage(uri: string, filename: string, mimeType = 'image/png'): Promise<{ image_id: string }> {
    const form = new FormData();
    form.append('file', {
      uri,
      name: filename,
      type: mimeType,
    } as unknown as Blob);

    const resp = await fetch(this.url('/api/v1/watermarks/image'), {
      method: 'POST',
      body: form,
    });
    return handleResponse(resp);
  }

  // ---- Batch Jobs ----
  async createUploadJob(
    items: LocalQueueItem[],
    options: ProcessingOptions,
    destination: DriveDestination | null,
  ): Promise<BackendBatchJob> {
    const form = new FormData();
    items.forEach((item) => {
      if (!item.uri) return;
      form.append('files', {
        uri: item.uri,
        name: item.name,
        type: item.mimeType || 'application/octet-stream',
      } as unknown as Blob);
    });

    const sanitizedOptions = {
      ...options,
      watermark: {
        enabled: options.watermark.enabled,
        type: options.watermark.type,
        text: options.watermark.text,
        image_id: options.watermark.image_id,
        position: options.watermark.position,
        opacity: options.watermark.opacity,
      },
    };
    form.append('options_json', JSON.stringify(sanitizedOptions));
    if (destination) {
      form.append('destination_json', JSON.stringify(destination));
    }

    const resp = await fetch(this.url('/api/v1/jobs/upload'), {
      method: 'POST',
      body: form,
    });
    return handleResponse(resp);
  }

  async createDriveFolderJob(
    sourceDriveUrl: string,
    sourceAccountId: string | null,
    options: ProcessingOptions,
    destination: DriveDestination | null,
  ): Promise<BackendBatchJob> {
    const resp = await fetch(this.url('/api/v1/jobs/drive-folder'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source_drive_url: sourceDriveUrl,
        source_account_id: sourceAccountId,
        options: {
          ...options,
          watermark: {
            enabled: options.watermark.enabled,
            type: options.watermark.type,
            text: options.watermark.text,
            image_id: options.watermark.image_id,
            position: options.watermark.position,
            opacity: options.watermark.opacity,
          },
        },
        destination,
      }),
    });
    return handleResponse(resp);
  }

  async getJob(jobId: string): Promise<BackendBatchJob> {
    const resp = await fetch(this.url(`/api/v1/jobs/${encodeURIComponent(jobId)}`));
    return handleResponse(resp);
  }
}
