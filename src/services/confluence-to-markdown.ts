import TurndownService from "turndown";
import { gfm } from "turndown-plugin-gfm";
import { App, Notice, TFile, normalizePath, parseYaml } from "obsidian";
import type { ConfluenceSyncSettings } from "../types";
import type { ConfluenceService } from "./confluence-service";

/**
 * Service for converting Confluence storage format (XHTML) to Markdown
 */
export class ConfluenceToMarkdownService {
  private turndown: TurndownService;
  private settings: ConfluenceSyncSettings;
  private app: App;
  private confluenceService: ConfluenceService;
  private pageId: string | null = null;

  constructor(
    app: App,
    settings: ConfluenceSyncSettings,
    confluenceService: ConfluenceService
  ) {
    this.app = app;
    this.settings = settings;
    this.confluenceService = confluenceService;
    this.turndown = this.createTurndownInstance();
  }

  /**
   * Update settings reference
   */
  updateSettings(settings: ConfluenceSyncSettings): void {
    this.settings = settings;
  }

  /**
   * Set the current page ID for image downloads
   */
  setPageId(pageId: string): void {
    this.pageId = pageId;
  }

  /**
   * Create and configure Turndown instance with Confluence-specific rules
   */
  private createTurndownInstance(): TurndownService {
    const turndown = new TurndownService({
      headingStyle: "atx",
      hr: "---",
      bulletListMarker: "-",
      codeBlockStyle: "fenced",
      emDelimiter: "*",
      strongDelimiter: "**",
      linkStyle: "inlined",
    });

    // Add GFM support (tables, strikethrough, task lists)
    turndown.use(gfm);

    // Add Confluence-specific rules
    this.addCodeBlockRule(turndown);
    this.addInfoPanelRule(turndown);
    this.addTaskListRule(turndown);
    this.addStatusMacroRule(turndown);
    this.addExpandMacroRule(turndown);
    this.addPanelMacroRule(turndown);
    this.addImageRule(turndown);
    this.addChartMacroRule(turndown);
    this.addViewFileMacroRule(turndown);
    this.addAttachmentLinkRule(turndown);
    this.addUserMentionRule(turndown);
    this.addPageLinkRule(turndown);
    this.addEmoticonRule(turndown);
    this.addTableOfContentsRule(turndown);
    this.addTableRule(turndown);

    return turndown;
  }

  /**
   * Code blocks: <ac:structured-macro ac:name="code">
   */
  private addCodeBlockRule(turndown: TurndownService): void {
    turndown.addRule("confluenceCodeBlock", {
      filter: (node: HTMLElement) => {
        return (
          node.nodeName === "AC:STRUCTURED-MACRO" &&
          node.getAttribute("ac:name") === "code"
        );
      },
      replacement: (content: string, node: HTMLElement) => {
        // Get language from parameter
        const langParam = node.querySelector('ac\\:parameter[ac\\:name="language"]');
        const language = langParam?.textContent || "";

        // Get code content from plain-text-body
        const codeBody = node.querySelector("ac\\:plain-text-body");
        const code = codeBody?.textContent || content;

        return `\n\`\`\`${language}\n${code.trim()}\n\`\`\`\n`;
      },
    });
  }

  /**
   * Info/Note/Warning panels: <ac:structured-macro ac:name="info|note|warning|tip">
   * Converts to Obsidian callout syntax
   */
  private addInfoPanelRule(turndown: TurndownService): void {
    turndown.addRule("confluenceInfoPanel", {
      filter: (node: HTMLElement) => {
        if (node.nodeName !== "AC:STRUCTURED-MACRO") return false;
        const name = node.getAttribute("ac:name");
        return ["info", "note", "warning", "tip"].includes(name || "");
      },
      replacement: (content: string, node: HTMLElement) => {
        const macroName = node.getAttribute("ac:name") || "info";

        // Map Confluence panel types to Obsidian callout types
        const calloutMap: Record<string, string> = {
          info: "info",
          note: "note",
          warning: "warning",
          tip: "tip",
        };
        const calloutType = calloutMap[macroName] || "info";
        void calloutType;

        // Get title if present (optional, but we don't render as a callout)
        const title = this.getDirectMacroParameter(node, "title") || "";

        // Get body content
        const bodyEl = node.querySelector("ac\\:rich-text-body");
        const bodyHtml = bodyEl ? this.preProcess(bodyEl.innerHTML) : "";
        const bodyContent = bodyEl ? this.turndown.turndown(bodyHtml) : content;

        const trimmedBody = bodyContent.trim();
        const titleBlock = title ? `**${title}**\n\n` : "";
        return `\n${titleBlock}${trimmedBody}\n`;
      },
    });
  }

