import { App, Notice, Plugin, TFile, normalizePath, parseYaml, stringifyYaml, addIcon } from "obsidian";

/** Plugin constants */
const INITIAL_SYNC_DELAY_MS = 5000;
const CONFLUENCE_ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 18.5c.3-.5 2.1-3.5 5-4.5 3-.9 6.5-.5 9 1s4.3 4.5 5 5.5"/><path d="M21.5 5.5c-.3.5-2.1 3.5-5 4.5-3 .9-6.5.5-9-1s-4.3-4.5-5-5.5"/></svg>`;
import {
  ConfluenceSyncSettings,
  DEFAULT_SETTINGS,
  ConfluenceFrontmatter,
  ConfluencePageSummary,
  ConfluenceSyncTarget,
  SyncResult,
} from "./types";
import { ConfluenceSyncSettingTab } from "./settings";
import { ConfluenceApiError, ConfluenceService } from "./services/confluence-service";
import { ConfluenceToMarkdownService } from "./services/confluence-to-markdown";

export default class ConfluenceSyncPlugin extends Plugin {
  settings: ConfluenceSyncSettings = DEFAULT_SETTINGS;
  private confluenceService!: ConfluenceService;
  private markdownService!: ConfluenceToMarkdownService;
  private scheduledSyncs: number[] = [];
  private registeredTargetCommandIds = new Set<string>();
  private targetSyncInProgress = new Set<string>();
  private lastDiagnosticsError: string | null = null;

  async onload() {
    await this.loadSettings();

    // Initialize services
    this.confluenceService = new ConfluenceService(this.app, this.settings);
    this.markdownService = new ConfluenceToMarkdownService(
      this.app,
      this.settings,
      this.confluenceService
    );

    // Register settings tab
    this.addSettingTab(new ConfluenceSyncSettingTab(this.app, this));

    // Register commands
    this.registerCommands();

    // Add ribbon icon
    addIcon("confluence", CONFLUENCE_ICON);
    this.addRibbonIcon("confluence", "Sync Confluence Targets", async () => {
      await this.syncAllTargets();
    });

    // Schedule target syncs
    this.setupScheduledSyncs();

    // Run an initial sync pass shortly after startup
    this.queueInitialTargetSyncs();
  }

  onunload() {
    // Cleanup handled by registerInterval
  }

  async loadSettings() {
    const savedData = await this.loadData();
    this.settings = { ...DEFAULT_SETTINGS, ...savedData };
  }

  async saveSettings() {
    await this.saveData(this.settings);
    // Update services with new settings
    this.confluenceService?.updateSettings(this.settings);
    this.markdownService?.updateSettings(this.settings);
    this.registerTargetCommands();
    this.setupScheduledSyncs();
  }

  /**
   * Test Confluence API connection
   */
  async testConnection(): Promise<void> {
    if (!this.confluenceService.isConfigured()) {
      new Notice("Please configure Confluence API credentials in settings");
      return;
    }

    try {
      await this.confluenceService.testConnection();
      new Notice("Confluence connection successful");
      this.lastDiagnosticsError = null;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      new Notice(`Confluence connection failed: ${message}`);
      if (error instanceof ConfluenceApiError) {
        this.lastDiagnosticsError = JSON.stringify(error.details, null, 2);
        console.error("[Confluence Sync] Connection test failed:", error.details);
      } else {
        this.lastDiagnosticsError = message;
      }
      throw error;
    }
  }

  /**
   * Test Confluence API content access
   */
  async testContentAccess(): Promise<void> {
    if (!this.confluenceService.isConfigured()) {
      new Notice("Please configure Confluence API credentials in settings");
      return;
    }

    try {
      await this.confluenceService.testContentList();
      new Notice("Content access successful");
      this.lastDiagnosticsError = null;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      new Notice(`Content access failed: ${message}`);
      if (error instanceof ConfluenceApiError) {
        this.lastDiagnosticsError = JSON.stringify(error.details, null, 2);
        console.error("[Confluence Sync] Content test failed:", error.details);
      } else {
        this.lastDiagnosticsError = message;
      }
      throw error;
    }
  }

