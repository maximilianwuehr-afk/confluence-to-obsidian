import { requestUrl, App } from "obsidian";
import type {
  ConfluenceContentListResponse,
  ConfluenceAttachmentListResponse,
  ConfluenceAttachmentSummary,
  ConfluencePageResponse,
  ConfluencePageSummary,
  ConfluenceSpaceListResponse,
  ConfluenceSpaceSummary,
  ConfluenceUser,
  ConfluenceUserEmailRecord,
  ConfluenceSyncSettings,
} from "../types";

/**
 * Service for interacting with Confluence Cloud REST API
 */
export class ConfluenceService {
  private settings: ConfluenceSyncSettings;
  private app: App;

  constructor(app: App, settings: ConfluenceSyncSettings) {
    this.app = app;
    this.settings = settings;
  }

  /**
   * Update settings reference
   */
  updateSettings(settings: ConfluenceSyncSettings): void {
    this.settings = settings;
  }

  /**
   * Extract page ID from Confluence URL
   * Supports formats:
   * - https://company.atlassian.net/wiki/spaces/SPACE/pages/12345/Page+Title
   * - https://company.atlassian.net/wiki/spaces/SPACE/pages/12345
   */
  extractPageId(url: string): string | null {
    // Match /pages/{pageId}/ or /pages/{pageId} at end
    const match = url.match(/\/pages\/(\d+)/);
    return match ? match[1] : null;
  }

  /**
   * Extract space key from Confluence URL
   * Supports formats:
   * - https://company.atlassian.net/wiki/spaces/SPACE/pages/12345/Page+Title
   * - https://company.atlassian.net/wiki/spaces/SPACE/overview
   */
  extractSpaceKey(url: string): string | null {
    const match = url.match(/\/spaces\/([^/]+)/);
    return match ? match[1] : null;
  }

  /**
   * Generate Basic Auth header
   */
  private getAuthHeader(): string {
    const authType = this.settings.authType || "basic";
    if (authType === "bearer") {
      return `Bearer ${this.settings.apiToken.trim()}`;
    }

    const email = this.settings.email.trim();
    const token = this.settings.apiToken.trim();
    const credentials = `${email}:${token}`;
    const encoded = Buffer.from(credentials).toString("base64");
    return `Basic ${encoded}`;
  }

  private getApiBaseUrl(): string {
    if (this.settings.useApiGateway) {
      const cloudId = this.settings.cloudId.trim();
      return `https://api.atlassian.com/ex/confluence/${cloudId}`;
    }
    return this.settings.confluenceBaseUrl.replace(/\/$/, "");
  }

  private getRestApiBaseUrl(): string {
    const version = this.settings.apiVersion || "v1";
    if (version === "v2") {
      return `${this.getApiBaseUrl()}/wiki/api/v2`;
    }
    return `${this.getApiBaseUrl()}/wiki/rest/api`;
  }

  private getRestApiV1BaseUrl(): string {
    return `${this.getApiBaseUrl()}/wiki/rest/api`;
  }

  private buildErrorDetails(
    url: string,
    response: {
      status: number;
      headers?: Record<string, string>;
      text?: string;
      json?: unknown;
    }
  ): ConfluenceApiErrorDetails {
    let body = "";
    if (typeof response.text === "string") {
      body = response.text;
    } else if (response.json) {
      try {
        body = JSON.stringify(response.json);
      } catch {
        body = String(response.json);
      }
    }

    if (body.length > 2000) {
      body = `${body.slice(0, 2000)}…`;
    }

    return {
      url,
      status: response.status,
      headers: response.headers || {},
      body,
    };
  }

  private async requestWithDetails(options: {
    url: string;
    method: string;
    headers: Record<string, string>;
  }) {
    try {
      return await requestUrl(options);
    } catch (error) {
      if (error && typeof error === "object") {
        const err = error as {
          status?: number;
          headers?: Record<string, string>;
          text?: string;
          json?: unknown;
          message?: string;
        };
        if (err.status) {
          throw new ConfluenceApiError(
            this.buildErrorDetails(options.url, {
              status: err.status,
              headers: err.headers,
              text: err.text,
              json: err.json,
            })
          );
        }
      }
      throw error;
    }
  }