  /**
   * Panel macro: <ac:structured-macro ac:name="panel">
   * Converts to Obsidian callout syntax
   */
  private addPanelMacroRule(turndown: TurndownService): void {
    turndown.addRule("confluencePanel", {
      filter: (node: HTMLElement) => {
        if (node.nodeName !== "AC:STRUCTURED-MACRO") return false;
        return node.getAttribute("ac:name") === "panel";
      },
      replacement: (content: string, node: HTMLElement) => {
        const panelType =
          this.getDirectMacroParameter(node, "panelType")?.toLowerCase() || "info";

        const title = this.getDirectMacroParameter(node, "title") || "";

        const calloutMap: Record<string, string> = {
          info: "info",
          note: "note",
          warning: "warning",
          tip: "tip",
          success: "success",
          error: "error",
        };
        const calloutType = calloutMap[panelType] || "info";
        void calloutType;

        const bodyEl = node.querySelector("ac\\:rich-text-body");
        const bodyHtml = bodyEl ? this.preProcess(bodyEl.innerHTML) : "";
        const bodyContent = bodyEl ? this.turndown.turndown(bodyHtml) : content;

        const trimmedBody = bodyContent.trim();
        const titleBlock = title ? `**${title}**\n\n` : "";
        return `\n${titleBlock}${trimmedBody}\n`;
      },
    });
  }

  /**
   * Task lists: <ac:task-list>
   */
  private addTaskListRule(turndown: TurndownService): void {
    // Handle individual tasks
    turndown.addRule("confluenceTask", {
      filter: (node: HTMLElement) => {
        return node.nodeName === "AC:TASK";
      },
      replacement: (content: string, node: HTMLElement) => {
        const statusEl = node.querySelector("ac\\:task-status");
        const isComplete = statusEl?.textContent === "complete";
        const checkbox = isComplete ? "[x]" : "[ ]";

        const bodyEl = node.querySelector("ac\\:task-body");
        const taskText = bodyEl
          ? this.turndown.turndown(bodyEl.innerHTML).trim()
          : content.trim();

        return `- ${checkbox} ${taskText}\n`;
      },
    });

    // Handle task list container
    turndown.addRule("confluenceTaskList", {
      filter: (node: HTMLElement) => {
        return node.nodeName === "AC:TASK-LIST";
      },
      replacement: (content: string) => {
        return `\n${content}\n`;
      },
    });
  }

  /**
   * Status macro: <ac:structured-macro ac:name="status">
   */
  private addStatusMacroRule(turndown: TurndownService): void {
    turndown.addRule("confluenceStatus", {
      filter: (node: HTMLElement) => {
        return (
          node.nodeName === "AC:STRUCTURED-MACRO" &&
          node.getAttribute("ac:name") === "status"
        );
      },
      replacement: (content: string, node: HTMLElement) => {
        const titleParam = node.querySelector('ac\\:parameter[ac\\:name="title"]');
        const title = titleParam?.textContent || "STATUS";
        return `**[${title}]**`;
      },
    });
  }

  /**
   * Expand macro: <ac:structured-macro ac:name="expand">
   */
  private addExpandMacroRule(turndown: TurndownService): void {
    turndown.addRule("confluenceExpand", {
      filter: (node: HTMLElement) => {
        return (
          node.nodeName === "AC:STRUCTURED-MACRO" &&
          node.getAttribute("ac:name") === "expand"
        );
      },
      replacement: (content: string, node: HTMLElement) => {
        const titleParam = node.querySelector('ac\\:parameter[ac\\:name="title"]');
        const title = titleParam?.textContent || "Click to expand";

        const bodyEl = node.querySelector("ac\\:rich-text-body");
        const bodyContent = bodyEl ? this.turndown.turndown(bodyEl.innerHTML) : content;

        return `\n<details>\n<summary>${title}</summary>\n\n${bodyContent.trim()}\n\n</details>\n`;
      },
    });
  }

  /**
   * Images: <ac:image>
   */
  private addImageRule(turndown: TurndownService): void {
    turndown.addRule("confluenceImage", {
      filter: (node: HTMLElement) => {
        return node.nodeName.toLowerCase() === "ac:image";
      },
      replacement: (content: string, node: HTMLElement) => {
        // Check for attachment reference
        const attachment = node.querySelector("ri\\:attachment");
        const attachmentFilename =
          attachment?.getAttribute("ri:filename") || this.extractAttachmentFilename(node);
        if (attachmentFilename) {
          // Will be replaced with local path after download
          return `![${attachmentFilename}](confluence-attachment:${attachmentFilename})`;
        }

        // Check for external URL
        const url = node.querySelector("ri\\:url");
        if (url) {
          const src = url.getAttribute("ri:value");
          if (src) {
            return `![image](${src})`;
          }
        }

        return "";
      },
    });

    // Also handle inline emoticon images (sometimes used for status indicators)
    turndown.addRule("confluenceInlineImage", {
      filter: (node: HTMLElement) => {
        return node.nodeName === "IMG" && node.hasAttribute("data-emoticon-name");
      },
      replacement: (content: string, node: HTMLElement) => {
        const name = node.getAttribute("data-emoticon-name") || "";
        return `:${name}:`;
      },
    });
  }