  /**
   * Build diagnostics payload for troubleshooting
   */
  getDiagnostics(): Record<string, unknown> {
    const baseUrl = this.settings.confluenceBaseUrl?.replace(/\/$/, "");
    const apiBaseUrl = this.settings.useApiGateway
      ? `https://api.atlassian.com/ex/confluence/${this.settings.cloudId}`
      : baseUrl;
    const authType = this.settings.authType || "basic";
    const apiVersion = this.settings.apiVersion || "v2";
    const restApiBase = apiBaseUrl
      ? `${apiBaseUrl}/wiki/${apiVersion === "v2" ? "api/v2" : "rest/api"}`
      : null;
    const testUrl = restApiBase
      ? apiVersion === "v2"
        ? `${restApiBase}/spaces?limit=1`
        : `${restApiBase}/user/current`
      : null;
    const contentTestUrl = restApiBase
      ? apiVersion === "v2"
        ? `${restApiBase}/pages?limit=1`
        : `${restApiBase}/content?limit=1`
      : null;
    const email = this.settings.email?.trim() || "";
    const token = this.settings.apiToken?.trim() || "";
    const credentials = `${email}:${token}`;
    const encoded = token ? btoa(credentials) : "";
    const authHeaderPreview =
      authType === "bearer"
        ? token
          ? `Bearer ${token.slice(0, 6)}...`
          : null
        : encoded
          ? `Basic ${encoded.slice(0, 10)}...`
          : null;
    return {
      baseUrl,
      apiBaseUrl,
      apiVersion,
      restApiBase,
      testUrl,
      contentTestUrl,
      email: this.settings.email || null,
      hasApiToken: Boolean(this.settings.apiToken),
      authType,
      useApiGateway: this.settings.useApiGateway,
      cloudId: this.settings.cloudId || null,
      authHeaderPreview,
      lastTestError: this.lastDiagnosticsError,
      syncTargets: (this.settings.syncTargets || []).map((target) => ({
        id: target.id,
        name: target.name,
        type: target.type,
        source: target.source,
        destinationFolder: target.destinationFolder,
        syncIntervalHours: target.syncIntervalHours,
        enabled: target.enabled,
      })),
      timestamp: new Date().toISOString(),
    };
  }

  /**
   * Register all plugin commands
   */
  private registerCommands(): void {
    // Sync all enabled pages in sync folder
    this.addCommand({
      id: "sync-all-confluence-pages",
      name: "Sync Confluence Pages",
      callback: async () => {
        await this.syncAllPages();
      },
    });

    // Sync current page
    this.addCommand({
      id: "sync-current-confluence-page",
      name: "Sync Current Confluence Page",
      checkCallback: (checking: boolean) => {
        const file = this.app.workspace.getActiveFile();
        if (!file) return false;

        // Check if file is in sync folder
        if (!this.isInSyncFolder(file)) return false;

        // Check if file has confluence_url in frontmatter
        const frontmatter = this.getFrontmatter(file);
        if (!frontmatter?.confluence_url) return false;

        if (!checking) {
          this.syncFile(file);
        }
        return true;
      },
    });

    // Enable sync for current page
    this.addCommand({
      id: "enable-confluence-sync",
      name: "Enable Sync for Current Confluence Page",
      checkCallback: (checking: boolean) => {
        const file = this.app.workspace.getActiveFile();
        if (!file) return false;

        // Check if file is in sync folder
        if (!this.isInSyncFolder(file)) return false;

        // Check if file has confluence_url in frontmatter
        const frontmatter = this.getFrontmatter(file);
        if (!frontmatter?.confluence_url) return false;

        if (!checking) {
          this.enableSync(file);
        }
        return true;
      },
    });

    // Sync all configured targets
    this.addCommand({
      id: "sync-confluence-targets",
      name: "Sync Confluence Targets",
      callback: async () => {
        await this.syncAllTargets();
      },
    });

    // Register per-target commands
    this.registerTargetCommands();
  }