  /**
   * Check if API credentials are configured
   */
  isConfigured(): boolean {
    const baseOk = Boolean(this.settings.confluenceBaseUrl);
    const tokenOk = Boolean(this.settings.apiToken);
    const gatewayOk = !this.settings.useApiGateway || Boolean(this.settings.cloudId);
    if ((this.settings.authType || "basic") === "bearer") {
      return baseOk && tokenOk && gatewayOk;
    }
    return baseOk && Boolean(this.settings.email) && tokenOk && gatewayOk;
  }

  /**
   * Fetch a Confluence page by ID
   */
  async fetchPage(pageId: string): Promise<ConfluencePageResponse> {
    const version = this.settings.apiVersion || "v1";
    const url =
      version === "v2"
        ? `${this.getRestApiBaseUrl()}/pages/${pageId}?body-format=storage&include-version=true`
        : `${this.getRestApiBaseUrl()}/content/${pageId}?expand=body.storage,version,space`;

    const response = await requestUrl({
      url,
      method: "GET",
      headers: {
        Authorization: this.getAuthHeader(),
        Accept: "application/json",
      },
    });

    if (response.status !== 200) {
      throw new Error(`Confluence API error: ${response.status}`);
    }

    const page = response.json as ConfluencePageResponse;
    if (page.version && !page.version.when && page.version.createdAt) {
      page.version.when = page.version.createdAt;
    }
    return page;
  }

  /**
   * Test API credentials by fetching the current user
   */
  async testConnection(): Promise<void> {
    const version = this.settings.apiVersion || "v1";
    const url =
      version === "v2"
        ? `${this.getRestApiBaseUrl()}/spaces?limit=1`
        : `${this.getRestApiBaseUrl()}/user/current`;

    const response = await this.requestWithDetails({
      url,
      method: "GET",
      headers: {
        Authorization: this.getAuthHeader(),
        Accept: "application/json",
      },
    });

    if (response.status !== 200) {
      throw new ConfluenceApiError(this.buildErrorDetails(url, response));
    }
  }

  /**
   * Test API by fetching a small content list
   */
  async testContentList(): Promise<void> {
    const version = this.settings.apiVersion || "v1";
    const url =
      version === "v2"
        ? `${this.getRestApiBaseUrl()}/pages?limit=1`
        : `${this.getRestApiBaseUrl()}/content?limit=1`;

    const response = await this.requestWithDetails({
      url,
      method: "GET",
      headers: {
        Authorization: this.getAuthHeader(),
        Accept: "application/json",
      },
    });

    if (response.status !== 200) {
      throw new ConfluenceApiError(this.buildErrorDetails(url, response));
    }
  }

  /**
   * Fetch all pages in a space (paginated)
   */
  async fetchPagesInSpace(spaceKey: string): Promise<ConfluencePageSummary[]> {
    const results: ConfluencePageSummary[] = [];
    const version = this.settings.apiVersion || "v1";

    if (version === "v2") {
      const space = await this.fetchSpaceByKey(spaceKey);
      if (!space) {
        throw new Error(`Space not found: ${spaceKey}`);
      }

      let nextUrl: string | null = `${this.getRestApiBaseUrl()}/spaces/${space.id}/pages?limit=250`;
      while (nextUrl) {
        const response = await requestUrl({
          url: nextUrl,
          method: "GET",
          headers: {
            Authorization: this.getAuthHeader(),
            Accept: "application/json",
          },
        });

        if (response.status !== 200) {
          throw new Error(`Confluence API error: ${response.status}`);
        }

        const data = response.json as ConfluenceContentListResponse;
        for (const page of data.results) {
          if (page.version && !page.version.when && page.version.createdAt) {
            page.version.when = page.version.createdAt;
          }
          page.space = page.space || { key: space.key };
          page.spaceId = page.spaceId || space.id;
          results.push(page);
        }

        if (data._links?.next) {
          nextUrl = data._links.next.startsWith("http")
            ? data._links.next
            : `${this.getApiBaseUrl()}${data._links.next}`;
        } else {
          nextUrl = null;
        }
      }

      return results;
    }

    let start = 0;
    const limit = 50;

    while (true) {
      const url = `${this.getRestApiBaseUrl()}/content?spaceKey=${encodeURIComponent(
        spaceKey
      )}&type=page&limit=${limit}&start=${start}&expand=version,space`;

      const response = await requestUrl({
        url,
        method: "GET",
        headers: {
          Authorization: this.getAuthHeader(),
          Accept: "application/json",
        },
      });

      if (response.status !== 200) {
        throw new Error(`Confluence API error: ${response.status}`);
      }

      const data = response.json as ConfluenceContentListResponse;
      results.push(...data.results);

      if (!data._links?.next || data.size < limit) {
        break;
      }

      start += limit;
    }

    return results;
  }