  /**
   * Chart macros: <ac:structured-macro ac:name="chart">
   * These render as images in Confluence but we can only note that a chart exists
   */
  private addChartMacroRule(turndown: TurndownService): void {
    turndown.addRule("confluenceChart", {
      filter: (node: HTMLElement) => {
        if (node.nodeName !== "AC:STRUCTURED-MACRO") return false;
        const name = node.getAttribute("ac:name");
        return name === "chart" || name === "roadmap" || name === "jira-chart";
      },
      replacement: (content: string, node: HTMLElement) => {
        const macroName = node.getAttribute("ac:name") || "chart";
        const titleParam = node.querySelector('ac\\:parameter[ac\\:name="title"]');
        const title = titleParam?.textContent || "";

        // Charts can contain attachment references for rendered images
        const attachment = node.querySelector("ri\\:attachment");
        const attachmentFilename =
          attachment?.getAttribute("ri:filename") || this.extractAttachmentFilename(node);
        if (attachmentFilename) {
          return `![${title || attachmentFilename}](confluence-attachment:${attachmentFilename})`;
        }

        // If no attachment, just note the chart exists
        const chartNote = title ? `[${macroName}: ${title}]` : `[${macroName}]`;
        return `\n*${chartNote}*\n`;
      },
    });
  }

  /**
   * View-file macro: <ac:structured-macro ac:name="view-file">
   * Often used for attachments (including images)
   */
  private addViewFileMacroRule(turndown: TurndownService): void {
    turndown.addRule("confluenceViewFile", {
      filter: (node: HTMLElement) => {
        return (
          node.nodeName === "AC:STRUCTURED-MACRO" &&
          node.getAttribute("ac:name") === "view-file"
        );
      },
      replacement: (content: string, node: HTMLElement) => {
        const attachment = node.querySelector("ri\\:attachment");
        const filename =
          attachment?.getAttribute("ri:filename") || this.extractAttachmentFilename(node) || "";
        if (!filename) return content.trim();

        if (this.isImageFilename(filename)) {
          return `![${filename}](confluence-attachment:${filename})`;
        }

        return filename;
      },
    });
  }

  /**
   * Attachment links: <ac:link> with ri:attachment
   * Convert image attachments to embedded images
   */
  private addAttachmentLinkRule(turndown: TurndownService): void {
    turndown.addRule("confluenceAttachmentLink", {
      filter: (node: HTMLElement) => {
        if (node.nodeName.toLowerCase() !== "ac:link") return false;
        return !!node.querySelector("ri\\:attachment");
      },
      replacement: (content: string, node: HTMLElement) => {
        const attachment = node.querySelector("ri\\:attachment");
        const filename =
          attachment?.getAttribute("ri:filename") || this.extractAttachmentFilename(node) || "";
        if (!filename) return content.trim();

        const linkBody = node.querySelector("ac\\:link-body, ac\\:plain-text-link-body");
        const linkText = linkBody?.textContent?.trim() || filename;

        if (this.isImageFilename(filename)) {
          return `![${linkText}](confluence-attachment:${filename})`;
        }

        // Non-image attachment: keep as plain text to avoid broken links
        return linkText;
      },
    });
  }

  /**
   * User mentions: <ac:link> with ri:user
   */
  private addUserMentionRule(turndown: TurndownService): void {
    turndown.addRule("confluenceUserMention", {
      filter: (node: HTMLElement) => {
        if (node.nodeName.toLowerCase() !== "ac:link") return false;
        return !!node.querySelector("ri\\:user");
      },
      replacement: (content: string, node: HTMLElement) => {
        // Try to get the user's display name from link body
        const linkBody = node.querySelector("ac\\:link-body, ac\\:plain-text-link-body");
        const displayName = linkBody?.textContent?.trim();
        const user = node.querySelector("ri\\:user");
        const accountId =
          user?.getAttribute("ri:account-id") ||
          user?.getAttribute("ri:userkey") ||
          user?.getAttribute("ri:username");

        if (accountId) return `@${accountId}`;
        if (displayName) return `@${displayName}`;
        return "@User";
      },
    });

    turndown.addRule("confluenceUserInline", {
      filter: (node: HTMLElement) => {
        return node.nodeName.toLowerCase() === "ri:user";
      },
      replacement: (content: string, node: HTMLElement) => {
        const accountId =
          node.getAttribute("ri:account-id") ||
          node.getAttribute("ri:userkey") ||
          node.getAttribute("ri:username");
        return accountId ? `@${accountId}` : "@User";
      },
    });
  }