  /**
   * Register commands for each configured target (best-effort)
   */
  private registerTargetCommands(): void {
    const targets = this.settings.syncTargets || [];
    for (const target of targets) {
      const commandId = `sync-confluence-target-${target.id}`;
      if (this.registeredTargetCommandIds.has(commandId)) continue;
      this.registeredTargetCommandIds.add(commandId);

      this.addCommand({
        id: commandId,
        name: `Sync Confluence Target: ${target.name || target.id}`,
        callback: async () => {
          const currentTarget = this.settings.syncTargets.find(
            (entry) => entry.id === target.id
          );
          if (!currentTarget) {
            new Notice(`Target not found: ${target.name || target.id}`);
            return;
          }
          await this.syncTarget(currentTarget);
        },
      });
    }
  }

  /**
   * Check if a file is in the configured sync folder
   */
  private isInSyncFolder(file: TFile): boolean {
    if (!this.settings.syncFolder) return true; // No folder restriction
    return file.path.startsWith(this.settings.syncFolder);
  }

  /**
   * Get frontmatter from a file using metadata cache
   */
  private getFrontmatter(file: TFile): ConfluenceFrontmatter | null {
    const cache = this.app.metadataCache.getFileCache(file);
    return cache?.frontmatter as ConfluenceFrontmatter | null;
  }

  /**
   * Sync all pages with sync_enabled: true in the sync folder
   */
  async syncAllPages(): Promise<void> {
    if (!this.confluenceService.isConfigured()) {
      new Notice("Please configure Confluence API credentials in settings");
      return;
    }

    const syncFolder = this.settings.syncFolder;
    const files = this.app.vault.getMarkdownFiles();

    // Filter to files in sync folder with sync_enabled
    const filesToSync = files.filter((file) => {
      if (syncFolder && !file.path.startsWith(syncFolder)) return false;
      const frontmatter = this.getFrontmatter(file);
      return frontmatter?.confluence_url && frontmatter?.sync_enabled === true;
    });

    if (filesToSync.length === 0) {
      new Notice("No pages with sync_enabled: true found");
      return;
    }

    new Notice(`Syncing ${filesToSync.length} page(s)...`);

    const results: SyncResult[] = [];
    for (const file of filesToSync) {
      const result = await this.syncFile(file);
      results.push(result);
    }

    // Summary
    const successful = results.filter((r) => r.success).length;
    const failed = results.filter((r) => !r.success).length;

    if (failed > 0) {
      new Notice(`Sync complete: ${successful} succeeded, ${failed} failed`);
    } else {
      new Notice(`Successfully synced ${successful} page(s)`);
    }
  }

  /**
   * Sync all configured targets
   */
  async syncAllTargets(): Promise<void> {
    if (!this.confluenceService.isConfigured()) {
      new Notice("Please configure Confluence API credentials in settings");
      return;
    }

    const targets = (this.settings.syncTargets || []).filter((target) => target.enabled);
    if (targets.length === 0) {
      new Notice("No enabled sync targets configured");
      return;
    }

    new Notice(`Syncing ${targets.length} target(s)...`);
    for (const target of targets) {
      await this.syncTarget(target);
    }
  }