  /**
   * Fetch all descendant pages for a given page (paginated)
   */
  async fetchDescendantPages(pageId: string): Promise<ConfluencePageSummary[]> {
    const version = this.settings.apiVersion || "v1";
    if (version === "v2") {
      return this.fetchDescendantsViaChildren(pageId);
    }

    const results: ConfluencePageSummary[] = [];
    let start = 0;
    const limit = 50;

    while (true) {
      const url = `${this.getRestApiBaseUrl()}/content/${pageId}/descendant/page?limit=${limit}&start=${start}&expand=version,space`;

      const response = await requestUrl({
        url,
        method: "GET",
        headers: {
          Authorization: this.getAuthHeader(),
          Accept: "application/json",
        },
      });

      if (response.status === 404) {
        throw new Error("descendant-not-supported");
      }

      if (response.status !== 200) {
        throw new Error(`Confluence API error: ${response.status}`);
      }

      const data = response.json as ConfluenceContentListResponse;
      results.push(...data.results);

      if (!data._links?.next || data.size < limit) {
        break;
      }

      start += limit;
    }

    return results;
  }

  /**
   * Fetch all child pages (one level) for a given page
   */
  async fetchChildPages(pageId: string): Promise<ConfluencePageSummary[]> {
    const version = this.settings.apiVersion || "v1";
    if (version === "v2") {
      const results: ConfluencePageSummary[] = [];
      let nextUrl: string | null = `${this.getRestApiBaseUrl()}/pages/${pageId}/children?limit=250`;

      while (nextUrl) {
        const response = await requestUrl({
          url: nextUrl,
          method: "GET",
          headers: {
            Authorization: this.getAuthHeader(),
            Accept: "application/json",
          },
        });

        if (response.status !== 200) {
          throw new Error(`Confluence API error: ${response.status}`);
        }

        const data = response.json as ConfluenceContentListResponse;
        for (const page of data.results) {
          if (page.version && !page.version.when && page.version.createdAt) {
            page.version.when = page.version.createdAt;
          }
          results.push(page);
        }

        if (data._links?.next) {
          nextUrl = data._links.next.startsWith("http")
            ? data._links.next
            : `${this.getApiBaseUrl()}${data._links.next}`;
        } else {
          nextUrl = null;
        }
      }

      return results;
    }

    const results: ConfluencePageSummary[] = [];
    let start = 0;
    const limit = 50;

    while (true) {
      const url = `${this.getRestApiBaseUrl()}/content/${pageId}/child/page?limit=${limit}&start=${start}&expand=version,space`;

      const response = await requestUrl({
        url,
        method: "GET",
        headers: {
          Authorization: this.getAuthHeader(),
          Accept: "application/json",
        },
      });

      if (response.status !== 200) {
        throw new Error(`Confluence API error: ${response.status}`);
      }

      const data = response.json as ConfluenceContentListResponse;
      results.push(...data.results);

      if (!data._links?.next || data.size < limit) {
        break;
      }

      start += limit;
    }

    return results;
  }

