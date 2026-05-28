import { Buffer } from 'node:buffer';
import { logger } from '../logger.js';
import type {
  CreateSessionParams,
  CreateSessionResponse,
  DevinSession,
  ListSessionsResponse,
} from './types.js';

export class DevinApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly bodyText: string,
    message?: string,
  ) {
    super(message ?? `Devin API error ${status}: ${bodyText.slice(0, 300)}`);
    this.name = 'DevinApiError';
  }
}

export interface DevinClientOptions {
  apiBase: string;
  apiKey: string;
}

export class DevinClient {
  private readonly apiBase: string;
  private readonly apiKey: string;

  constructor(opts: DevinClientOptions) {
    this.apiBase = opts.apiBase.replace(/\/+$/, '');
    this.apiKey = opts.apiKey;
  }

  private async request<T>(
    method: 'GET' | 'POST',
    path: string,
    body?: unknown,
  ): Promise<T> {
    const url = `${this.apiBase}${path}`;
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.apiKey}`,
      Accept: 'application/json',
    };
    let payload: BodyInit | undefined;
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const res = await fetch(url, { method, headers, body: payload });
    const text = await res.text();
    if (!res.ok) {
      logger.error({ status: res.status, url, body: text.slice(0, 500) }, 'Devin API error');
      throw new DevinApiError(res.status, text);
    }
    if (!text) {
      return undefined as T;
    }
    try {
      return JSON.parse(text) as T;
    } catch {
      return text as unknown as T;
    }
  }

  async createSession(params: CreateSessionParams): Promise<CreateSessionResponse> {
    return this.request<CreateSessionResponse>('POST', '/v1/sessions', params);
  }

  async getSession(sessionId: string): Promise<DevinSession> {
    return this.request<DevinSession>('GET', `/v1/sessions/${encodeURIComponent(sessionId)}`);
  }

  async sendMessage(sessionId: string, message: string): Promise<void> {
    await this.request<unknown>(
      'POST',
      `/v1/sessions/${encodeURIComponent(sessionId)}/message`,
      { message },
    );
  }

  async listSessions(limit = 25): Promise<ListSessionsResponse> {
    return this.request<ListSessionsResponse>('GET', `/v1/sessions?limit=${limit}`);
  }

  /** Upload a file. Returns the URL string returned by the API (raw text). */
  async uploadAttachment(filename: string, content: Buffer, mimeType?: string): Promise<string> {
    const form = new FormData();
    const blob = new Blob([new Uint8Array(content)], {
      type: mimeType ?? 'application/octet-stream',
    });
    form.append('file', blob, filename);
    const res = await fetch(`${this.apiBase}/v1/attachments`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.apiKey}` },
      body: form,
    });
    const text = await res.text();
    if (!res.ok) {
      logger.error({ status: res.status, body: text.slice(0, 500) }, 'Devin attachment upload error');
      throw new DevinApiError(res.status, text);
    }
    // API returns the URL as a raw string (possibly JSON-encoded).
    const trimmed = text.trim();
    if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
      try {
        return JSON.parse(trimmed) as string;
      } catch {
        return trimmed.slice(1, -1);
      }
    }
    return trimmed;
  }
}