  /**
   * Sync a single file from Confluence
   */
  async syncFile(file: TFile): Promise<SyncResult> {
    const result: SyncResult = {
      success: false,
      filePath: file.path,
    };

    try {
      // Read current content
      const content = await this.app.vault.read(file);

      // Parse frontmatter
      const { frontmatter, body } = this.parseDocument(content);
      if (!frontmatter.confluence_url) {
        result.error = "No confluence_url in frontmatter";
        new Notice(`${file.basename}: No confluence_url found`);
        return result;
      }

      // Extract page ID
      const pageId = this.confluenceService.extractPageId(frontmatter.confluence_url);
      if (!pageId) {
        result.error = "Could not extract page ID from URL";
        new Notice(`${file.basename}: Invalid Confluence URL`);
        return result;
      }

      // Set page ID for image downloads
      this.markdownService.setPageId(pageId);

      // Fetch page from Confluence
      const page = await this.confluenceService.fetchPage(pageId);
      result.pageTitle = page.title;

      // Convert to Markdown
      const storageHtml = page.body?.storage?.value || "";
      const markdown = await this.markdownService.convert(storageHtml, file.path);

      // Update frontmatter
      frontmatter.sync_enabled = false;
      frontmatter.last_synced = new Date().toISOString();
      frontmatter.confluence_page_title = page.title;
      frontmatter.confluence_page_id = page.id;
      frontmatter.confluence_space_key = page.space?.key;
      frontmatter.confluence_version = page.version?.number;
      frontmatter.confluence_updated = page.version?.when;

      // Reconstruct document
      const newContent = this.reconstructDocument(frontmatter, markdown);

      // Save file
      await this.app.vault.modify(file, newContent);

      result.success = true;
      new Notice(`Synced: ${page.title}`);
      console.log(`[Confluence Sync] Synced ${file.path} from page ${pageId}`);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      result.error = errorMessage;
      console.error(`[Confluence Sync] Error syncing ${file.path}:`, error);

      // Provide user-friendly error messages
      if (errorMessage.includes("401")) {
        new Notice(`${file.basename}: Authentication failed. Check your credentials.`);
      } else if (errorMessage.includes("404")) {
        new Notice(`${file.basename}: Page not found. Check the Confluence URL.`);
      } else {
        new Notice(`${file.basename}: Sync failed - ${errorMessage}`);
      }
    }

    return result;
  }

  /**
   * Sync a configured target (space or page tree)
   */
  private async syncTarget(target: ConfluenceSyncTarget): Promise<void> {
    if (!this.confluenceService.isConfigured()) {
      new Notice("Please configure Confluence API credentials in settings");
      return;
    }

    if (this.targetSyncInProgress.has(target.id)) {
      new Notice(`Sync already running for ${target.name}`);
      return;
    }

    this.targetSyncInProgress.add(target.id);

    try {
      const destinationFolder = target.destinationFolder?.trim() || "";
      await this.ensureFolder(destinationFolder);

      let pages: ConfluencePageSummary[] = [];

      if (target.type === "space") {
        const spaceKey = this.resolveSpaceKey(target.source);
        if (!spaceKey) {
          new Notice(`Invalid space source for target: ${target.name}`);
          return;
        }
        pages = await this.confluenceService.fetchPagesInSpace(spaceKey);
      } else {
        const pageId = this.resolvePageId(target.source);
        if (!pageId) {
          new Notice(`Invalid page source for target: ${target.name}`);
          return;
        }

        const rootPage = await this.confluenceService.fetchPage(pageId);
        const rootSummary: ConfluencePageSummary = {
          id: rootPage.id,
          title: rootPage.title,
          version: rootPage.version,
          space: rootPage.space,
          _links: rootPage._links,
        };

        pages = [rootSummary];

        try {
          const descendants = await this.confluenceService.fetchDescendantPages(pageId);
          pages.push(...descendants);
        } catch (error) {
          const errorMessage = error instanceof Error ? error.message : String(error);
          if (errorMessage === "descendant-not-supported") {
            const descendants = await this.fetchDescendantsViaChildren(pageId);
            pages.push(...descendants);
          } else {
            throw error;
          }
        }
      }

      const pageIndex = await this.buildPageIndex(destinationFolder);
      let syncedCount = 0;
      let skippedCount = 0;

      for (const page of pages) {
        const existingFile = pageIndex.get(page.id);
        const frontmatter = existingFile
          ? await this.getFrontmatterFromFile(existingFile)
          : null;

        if (frontmatter && this.isPageUpToDate(frontmatter, page)) {
          skippedCount++;
          continue;
        }

        await this.upsertPage(page.id, page, existingFile, destinationFolder);
        syncedCount++;
      }

      new Notice(
        `Target ${target.name}: ${syncedCount} synced, ${skippedCount} up-to-date`
      );
    } catch (error) {
      console.error(`[Confluence Sync] Error syncing target ${target.name}:`, error);
      const message = error instanceof Error ? error.message : String(error);
      new Notice(`Sync failed for ${target.name}: ${message}`);
    } finally {
      this.targetSyncInProgress.delete(target.id);
    }
  }