  /**
   * Download an image from Confluence and return the binary data
   */
  async downloadImage(imageUrl: string): Promise<ArrayBuffer> {
    // Handle relative URLs
    let fullUrl = imageUrl;
    if (imageUrl.startsWith("/")) {
      fullUrl = `${this.getApiBaseUrl()}${imageUrl}`;
    }

    const response = await requestUrl({
      url: fullUrl,
      method: "GET",
      headers: {
        Authorization: this.getAuthHeader(),
      },
    });

    if (response.status !== 200) {
      throw new Error(`Failed to download image: ${response.status}`);
    }

    return response.arrayBuffer;
  }

  /**
   * Download an attachment from Confluence
   * Attachments are stored at: /wiki/rest/api/content/{pageId}/child/attachment
   * Download URL: /wiki/download/attachments/{pageId}/{filename}
   */
  async downloadAttachment(pageId: string, filename: string): Promise<ArrayBuffer> {
    const version = this.settings.apiVersion || "v1";
    let url = `${this.getApiBaseUrl()}/wiki/download/attachments/${pageId}/${encodeURIComponent(
      filename
    )}`;

    if (version === "v2") {
      const attachment = await this.fetchAttachmentByFilename(pageId, filename);
      if (!attachment) {
        throw new Error(`Attachment not found: ${filename}`);
      }
      const downloadLink = attachment._links?.download || attachment.downloadLink;
      if (!downloadLink) {
        throw new Error(`No download link for attachment: ${filename}`);
      }
      url = downloadLink.startsWith("http")
        ? downloadLink
        : `${this.getApiBaseUrl()}${downloadLink}`;
    }

    const candidateUrls = this.buildAttachmentDownloadUrls(url);
    let lastError: string | null = null;

    for (const candidateUrl of candidateUrls) {
      try {
        const response = await requestUrl({
          url: candidateUrl,
          method: "GET",
          headers: {
            Authorization: this.getAuthHeader(),
          },
        });

        if (response.status === 302 || response.status === 301) {
          const location = response.headers?.location;
          if (location) {
            const redirectResponse = await requestUrl({
              url: location,
              method: "GET",
            });
            if (redirectResponse.status !== 200) {
              lastError = `Failed to download attachment: ${redirectResponse.status}`;
              continue;
            }
            return redirectResponse.arrayBuffer;
          }
        }

        if (response.status !== 200) {
          lastError = `Failed to download attachment: ${response.status}`;
          continue;
        }

        return response.arrayBuffer;
      } catch (error) {
        lastError = error instanceof Error ? error.message : String(error);
      }
    }

    throw new Error(lastError || "Failed to download attachment");
  }

  private buildAttachmentDownloadUrls(url: string): string[] {
    const urls = new Set<string>();
    urls.add(url);

    const baseUrl = this.settings.confluenceBaseUrl.replace(/\/$/, "");
    const apiBaseUrl = this.getApiBaseUrl();

    if (url.startsWith("http")) {
      if (baseUrl && url.startsWith(apiBaseUrl)) {
        urls.add(url.replace(apiBaseUrl, baseUrl));
      }
      if (apiBaseUrl && url.startsWith(baseUrl)) {
        urls.add(url.replace(baseUrl, apiBaseUrl));
      }
      return Array.from(urls);
    }

    if (baseUrl) {
      urls.add(`${baseUrl}${url}`);
    }

    if (apiBaseUrl) {
      urls.add(`${apiBaseUrl}${url}`);
    }

    return Array.from(urls);
  }

  private async fetchSpaceByKey(spaceKey: string): Promise<ConfluenceSpaceSummary | null> {
    const version = this.settings.apiVersion || "v1";
    if (version !== "v2") return null;

    const url = `${this.getRestApiBaseUrl()}/spaces?keys=${encodeURIComponent(
      spaceKey
    )}&limit=1`;

    const response = await requestUrl({
      url,
      method: "GET",
      headers: {
        Authorization: this.getAuthHeader(),
        Accept: "application/json",
      },
    });

    if (response.status !== 200) {
      throw new Error(`Confluence API error: ${response.status}`);
    }

    const data = response.json as ConfluenceSpaceListResponse;
    return data.results?.[0] || null;
  }

