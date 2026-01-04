import { App, Notice, PluginSettingTab, Setting, normalizePath } from "obsidian";
import type ConfluenceSyncPlugin from "./main";

export class ConfluenceSyncSettingTab extends PluginSettingTab {
  plugin: ConfluenceSyncPlugin;
  private activeTab: "setup" | "where" | "what" = "setup";

  constructor(app: App, plugin: ConfluenceSyncPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    // Tab bar with keyboard navigation
    const tabBar = containerEl.createEl("div", {
      cls: "confluence-sync-tabbar",
      attr: { role: "tablist" },
    });

    const tabs: Array<{ id: "setup" | "where" | "what"; label: string }> = [
      { id: "setup", label: "Setup" },
      { id: "where", label: "Where to sync" },
      { id: "what", label: "What to sync" },
    ];

    const tabButtons: HTMLButtonElement[] = [];
    const tabPanels: HTMLElement[] = [];

    tabs.forEach((tab, index) => {
      const button = tabBar.createEl("button", {
        text: tab.label,
        attr: {
          role: "tab",
          "aria-selected": this.activeTab === tab.id ? "true" : "false",
          "aria-controls": `confluence-sync-panel-${tab.id}`,
          id: `confluence-sync-tab-${tab.id}`,
          tabindex: this.activeTab === tab.id ? "0" : "-1",
        },
      });

      if (this.activeTab === tab.id) {
        button.addClass("is-active");
      }

      button.addEventListener("click", () => {
        this.activeTab = tab.id;
        this.display();
      });

      button.addEventListener("keydown", (e) => {
        let newIndex = index;
        if (e.key === "ArrowRight" || e.key === "ArrowDown") {
          e.preventDefault();
          newIndex = (index + 1) % tabs.length;
        } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
          e.preventDefault();
          newIndex = (index - 1 + tabs.length) % tabs.length;
        } else if (e.key === "Home") {
          e.preventDefault();
          newIndex = 0;
        } else if (e.key === "End") {
          e.preventDefault();
          newIndex = tabs.length - 1;
        }

        if (newIndex !== index) {
          this.activeTab = tabs[newIndex].id;
          this.display();
          // Focus the new tab after re-render
          setTimeout(() => {
            const newButton = containerEl.querySelector(
              `#confluence-sync-tab-${tabs[newIndex].id}`
            ) as HTMLButtonElement;
            newButton?.focus();
          }, 0);
        }
      });

      tabButtons.push(button);
    });

    // Create tab panels
    const setupTab = containerEl.createEl("div", {
      cls: `confluence-sync-tab-content ${this.activeTab === "setup" ? "is-active" : ""}`,
      attr: {
        role: "tabpanel",
        id: "confluence-sync-panel-setup",
        "aria-labelledby": "confluence-sync-tab-setup",
      },
    });
    const whereTab = containerEl.createEl("div", {
      cls: `confluence-sync-tab-content ${this.activeTab === "where" ? "is-active" : ""}`,
      attr: {
        role: "tabpanel",
        id: "confluence-sync-panel-where",
        "aria-labelledby": "confluence-sync-tab-where",
      },
    });
    const whatTab = containerEl.createEl("div", {
      cls: `confluence-sync-tab-content ${this.activeTab === "what" ? "is-active" : ""}`,
      attr: {
        role: "tabpanel",
        id: "confluence-sync-panel-what",
        "aria-labelledby": "confluence-sync-tab-what",
      },
    });

    tabPanels.push(setupTab, whereTab, whatTab);

    // ========================================================================
    // Setup tab
    // ========================================================================
    new Setting(setupTab).setName("Confluence API configuration").setHeading();

    new Setting(setupTab)
      .setName("Confluence base URL")
      .setDesc("Your Confluence Cloud URL (e.g., https://company.atlassian.net)")
      .addText((text) =>
        text
          .setPlaceholder("https://company.atlassian.net")
          .setValue(this.plugin.settings.confluenceBaseUrl)
          .onChange(async (value) => {
            this.plugin.settings.confluenceBaseUrl = value.replace(/\/$/, "").trim();
            await this.plugin.saveSettings();
          })
      );

    new Setting(setupTab)
      .setName("Email")
      .setDesc("Your Atlassian account email")
      .addText((text) =>
        text
          .setPlaceholder("you@company.com")
          .setValue(this.plugin.settings.email)
          .onChange(async (value) => {
            this.plugin.settings.email = value.trim();
            await this.plugin.saveSettings();
          })
      );