  /**
   * Enable sync for a file (set sync_enabled: true)
   */
  async enableSync(file: TFile): Promise<void> {
    try {
      const content = await this.app.vault.read(file);
      const { frontmatter, body } = this.parseDocument(content);

      frontmatter.sync_enabled = true;

      const newContent = this.reconstructDocument(frontmatter, body);
      await this.app.vault.modify(file, newContent);

      new Notice(`Sync enabled for ${file.basename}`);
    } catch (error) {
      console.error(`[Confluence Sync] Error enabling sync:`, error);
      new Notice(`Failed to enable sync: ${error}`);
    }
  }

  /**
   * Determine if the page is already up to date based on version
   */
  private isPageUpToDate(
    frontmatter: ConfluenceFrontmatter,
    page: ConfluencePageSummary
  ): boolean {
    if (typeof frontmatter.confluence_version !== "number") return false;
    return frontmatter.confluence_version === page.version?.number;
  }

  /**
   * Build a mapping from Confluence page ID to file for a destination folder
   */
  private async buildPageIndex(destinationFolder: string): Promise<Map<string, TFile>> {
    const files = this.app.vault.getMarkdownFiles();
    const pageIndex = new Map<string, TFile>();

    for (const file of files) {
      if (destinationFolder && !file.path.startsWith(destinationFolder)) continue;
      const frontmatter = await this.getFrontmatterFromFile(file);
      const directId = frontmatter?.confluence_page_id
        ? String(frontmatter.confluence_page_id)
        : null;
      const urlId = frontmatter?.confluence_url
        ? this.confluenceService.extractPageId(String(frontmatter.confluence_url))
        : null;
      const pageId = directId || urlId;
      if (pageId) {
        pageIndex.set(pageId, file);
      }
    }

    return pageIndex;
  }

  /**
   * Create or update a local note for a Confluence page
   */
  private async upsertPage(
    pageId: string,
    pageSummary: ConfluencePageSummary,
    existingFile: TFile | undefined,
    destinationFolder: string
  ): Promise<void> {
    const page = await this.confluenceService.fetchPage(pageId);
    const filePath =
      existingFile?.path ??
      (await this.createUniqueFilePath(destinationFolder, page.title));

    this.markdownService.setPageId(pageId);
    const storageHtml = page.body?.storage?.value || "";
    const markdown = await this.markdownService.convert(storageHtml, filePath);

    const frontmatter = existingFile
      ? await this.getFrontmatterFromFile(existingFile)
      : {};

    frontmatter.confluence_page_id = page.id;
    const spaceKey = page.space?.key;
    frontmatter.confluence_url =
      page._links?.webui
        ? `${this.settings.confluenceBaseUrl}${page._links.webui}`
        : spaceKey
          ? `${this.settings.confluenceBaseUrl}/wiki/spaces/${spaceKey}/pages/${page.id}`
          : frontmatter.confluence_url;
    frontmatter.confluence_space_key = page.space?.key ?? pageSummary.space?.key;
    frontmatter.confluence_page_title = page.title;
    frontmatter.confluence_version = page.version?.number;
    frontmatter.confluence_updated = page.version?.when;
    frontmatter.last_synced = new Date().toISOString();

    const newContent = this.reconstructDocument(frontmatter, markdown);

    if (existingFile) {
      await this.app.vault.modify(existingFile, newContent);
    } else {
      await this.app.vault.create(filePath, newContent);
    }
  }

  /**
   * Ensure destination folder exists
   */
  private async ensureFolder(folderPath: string): Promise<void> {
    if (!folderPath) return;
    const normalized = normalizePath(folderPath);
    const parts = normalized.split("/").filter(Boolean);
    let currentPath = "";
    for (const part of parts) {
      currentPath = currentPath ? `${currentPath}/${part}` : part;
      const exists = await this.app.vault.adapter.exists(currentPath);
      if (!exists) {
        await this.app.vault.createFolder(currentPath);
      }
    }
  }

  /**
   * Create a unique file path for a given title inside destination folder
   */
  private async createUniqueFilePath(
    destinationFolder: string,
    title: string
  ): Promise<string> {
    const sanitized = this.sanitizeFileName(title);
    const basePath = destinationFolder ? `${destinationFolder}/${sanitized}` : sanitized;
    let filePath = `${basePath}.md`;
    let counter = 1;

    while (this.app.vault.getAbstractFileByPath(filePath)) {
      counter += 1;
      filePath = `${basePath} (${counter}).md`;
    }

    return filePath;
  }