  private async fetchAttachmentByFilename(
    pageId: string,
    filename: string
  ): Promise<ConfluenceAttachmentSummary | null> {
    const version = this.settings.apiVersion || "v1";
    if (version !== "v2") return null;

    const url = `${this.getRestApiBaseUrl()}/pages/${pageId}/attachments?filename=${encodeURIComponent(
      filename
    )}&limit=1`;

    const response = await requestUrl({
      url,
      method: "GET",
      headers: {
        Authorization: this.getAuthHeader(),
        Accept: "application/json",
      },
    });

    if (response.status !== 200) {
      throw new Error(`Confluence API error: ${response.status}`);
    }

    const data = response.json as ConfluenceAttachmentListResponse;
    return data.results?.[0] || null;
  }

  async fetchUsersByAccountIds(accountIds: string[]): Promise<ConfluenceUser[]> {
    const uniqueIds = Array.from(new Set(accountIds.filter(Boolean)));
    if (uniqueIds.length === 0) return [];

    const query = uniqueIds
      .map((id) => `accountId=${encodeURIComponent(id)}`)
      .join("&");
    const url = `${this.getRestApiV1BaseUrl()}/user/bulk?${query}`;

    const response = await requestUrl({
      url,
      method: "GET",
      headers: {
        Authorization: this.getAuthHeader(),
        Accept: "application/json",
      },
    });

    if (response.status !== 200) {
      throw new Error(`Confluence API error: ${response.status}`);
    }

    const data = response.json as unknown;
    if (Array.isArray(data)) {
      return data as ConfluenceUser[];
    }

    if (data && typeof data === "object") {
      const record = data as { results?: ConfluenceUser[]; users?: ConfluenceUser[] };
      if (Array.isArray(record.results)) return record.results;
      if (Array.isArray(record.users)) return record.users;
    }

    return [];
  }

  async fetchUserEmailsByAccountIds(
    accountIds: string[]
  ): Promise<Record<string, string>> {
    const uniqueIds = Array.from(new Set(accountIds.filter(Boolean)));
    if (uniqueIds.length === 0) return {};

    const query = uniqueIds
      .map((id) => `accountId=${encodeURIComponent(id)}`)
      .join("&");
    const url = `${this.getRestApiV1BaseUrl()}/user/email/bulk?${query}`;

    const response = await requestUrl({
      url,
      method: "GET",
      headers: {
        Authorization: this.getAuthHeader(),
        Accept: "application/json",
      },
    });

    if (response.status !== 200) {
      throw new Error(`Confluence API error: ${response.status}`);
    }

    const data = response.json as unknown;
    const records: ConfluenceUserEmailRecord[] = Array.isArray(data)
      ? (data as ConfluenceUserEmailRecord[])
      : (data as { results?: ConfluenceUserEmailRecord[] })?.results || [];

    const mapping: Record<string, string> = {};
    for (const record of records) {
      if (record.accountId && record.email) {
        mapping[record.accountId] = record.email;
      }
    }

    return mapping;
  }

  private async fetchDescendantsViaChildren(
    rootPageId: string
  ): Promise<ConfluencePageSummary[]> {
    const results: ConfluencePageSummary[] = [];
    const queue: string[] = [rootPageId];
    const visited = new Set<string>();

    while (queue.length > 0) {
      const currentId = queue.shift();
      if (!currentId || visited.has(currentId)) continue;
      visited.add(currentId);

      const children = await this.fetchChildPages(currentId);
      for (const child of children) {
        results.push(child);
        queue.push(child.id);
      }
    }

    return results;
  }
}

export interface ConfluenceApiErrorDetails {
  url: string;
  status: number;
  headers: Record<string, string>;
  body: string;
}

export class ConfluenceApiError extends Error {
  details: ConfluenceApiErrorDetails;

  constructor(details: ConfluenceApiErrorDetails) {
    super(`Confluence API error: ${details.status}`);
    this.details = details;
  }
}