    new Setting(setupTab)
      .setName("API token")
      .setDesc(
        "Atlassian API token. Create one at: https://id.atlassian.com/manage-profile/security/api-tokens"
      )
      .addText((text) => {
        text
          .setPlaceholder("Enter your API token")
          .setValue(this.plugin.settings.apiToken)
          .onChange(async (value) => {
            this.plugin.settings.apiToken = value.trim();
            await this.plugin.saveSettings();
          });
        text.inputEl.type = "password";
        text.inputEl.autocomplete = "off";
      });

    new Setting(setupTab)
      .setName("Auth type")
      .setDesc("Basic = email + API token, Bearer = token only")
      .addDropdown((dropdown) =>
        dropdown
          .addOption("basic", "Basic (email + token)")
          .addOption("bearer", "Bearer (token only)")
          .setValue(this.plugin.settings.authType || "basic")
          .onChange(async (value) => {
            this.plugin.settings.authType = value as "basic" | "bearer";
            await this.plugin.saveSettings();
          })
      );

    new Setting(setupTab)
      .setName("API version")
      .setDesc("Use v2 for granular scopes; v1 for classic scopes")
      .addDropdown((dropdown) =>
        dropdown
          .addOption("v2", "v2 (granular scopes)")
          .addOption("v1", "v1 (classic)")
          .setValue(this.plugin.settings.apiVersion || "v2")
          .onChange(async (value) => {
            this.plugin.settings.apiVersion = value as "v1" | "v2";
            await this.plugin.saveSettings();
          })
      );

    const scopesEl = setupTab.createEl("div", {
      cls: "setting-item-description",
    });
    scopesEl.createEl("p", {
      text: "Required scopes (v2 + granular):",
    });
    const scopesList = scopesEl.createEl("ul", {
      cls: "confluence-sync-scopes-list",
    });
    [
      "read:space:confluence",
      "read:page:confluence",
      "read:hierarchical-content:confluence",
      "read:attachment:confluence",
      "read:content-details:confluence",
      "read:email-address:confluence",
    ].forEach((scope) => {
      scopesList.createEl("li", { text: scope });
    });