  /**
   * Sanitize filenames for Obsidian
   */
  private sanitizeFileName(name: string): string {
    const sanitized = name.replace(/[\\/#%*:|"<>]/g, "-").trim();
    return sanitized.length > 0 ? sanitized : "Untitled";
  }

  /**
   * Resolve space key from source input
   */
  private resolveSpaceKey(source: string): string | null {
    if (!source) return null;
    const trimmed = source.trim();
    if (trimmed.startsWith("http")) {
      return this.confluenceService.extractSpaceKey(trimmed);
    }
    return trimmed;
  }

  /**
   * Resolve page ID from source input
   */
  private resolvePageId(source: string): string | null {
    if (!source) return null;
    const trimmed = source.trim();
    if (/^\d+$/.test(trimmed)) return trimmed;
    return this.confluenceService.extractPageId(trimmed);
  }

  /**
   * Fetch all descendants via child traversal (fallback)
   */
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

      const children = await this.confluenceService.fetchChildPages(currentId);
      for (const child of children) {
        results.push(child);
        queue.push(child.id);
      }
    }

    return results;
  }

  /**
   * Parse document into frontmatter and body
   */
  private parseDocument(content: string): {
    frontmatter: ConfluenceFrontmatter;
    body: string;
  } {
    const frontmatterRegex = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/;
    const match = content.match(frontmatterRegex);

    if (match) {
      const frontmatterStr = match[1];
      const body = match[2];
      try {
        const frontmatter = parseYaml(frontmatterStr) as ConfluenceFrontmatter;
        return { frontmatter: frontmatter || {}, body };
      } catch (error) {
        console.warn(
          "[Confluence Sync] Invalid YAML frontmatter, treating as body:",
          error
        );
        return { frontmatter: {}, body: content };
      }
    }

    return { frontmatter: {}, body: content };
  }

  /**
   * Reconstruct document from frontmatter and body
   */
  private reconstructDocument(
    frontmatter: ConfluenceFrontmatter,
    body: string
  ): string {
    const frontmatterStr = stringifyYaml(frontmatter).trim();
    return `---\n${frontmatterStr}\n---\n\n${body.trim()}\n`;
  }

  /**
   * Get frontmatter from cache or by reading file content
   */
  private async getFrontmatterFromFile(file: TFile): Promise<ConfluenceFrontmatter> {
    const cached = this.getFrontmatter(file);
    if (cached) return cached;

    const content = await this.app.vault.read(file);
    const { frontmatter } = this.parseDocument(content);
    return frontmatter || {};
  }

  /**
   * Schedule sync intervals for enabled targets
   */
  private setupScheduledSyncs(): void {
    this.clearScheduledSyncs();
    const targets = this.settings.syncTargets || [];

    for (const target of targets) {
      if (!target.enabled) continue;
      if (!target.syncIntervalHours || target.syncIntervalHours <= 0) continue;

      const intervalMs = target.syncIntervalHours * 60 * 60 * 1000;
      const intervalId = window.setInterval(() => {
        void this.syncTarget(target);
      }, intervalMs);
      this.registerInterval(intervalId);
      this.scheduledSyncs.push(intervalId);
    }
  }

  /**
   * Clear scheduled sync intervals
   */
  private clearScheduledSyncs(): void {
    for (const intervalId of this.scheduledSyncs) {
      window.clearInterval(intervalId);
    }
    this.scheduledSyncs = [];
  }

  /**
   * Queue an initial sync pass on startup
   */
  private queueInitialTargetSyncs(): void {
    const targets = (this.settings.syncTargets || []).filter((target) => target.enabled);
    if (targets.length === 0) return;

    // Use window.setTimeout for one-time delayed execution
    // No need to register - Obsidian handles cleanup on unload
    window.setTimeout(() => {
      void this.syncAllTargets();
    }, INITIAL_SYNC_DELAY_MS);
  }
}
