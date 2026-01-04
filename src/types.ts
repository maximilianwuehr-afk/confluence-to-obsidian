/**
 * Plugin Settings Interface
 */
export interface ConfluenceSyncSettings {
  /** Confluence Cloud base URL (e.g., "https://company.atlassian.net") */
  confluenceBaseUrl: string;
  /** Atlassian account email */
  email: string;
  /** Atlassian API token */
  apiToken: string;
  /** Authentication type */
  authType: "basic" | "bearer";
  /** API version */
  apiVersion: "v1" | "v2";
  /** Use Atlassian API gateway (scoped API tokens) */
  useApiGateway: boolean;
  /** Atlassian Cloud ID for api.atlassian.com */
  cloudId: string;
  /** Folder to scan for sync (e.g., "Confluence/") */
  syncFolder: string;
  /** Folder for downloaded images (e.g., "attachments/") */
  imageFolder: string;
  /** Targets to sync from Confluence */
  syncTargets: ConfluenceSyncTarget[];
}

/**
 * Default settings
 */
export const DEFAULT_SETTINGS: ConfluenceSyncSettings = {
  confluenceBaseUrl: "",
  email: "",
  apiToken: "",
  authType: "basic",
  apiVersion: "v2",
  useApiGateway: false,
  cloudId: "",
  syncFolder: "Confluence",
  imageFolder: "attachments",
  syncTargets: [],
};

/**
 * Frontmatter fields used by the plugin
 */
export interface ConfluenceFrontmatter {
  confluence_url?: string;
  confluence_page_id?: string;
  confluence_space_key?: string;
  confluence_version?: number;
  confluence_updated?: string;
  sync_enabled?: boolean;
  last_synced?: string;
  confluence_page_title?: string;
  [key: string]: unknown;
}

/**
 * Confluence API response types
 */
export interface ConfluencePageResponse {
  id: string;
  type: string;
  status: string;
  title: string;
  body: {
    storage?: {
      value?: string;
      representation?: string;
    };
    atlas_doc_format?: unknown;
  };
  version: {
    number: number;
    when?: string;
    createdAt?: string;
  };
  space?: {
    key?: string;
    id?: string;
  };
  spaceId?: string;
  _links?: {
    webui?: string;
  };
}

export type ConfluenceSyncTargetType = "space" | "page";

export interface ConfluenceSyncTarget {
  id: string;
  name: string;
  type: ConfluenceSyncTargetType;
  /** Space key, page URL, or page ID depending on type */
  source: string;
  /** Destination folder in the vault */
  destinationFolder: string;
  /** Sync interval in hours */
  syncIntervalHours: number;
  /** Whether the target is enabled */
  enabled: boolean;
}

export interface ConfluencePageSummary {
  id: string;
  title: string;
  version: {
    number: number;
    when?: string;
    createdAt?: string;
  };
  space?: {
    key?: string;
  };
  spaceId?: string;
  _links?: {
    webui?: string;
  };
}

export interface ConfluenceContentListResponse {
  results: ConfluencePageSummary[];
  start?: number;
  limit?: number;
  size?: number;
  _links?: {
    next?: string;
  };
}

export interface ConfluenceSpaceSummary {
  id: string;
  key: string;
  name?: string;
  _links?: {
    webui?: string;
  };
}

export interface ConfluenceSpaceListResponse {
  results: ConfluenceSpaceSummary[];
  _links?: {
    next?: string;
  };
}

export interface ConfluenceAttachmentSummary {
  id: string;
  title: string;
  downloadLink?: string;
  _links?: {
    download?: string;
  };
}

export interface ConfluenceAttachmentListResponse {
  results: ConfluenceAttachmentSummary[];
  _links?: {
    next?: string;
  };
}

export interface ConfluenceUser {
  accountId: string;
  displayName?: string;
  publicName?: string;
  email?: string;
}

export interface ConfluenceUserEmailRecord {
  accountId: string;
  email: string;
}

/**
 * Result of a sync operation
 */
export interface SyncResult {
  success: boolean;
  filePath: string;
  pageTitle?: string;
  error?: string;
}