    new Setting(setupTab)
      .setName("Use Atlassian API gateway (scoped tokens)")
      .setDesc(
        "Enable if your API token has scopes and requires api.atlassian.com"
      )
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.useApiGateway).onChange(async (value) => {
          this.plugin.settings.useApiGateway = value;
          await this.plugin.saveSettings();
        })
      );

    new Setting(setupTab)
      .setName("Cloud ID")
      .setDesc("Required for scoped tokens (api.atlassian.com)")
      .addText((text) =>
        text
          .setPlaceholder("xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx")
          .setValue(this.plugin.settings.cloudId)
          .onChange(async (value) => {
            this.plugin.settings.cloudId = value.trim();
            await this.plugin.saveSettings();
          })
      );

    new Setting(setupTab).setName("Testing and diagnostics").setHeading();

    new Setting(setupTab)
      .setName("Test connection")
      .setDesc("Verify Confluence credentials and base URL")
      .addButton((button) =>
        button
          .setButtonText("Test")
          .setCta()
          .onClick(async () => {
            try {
              await this.plugin.testConnection();
            } finally {
              this.display();
            }
          })
      );

    new Setting(setupTab)
      .setName("Test content access")
      .setDesc("Fetch a minimal content list to validate permissions")
      .addButton((button) =>
        button
          .setButtonText("Test")
          .setCta()
          .onClick(async () => {
            try {
              await this.plugin.testContentAccess();
            } finally {
              this.display();
            }
          })
      );

    const diagnostics = this.plugin.getDiagnostics();
    const diagnosticsText = JSON.stringify(diagnostics, null, 2);
    const diagnosticsContainer = setupTab.createEl("div", {
      cls: "confluence-sync-diagnostics",
    });
    diagnosticsContainer.createEl("pre", { text: diagnosticsText });

    new Setting(setupTab)
      .setName("Copy diagnostics")
      .setDesc("Copy diagnostic info (no API token included)")
      .addButton((button) =>
        button
          .setButtonText("Copy")
          .setCta()
          .onClick(async () => {
            try {
              await navigator.clipboard.writeText(diagnosticsText);
              new Notice("Diagnostics copied to clipboard");
            } catch (error) {
              const message = error instanceof Error ? error.message : String(error);
              new Notice(`Failed to copy diagnostics: ${message}`);
            }
          })
      );

    // ========================================================================
    // Where to sync tab
    // ========================================================================
    new Setting(whereTab).setName("Sync location").setHeading();

    new Setting(whereTab)
      .setName("Sync folder")
      .setDesc(
        "Only notes in this folder (and subfolders) will be synced. Leave empty to allow syncing from any folder."
      )
      .addText((text) =>
        text
          .setPlaceholder("Confluence")
          .setValue(this.plugin.settings.syncFolder)
          .onChange(async (value) => {
            this.plugin.settings.syncFolder = value ? normalizePath(value) : "";
            await this.plugin.saveSettings();
          })
      );

    new Setting(whereTab)
      .setName("Image folder")
      .setDesc("Folder to store downloaded images from Confluence pages")
      .addText((text) =>
        text
          .setPlaceholder("attachments")
          .setValue(this.plugin.settings.imageFolder)
          .onChange(async (value) => {
            this.plugin.settings.imageFolder = value ? normalizePath(value) : "";
            await this.plugin.saveSettings();
          })
      );

    new Setting(whereTab).setName("Target destinations").setHeading();

    const whereTargets = this.plugin.settings.syncTargets || [];
    if (whereTargets.length === 0) {
      whereTab.createEl("p", {
        text: "No targets configured yet. Add one in the \"What to sync\" tab.",
        cls: "setting-item-description",
      });
    }

    whereTargets.forEach((target) => {
      new Setting(whereTab)
        .setName(target.name || target.id)
        .setDesc("Destination folder")
        .addText((text) =>
          text.setValue(target.destinationFolder || "").onChange(async (value) => {
            target.destinationFolder = value ? normalizePath(value.trim()) : "";
            await this.plugin.saveSettings();
          })
        );
    });

    // ========================================================================
    // What to sync tab
    // ========================================================================
    new Setting(whatTab).setName("Sync targets").setHeading();

    whatTab.createEl("p", {
      text:
        "Define spaces or page trees to sync. Each target can have its own destination folder and interval (hours).",
      cls: "setting-item-description",
    });
    whatTab.createEl("p", {
      text:
        "Command palette entries are generated on app start; reload Obsidian to refresh target command names.",
      cls: "setting-item-description",
    });

    const targets = this.plugin.settings.syncTargets || [];
    if (targets.length === 0) {
      whatTab.createEl("p", {
        text: "No targets configured yet. Add one below.",
        cls: "setting-item-description",
      });
    }

    const createTargetId = () =>
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(16).slice(2)}`;

    targets.forEach((target, index) => {
      whatTab.createEl("div", {
        cls: "confluence-sync-target-heading",
        text: target.name?.trim() || `Target ${index + 1}`,
      });

      new Setting(whatTab)
        .setName("Enabled")
        .addToggle((toggle) =>
          toggle.setValue(target.enabled).onChange(async (value) => {
            target.enabled = value;
            await this.plugin.saveSettings();
          })
        );

      new Setting(whatTab)
        .setName("Name")
        .setDesc("Used for command palette and logs")
        .addText((text) =>
          text.setValue(target.name || "").onChange(async (value) => {
            target.name = value;
            await this.plugin.saveSettings();
            this.display();
          })
        );

      new Setting(whatTab)
        .setName("Type")
        .setDesc("Space syncs all pages in a space; Page syncs a page + descendants")
        .addDropdown((dropdown) =>
          dropdown
            .addOption("space", "Space")
            .addOption("page", "Page")
            .setValue(target.type)
            .onChange(async (value) => {
              target.type = value as "space" | "page";
              await this.plugin.saveSettings();
            })
        );

      new Setting(whatTab)
        .setName("Source")
        .setDesc("Space key (e.g. BPR) or Confluence page URL/ID")
        .addText((text) =>
          text.setValue(target.source || "").onChange(async (value) => {
            target.source = value.trim();
            await this.plugin.saveSettings();
          })
        );

      new Setting(whatTab)
        .setName("Sync interval (hours)")
        .setDesc("Set to 24 for daily sync. Use 0 to disable scheduling.")
        .addText((text) =>
          text.setPlaceholder("24").setValue(String(target.syncIntervalHours)).onChange(
            async (value) => {
              const parsed = Number(value);
              target.syncIntervalHours = Number.isFinite(parsed) ? parsed : 0;
              await this.plugin.saveSettings();
            }
          )
        );

      new Setting(whatTab).addButton((button) =>
        button
          .setButtonText("Remove target")
          .setWarning()
          .onClick(async () => {
            this.plugin.settings.syncTargets = targets.filter(
              (entry) => entry.id !== target.id
            );
            await this.plugin.saveSettings();
            this.display();
          })
      );
    });

    new Setting(whatTab).addButton((button) =>
      button
        .setButtonText("Add target")
        .setCta()
        .onClick(async () => {
          this.plugin.settings.syncTargets.push({
            id: createTargetId(),
            name: "New target",
            type: "space",
            source: "",
            destinationFolder: "",
            syncIntervalHours: 24,
            enabled: true,
          });
          await this.plugin.saveSettings();
          this.display();
        })
    );
  }
}
