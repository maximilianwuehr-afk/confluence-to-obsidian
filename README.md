# Confluence to Obsidian

An Obsidian plugin that imports and syncs Confluence Cloud pages into your vault as Markdown files.

## Features

- **Import Options**: Sync individual pages, entire spaces, or page trees (with descendants)
- **Multiple Targets**: Configure multiple sync targets with different settings and destinations
- **Smart Sync**: Incremental sync with version-based change detection - only updates changed pages
- **Markdown Conversion**: Converts Confluence storage format to Obsidian-flavored Markdown
  - Code blocks with language detection
  - Tables
  - Task lists (checkboxes)
  - Info/Note/Warning/Tip panels → Obsidian callouts
  - Expand macros → `<details>` elements
  - User mentions → People note links (when available)
  - Page links → Wikilinks
  - Emoticons
- **Image Handling**: Downloads and embeds Confluence attachments locally
- **Scheduled Sync**: Configure automatic sync intervals per target
- **Mobile Support**: Works on both desktop and mobile Obsidian

## Installation

### From Obsidian Community Plugins (Recommended)

1. Open Obsidian Settings → Community Plugins
2. Disable Safe Mode if prompted
3. Click "Browse" and search for "Confluence to Obsidian"
4. Install and enable the plugin

### Manual Installation

1. Download the latest release from the [releases page](https://github.com/mwuehr/confluence-to-obsidian/releases)
2. Extract `main.js`, `manifest.json`, and `styles.css` into your vault's `.obsidian/plugins/confluence-to-obsidian/` folder
3. Enable the plugin in Obsidian's Community Plugins settings

### From Source

```bash
git clone https://github.com/mwuehr/confluence-to-obsidian.git
cd confluence-to-obsidian
npm install
npm run build
```

Copy `main.js`, `manifest.json`, and `styles.css` to your vault's plugin folder.

## Configuration

### 1. Create an API Token

1. Go to [Atlassian API Tokens](https://id.atlassian.com/manage-profile/security/api-tokens)
2. Click "Create API token"
3. Give it a name (e.g., "Obsidian Sync") and copy the token

### 2. Configure the Plugin

1. Go to Settings → Confluence to Obsidian
2. In the **Setup** tab:
   - Enter your Confluence Cloud URL (e.g., `https://yoursite.atlassian.net`)
   - Enter your email and API token
   - Click "Test" to verify the connection

3. In the **What to sync** tab:
   - Click "Add target" to create a sync target
   - Choose type: **Space** or **Page** (with descendants)
   - Enter the space key or page URL/ID
   - Set sync interval (hours, or 0 to disable auto-sync)

4. In the **Where to sync** tab:
   - Configure destination folders for each target
   - Set the image folder for downloaded attachments

### API Scopes (for Scoped Tokens)

If using scoped API tokens with the API gateway, ensure these scopes are enabled:

- `read:space:confluence`
- `read:page:confluence`
- `read:attachment:confluence`
- `read:content-details:confluence`

## Usage

### Ribbon Icon
Click the Confluence icon in the left ribbon to sync all enabled targets.

### Command Palette
- **Sync Confluence Targets**: Sync all enabled targets
- **Sync Confluence Pages**: Sync all pages with `sync_enabled: true` in frontmatter
- **Sync Current Confluence Page**: Sync the currently open page
- **Enable Sync for Current Confluence Page**: Enable syncing for the current page
- Per-target sync commands are generated for each configured target

### Frontmatter

Synced pages include frontmatter for tracking:

```yaml
---
confluence_url: https://yoursite.atlassian.net/wiki/spaces/SPACE/pages/12345
confluence_page_id: "12345"
confluence_space_key: SPACE
confluence_page_title: Page Title
confluence_version: 5
confluence_updated: "2024-01-01T00:00:00Z"
last_synced: "2024-01-04T12:00:00Z"
---
```

## Troubleshooting

### Connection Failed

- Verify your Confluence URL includes `https://` and no trailing slash
- Ensure your API token is correct (create a new one if unsure)
- Check that your email matches your Atlassian account

### Pages Not Syncing

- Verify the space key or page URL is correct
- Check that your API token has read permissions
- Look for errors in the Obsidian Developer Console (Ctrl/Cmd + Shift + I)

### Images Not Loading

- Ensure the image folder exists and is writable
- Check that attachments are accessible in Confluence

## Development

```bash
npm install
npm run dev    # Watch mode with hot reload
npm run build  # Production build
npm run lint   # Run ESLint
```

## License

[MIT](LICENSE)

## Contributing

Contributions are welcome! Please open an issue or submit a pull request.