  /**
   * Page links: <ac:link> with ri:page
   */
  private addPageLinkRule(turndown: TurndownService): void {
    turndown.addRule("confluencePageLink", {
      filter: (node: HTMLElement) => {
        if (node.nodeName !== "AC:LINK") return false;
        return !!node.querySelector("ri\\:page");
      },
      replacement: (content: string, node: HTMLElement) => {
        const page = node.querySelector("ri\\:page");
        const pageTitle = page?.getAttribute("ri:content-title") || "";

        // Get link text
        const linkBody = node.querySelector("ac\\:link-body, ac\\:plain-text-link-body");
        const linkText = linkBody?.textContent || pageTitle;

        // Return as wikilink
        if (pageTitle) {
          return `[[${pageTitle}|${linkText}]]`;
        }
        return linkText;
      },
    });
  }

  /**
   * Emoticons: <ac:emoticon>
   */
  private addEmoticonRule(turndown: TurndownService): void {
    turndown.addRule("confluenceEmoticon", {
      filter: (node: HTMLElement) => {
        return node.nodeName === "AC:EMOTICON";
      },
      replacement: (content: string, node: HTMLElement) => {
        const name = node.getAttribute("ac:name") || "";
        // Map common Confluence emoticons to Unicode
        const emoticonMap: Record<string, string> = {
          smile: ":)",
          sad: ":(",
          wink: ";)",
          laugh: ":D",
          thumbs_up: "thumbsup",
          thumbs_down: "thumbsdown",
          warning: "warning",
          tick: "white_check_mark",
          cross: "x",
          information: "information_source",
          plus: "heavy_plus_sign",
          minus: "heavy_minus_sign",
          question: "question",
          light_on: "bulb",
          yellow_star: "star",
          red_star: "star2",
          blue_star: "star",
          green_star: "star",
        };
        return emoticonMap[name] || `:${name}:`;
      },
    });
  }

  /**
   * Table of Contents: <ac:structured-macro ac:name="toc">
   */
  private addTableOfContentsRule(turndown: TurndownService): void {
    turndown.addRule("confluenceToc", {
      filter: (node: HTMLElement) => {
        return (
          node.nodeName === "AC:STRUCTURED-MACRO" &&
          node.getAttribute("ac:name") === "toc"
        );
      },
      replacement: () => {
        return "\n[TOC]\n";
      },
    });
  }

  /**
   * Tables: convert HTML tables to Markdown
   */
  private addTableRule(turndown: TurndownService): void {
    turndown.addRule("confluenceTable", {
      filter: (node: HTMLElement) => {
        return node.nodeName === "TABLE";
      },
      replacement: (content: string, node: HTMLElement) => {
        const table = node as HTMLTableElement;
        const rows = Array.from(table.querySelectorAll("tr"));
        if (rows.length === 0) return "";

        const parsedRows = rows.map((row) => {
          const cells = Array.from(row.children).filter((cell) =>
            ["TD", "TH"].includes(cell.nodeName)
          ) as HTMLElement[];
          return cells.map((cell) => this.extractCellText(cell));
        });

        const headerRow = rows[0].querySelector("th") ? parsedRows.shift() : null;
        const headers = headerRow || parsedRows.shift() || [];
        const maxRowLength = parsedRows.length
          ? Math.max(...parsedRows.map((r) => r.length))
          : 0;
        const columnCount = headers.length || maxRowLength;
        if (!columnCount) return "";

        const normalizedHeaders = this.normalizeRow(headers, columnCount);
        const normalizedRows = parsedRows.map((row) => this.normalizeRow(row, columnCount));

        const headerLine = `| ${normalizedHeaders.join(" | ")} |`;
        const separatorLine = `| ${normalizedHeaders.map(() => "---").join(" | ")} |`;
        const bodyLines = normalizedRows.map(
          (row) => `| ${row.join(" | ")} |`
        );

        return `\n${[headerLine, separatorLine, ...bodyLines].join("\n")}\n`;
      },
    });
  }

  /**
   * Convert Confluence storage format to Markdown
   */
  async convert(storageHtml: string, notePath?: string): Promise<string> {
    // Pre-process HTML
    let processed = this.preProcess(storageHtml);

    // Convert to Markdown
    let markdown = this.turndown.turndown(processed);

    // Post-process Markdown
    markdown = this.postProcess(markdown);

    // Resolve user mentions to People notes
    markdown = await this.resolveUserMentions(markdown);
    markdown = this.stripAliasesInTables(markdown);

    // Download and replace images
    if (notePath) {
      markdown = await this.downloadAndReplaceImages(markdown, notePath);
    }

    return markdown;
  }

  /**
   * Pre-process Confluence storage format before conversion
   */
  private preProcess(html: string): string {
    let processed = html;

    // Confluence uses namespaced elements (ac:, ri:) which need to be handled
    // Some browsers/parsers don't handle colons in tag names well
    // Convert namespace prefixes to data attributes for better parsing

    // Normalize Confluence images to standard img tags
    processed = processed.replace(
      /<ac:image\b([^>]*)>([\s\S]*?)<\/ac:image>/gi,
      (match, attrs, inner) => {
        const filenameMatch =
          inner.match(/ri:filename="([^"]+)"/i) || inner.match(/ri:filename='([^']+)'/i);
        const filename = filenameMatch?.[1];
        if (!filename) return "";

        const altMatch =
          attrs.match(/ac:alt="([^"]+)"/i) || attrs.match(/ac:alt='([^']+)'/i);
        const alt = altMatch?.[1] || filename;

        return `<img src="confluence-attachment:${filename}" alt="${alt}" />`;
      }
    );

    // Handle self-closing tags that might not be properly closed
    processed = processed.replace(/<p([^>]*)\/>/g, "<p$1></p>");
    processed = processed.replace(/<(ac:[^>]+)\/>/g, "<$1></$1>");
    processed = processed.replace(/<(ri:[^>]+)\/>/g, "<$1></$1>");

    return processed;
  }

  /**
   * Post-process Markdown for Obsidian compatibility
   */
  private postProcess(markdown: string): string {
    let processed = markdown;

    // Clean up any remaining Confluence artifacts first
    processed = processed.replace(/\u00a0/g, " "); // Non-breaking spaces
    processed = processed.replace(/\u200b/g, ""); // Zero-width spaces

    // Remove stray Atlassian panel tokens and color lines
    processed = processed.replace(/^:info:atlassian-info#[0-9A-Fa-f]{6}$/gm, "");
    processed = processed.replace(/^#[0-9A-Fa-f]{6}$/gm, "");
    processed = processed.replace(/^[A-Za-z]+#[0-9A-Fa-f]{6}$/gm, ""); // e.g., "Red", "Green", "Yellow" color codes

    // Clean up status color artifacts that leak through (e.g., "OFF TRACKRed" → "OFF TRACK")
    processed = processed.replace(/(\]\s*)(Red|Green|Yellow|Blue|Grey|Gray)(?=\s|\||$)/gi, "$1");
    processed = processed.replace(/(\*\*\[.*?\]\*\*)(Red|Green|Yellow|Blue|Grey|Gray)(?=\s|\||$)/gi, "$1");
    processed = this.normalizeStatusLabels(processed);

    // Remove empty bold markers only when the line is just "**" or "****"
    processed = processed.replace(/^\s*\*{2,4}\s*$/gm, "");

    // Remove excessive trailing spaces, but preserve hard line breaks (two spaces)
    processed = processed.replace(/\t+$/gm, "");
    processed = processed.replace(/[ ]{3,}$/gm, "");
    // Remove hard-break double spaces at end of list item lines
    processed = processed.replace(/^([ \t]*[-*+] [^\n]*?) {2,}$/gm, "$1");
    processed = processed.replace(/^([ \t]*\d+\. [^\n]*?) {2,}$/gm, "$1");
    // Normalize list marker spacing (single space after marker)
    processed = processed.replace(/^([ \t]*[-*+])\s{2,}/gm, "$1 ");
    processed = processed.replace(/^([ \t]*\d+\.)\s{2,}/gm, "$1 ");

    // Collapse multiple blank lines into one (aggressive)
    processed = processed.replace(/\n[ \t]*\n{2,}/g, "\n\n");
    processed = processed.replace(/\n{3,}/g, "\n\n");

    // Remove blank lines between list items at any nesting level
    // Match: newline + optional indent + list marker + content + newline + blank lines + optional indent + list marker
    processed = processed.replace(
      /(\n[ \t]*[-*+] [^\n]+)\n[ \t]*\n+(?=[ \t]*[-*+] )/g,
      "$1\n"
    );
    processed = processed.replace(
      /(\n[ \t]*\d+\. [^\n]+)\n[ \t]*\n+(?=[ \t]*\d+\. )/g,
      "$1\n"
    );

    // Remove blank lines between parent list item and nested list
    processed = processed.replace(
      /(\n[ \t]*[-*+] [^\n]+)\n[ \t]*\n+([ \t]+[-*+] )/g,
      "$1\n$2"
    );
    processed = processed.replace(
      /(\n[ \t]*\d+\. [^\n]+)\n[ \t]*\n+([ \t]+\d+\. )/g,
      "$1\n$2"
    );

    // Remove blank lines inside callouts (lines starting with >)
    // But preserve one blank line between callout sections
    processed = processed.replace(/(^>.*)\n[ \t]*\n+(>)/gm, "$1\n$2");

    // Fix heading spacing (ensure blank line before headings, but only one)
    processed = processed.replace(/([^\n])\n(#{1,6} )/g, "$1\n\n$2");
    processed = processed.replace(/\n{3,}(#{1,6} )/g, "\n\n$1");

    // Ensure blank line before tables
    processed = this.ensureBlankLineBeforeTables(processed);

    // Final cleanup: collapse any remaining multiple blank lines
    processed = processed.replace(/\n{3,}/g, "\n\n");

    // Ensure document ends with single newline
    processed = processed.trimEnd() + "\n";

    return processed;
  }

  private ensureBlankLineBeforeTables(markdown: string): string {
    const lines = markdown.split("\n");
    let inFence = false;

    for (let i = 0; i < lines.length - 1; i++) {
      const line = lines[i];
      const next = lines[i + 1];
      const trimmed = line.trim();

      if (trimmed.startsWith("```")) {
        inFence = !inFence;
        continue;
      }
      if (inFence) continue;

      const isTableStart =
        trimmed.startsWith("|") &&
        /^\|\s*:?-+:?\s*(\|\s*:?-+:?\s*)+\|?$/.test(next.trim());

      if (!isTableStart) continue;

      const prev = i > 0 ? lines[i - 1] : "";
      if (prev.trim() !== "") {
        lines.splice(i, 0, "");
        i++;
      }
    }

    return lines.join("\n");
  }

  private stripAliasesInTables(markdown: string): string {
    const lines = markdown.split("\n");
    let inFence = false;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const trimmed = line.trim();

      if (trimmed.startsWith("```")) {
        inFence = !inFence;
        continue;
      }
      if (inFence) continue;

      if (!trimmed.startsWith("|")) continue;
      if (/^\|\s*:?-+:?\s*(\|\s*:?-+:?\s*)+\|?$/.test(trimmed)) continue;

      lines[i] = line.replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "[[$1]]");
    }

    return lines.join("\n");
  }

  private getDirectMacroParameter(node: HTMLElement, name: string): string | null {
    const children = Array.from(node.children) as HTMLElement[];
    for (const child of children) {
      if (child.nodeName !== "AC:PARAMETER") continue;
      if (child.getAttribute("ac:name") !== name) continue;
      const value = child.textContent?.trim() || "";
      return value || null;
    }
    return null;
  }

  private normalizeStatusLabels(markdown: string): string {
    let processed = markdown;

    // Normalize status labels inside bold status macros: **[Label]**
    processed = processed.replace(/\*\*\[([^\]]+)\]\*\*/g, (match, label) => {
      const normalized = this.normalizeStatusLabel(label);
      return normalized ? `**[${normalized}]**` : match;
    });

    // Normalize status labels in callout titles: > [!type] Label
    processed = processed.replace(
      /(^> \[![^\]]+\]\s*)([^\n]+)/gm,
      (match, prefix, label) => {
        const normalized = this.normalizeStatusLabel(label);
        return normalized ? `${prefix}${normalized}` : match;
      }
    );

    // Normalize status labels in Markdown tables (skip separators)
    const lines = processed.split("\n");
    let inFence = false;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const trimmed = line.trim();

      if (trimmed.startsWith("```")) {
        inFence = !inFence;
        continue;
      }
      if (inFence) continue;

      if (!trimmed.startsWith("|")) continue;
      if (/^\|\s*:?-+:?\s*(\|\s*:?-+:?\s*)+\|?$/.test(trimmed)) continue;

      if (!trimmed.endsWith("|")) continue;
      const parts = line.split("|");
      if (parts.length < 3) continue;

      const updatedCells = parts.slice(1, -1).map((cell) => {
        const normalized = this.normalizeStatusLabel(cell);
        return normalized ? ` ${normalized} ` : ` ${cell.trim()} `;
      });

      lines[i] = `|${updatedCells.join("|")}|`;
    }

    return lines.join("\n");
  }

  private normalizeStatusLabel(value: string): string | null {
    let trimmed = value.trim();
    if (!trimmed) return null;

    const colorMatch = trimmed.match(/(Red|Green|Yellow|Blue|Grey|Gray)$/i);
    if (colorMatch) {
      trimmed = trimmed.slice(0, -colorMatch[0].length).trim();
    }

    const normalizedMap: Record<string, string> = {
      "off track": "OFF TRACK",
      "on track": "ON TRACK",
      "slightly off": "SLIGHTLY OFF",
      "at risk": "AT RISK",
      "on hold": "ON HOLD",
      "not started": "NOT STARTED",
      "in progress": "IN PROGRESS",
      done: "DONE",
      complete: "COMPLETE",
      completed: "COMPLETED",
      blocked: "BLOCKED",
    };

    const lower = trimmed.toLowerCase();
    if (normalizedMap[lower]) return normalizedMap[lower];

    if (colorMatch) return trimmed.toUpperCase();

    return null;
  }

  private async resolveUserMentions(markdown: string): Promise<string> {
    const accountIds = this.extractAccountIds(markdown);
    if (accountIds.length === 0) return markdown;

    const peopleIndex = await this.buildPeopleIndex();

    let userProfiles: Map<string, { displayName?: string }> = new Map();
    let userEmails: Record<string, string> = {};

    try {
      const users = await this.confluenceService.fetchUsersByAccountIds(accountIds);
      userProfiles = new Map(
        users
          .filter((user) => user.accountId)
          .map((user) => [user.accountId, { displayName: user.displayName }])
      );
    } catch {
      // Failed to fetch user profiles, will use account IDs as fallback
    }

    try {
      userEmails = await this.confluenceService.fetchUserEmailsByAccountIds(accountIds);
    } catch {
      // Failed to fetch user emails, will use account IDs as fallback
    }

    let updated = markdown;

    for (const accountId of accountIds) {
      const displayName = userProfiles.get(accountId)?.displayName?.trim();
      const email = userEmails[accountId];

      const match = this.findPeopleMatch(accountId, displayName, email, peopleIndex);

      let replacement: string;
      if (match) {
        // Link to People note
        const linkTarget = match.pathWithoutExt;
        const alias = displayName?.trim() || match.basename;
        replacement = `[[${linkTarget}|${alias}]]`;
      } else if (displayName) {
        // No People match but we have a display name - just show the name
        replacement = `@${displayName}`;
      } else {
        // No match and no display name - keep the @accountId
        continue;
      }

      updated = this.replaceMention(updated, accountId, replacement);
    }

    return updated;
  }

  private replaceMention(content: string, accountId: string, replacement: string): string {
    const escaped = accountId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(`@${escaped}(?=\\s|$|[\\],.;:!?\\)])`, "g");
    return content.replace(regex, replacement);
  }

  private extractAccountIds(markdown: string): string[] {
    const accountIds = new Set<string>();
    const regex = /@([a-zA-Z0-9:-]{5,})/g;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(markdown))) {
      accountIds.add(match[1]);
    }
    return Array.from(accountIds);
  }

  private async buildPeopleIndex(): Promise<PeopleIndex> {
    const files = this.app.vault
      .getMarkdownFiles()
      .filter((file) => file.path.startsWith("People/"));

    const index: PeopleIndex = {
      accountIdToNote: new Map(),
      emailToNote: new Map(),
      nameToNote: new Map(),
    };

    for (const file of files) {
      const frontmatter = await this.getFrontmatterFromFile(file);
      const basename = file.basename;
      const pathWithoutExt = file.path.replace(/\.md$/, "");

      const accountId =
        this.pickFirst(frontmatter, [
          "confluence_account_id",
          "confluenceAccountId",
          "atlassian_account_id",
          "atlassianAccountId",
          "account_id",
          "accountId",
        ]) || null;

      if (accountId) {
        index.accountIdToNote.set(String(accountId), {
          pathWithoutExt,
          basename,
        });
      }

      const emailField =
        this.pickFirst(frontmatter, [
          "email",
          "emails",
          "email_address",
          "emailAddress",
          "atlassian_email",
          "confluence_email",
        ]) || null;

      const emails = Array.isArray(emailField) ? emailField : [emailField];
      for (const email of emails.filter(Boolean)) {
        const normalized = String(email).trim().toLowerCase();
        if (normalized) {
          index.emailToNote.set(normalized, { pathWithoutExt, basename });
        }
      }

      const nameField =
        this.pickFirst(frontmatter, ["name", "full_name", "fullName"]) || basename;
      const aliases = this.pickFirst(frontmatter, ["aliases"]) || [];
      const names = [nameField, ...(Array.isArray(aliases) ? aliases : [aliases])];
      for (const name of names.filter(Boolean)) {
        const normalized = this.normalizeName(String(name));
        if (normalized) {
          index.nameToNote.set(normalized, { pathWithoutExt, basename });
        }
      }
    }

    return index;
  }

  private findPeopleMatch(
    accountId: string,
    displayName: string | undefined,
    email: string | undefined,
    index: PeopleIndex
  ): PeopleIndexEntry | null {
    const byAccountId = index.accountIdToNote.get(accountId);
    if (byAccountId) return byAccountId;

    if (email) {
      const byEmail = index.emailToNote.get(email.trim().toLowerCase());
      if (byEmail) return byEmail;
    }

    if (displayName) {
      const byName = index.nameToNote.get(this.normalizeName(displayName));
      if (byName) return byName;
    }

    return null;
  }

  private normalizeName(name: string): string {
    return name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  private pickFirst(record: Record<string, unknown>, keys: string[]): unknown {
    for (const key of keys) {
      if (record && typeof record === "object" && key in record) {
        return (record as Record<string, unknown>)[key];
      }
    }
    return undefined;
  }

  private async getFrontmatterFromFile(
    file: TFile
  ): Promise<Record<string, unknown>> {
    const cached = this.app.metadataCache.getFileCache(file)?.frontmatter;
    if (cached) return cached as Record<string, unknown>;

    const content = await this.app.vault.read(file);
    const frontmatterRegex = /^---\n([\s\S]*?)\n---\n?/;
    const match = content.match(frontmatterRegex);
    if (!match) return {};

    try {
      const parsed = parseYaml(match[1]) as Record<string, unknown>;
      return parsed || {};
    } catch (error) {
      console.warn("[Confluence Sync] Invalid YAML frontmatter in People note:", error);
      return {};
    }
  }

  private normalizeWhitespace(text: string): string {
    return text.replace(/\s+/g, " ").trim();
  }

  private normalizeRow(row: string[], columnCount: number): string[] {
    const normalized = [...row];
    while (normalized.length < columnCount) {
      normalized.push("");
    }
    return normalized.map((cell) => cell || "");
  }

  private extractCellText(cell: HTMLElement): string {
    const clone = cell.cloneNode(true) as HTMLElement;

    // Handle user mentions
    clone.querySelectorAll("ri\\:user").forEach((user) => {
      const accountId = user.getAttribute("ri:account-id");
      user.replaceWith(document.createTextNode(accountId ? `@${accountId}` : "@User"));
    });

    // Handle status macros - extract just the title
    clone.querySelectorAll('ac\\:structured-macro[ac\\:name="status"]').forEach((macro) => {
      const titleParam = macro.querySelector('ac\\:parameter[ac\\:name="title"]');
      const title = titleParam?.textContent || "STATUS";
      macro.replaceWith(document.createTextNode(title));
    });

    // Handle ac:parameter elements (remove color parameters that might leak through)
    clone.querySelectorAll('ac\\:parameter[ac\\:name="colour"], ac\\:parameter[ac\\:name="color"]').forEach((param) => {
      param.remove();
    });

    const text = clone.textContent || "";
    return this.normalizeWhitespace(text);
  }

  private isImageFilename(filename: string): boolean {
    return /\.(png|jpe?g|gif|bmp|svg|webp|tiff?)$/i.test(filename);
  }

  private extractAttachmentFilename(node: HTMLElement): string | null {
    const html = node.outerHTML || "";
    const doubleQuoted = html.match(/ri:filename="([^"]+)"/i);
    if (doubleQuoted?.[1]) return doubleQuoted[1];
    const singleQuoted = html.match(/ri:filename='([^']+)'/i);
    return singleQuoted?.[1] || null;
  }

  /**
   * Download images from Confluence and replace URLs with local paths
   */
  private async downloadAndReplaceImages(
    markdown: string,
    notePath: string
  ): Promise<string> {
    if (!this.pageId) {
      console.warn("[Confluence Sync] No page ID set, cannot download attachments");
      return markdown;
    }

    // Match our placeholder format: ![alt](confluence-attachment:filename)
    const attachmentRegex = /!\[([^\]]*)\]\(confluence-attachment:([^)]+)\)/g;
    const matches = [...markdown.matchAll(attachmentRegex)];

    if (matches.length === 0) {
      return markdown;
    }

    // Ensure image folder exists
    const imageFolder = normalizePath(this.settings.imageFolder || "attachments");
    try {
      const folderExists = await this.app.vault.adapter.exists(imageFolder);
      if (!folderExists) {
        await this.app.vault.createFolder(imageFolder);
      }
    } catch (error) {
      // Folder creation failed, images will use placeholder
    }

    let updatedMarkdown = markdown;
    let downloadCount = 0;

    for (const match of matches) {
      const [fullMatch, alt, filename] = match;

      try {
        // Generate local filename
        const noteBasename =
          notePath.split("/").pop()?.replace(/\.md$/, "") || "page";
        const localFileName = `${noteBasename}-${filename}`;
        const filePath = normalizePath(`${imageFolder}/${localFileName}`);

        // Check if already downloaded
        const exists = await this.app.vault.adapter.exists(filePath);
        if (!exists) {
          // Download the attachment
          const arrayBuffer = await this.confluenceService.downloadAttachment(
            this.pageId,
            filename
          );

          // Save to vault
          await this.app.vault.adapter.writeBinary(filePath, arrayBuffer);
          downloadCount++;
        }

        // Replace URL with Obsidian embed
        const localImageRef = `![[${filePath}]]`;
        updatedMarkdown = updatedMarkdown.replace(fullMatch, localImageRef);
      } catch (error) {
        console.warn(
          `[Confluence Sync] Failed to download attachment ${filename}: ${error}`
        );
        // Replace with a note about the missing image
        updatedMarkdown = updatedMarkdown.replace(
          fullMatch,
          `![${alt || filename}](attachment-download-failed:${filename})`
        );
      }
    }

    if (downloadCount > 0) {
      new Notice(`Downloaded ${downloadCount} image(s) from Confluence`);
    }

    return updatedMarkdown;
  }
}

interface PeopleIndexEntry {
  pathWithoutExt: string;
  basename: string;
}

interface PeopleIndex {
  accountIdToNote: Map<string, PeopleIndexEntry>;
  emailToNote: Map<string, PeopleIndexEntry>;
  nameToNote: Map<string, PeopleIndexEntry>;
}
