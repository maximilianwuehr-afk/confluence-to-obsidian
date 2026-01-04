# Confluence to Obsidian

An Obsidian plugin that imports and syncs Confluence Cloud pages into your vault as Markdown files.

## Features

- Import individual Confluence pages by URL
- Sync entire Confluence spaces or page trees
- Configure multiple sync targets with different settings
- Automatic conversion of Confluence storage format to Obsidian-flavored Markdown
- Preserves page hierarchy in folder structure
- Support for Confluence attachments and images
- Incremental sync with change detection

## Installation

### Manual Installation

1. Download the latest release from the releases page
2. Extract the files into your vault's `.obsidian/plugins/confluence-to-obsidian/` folder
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

1. Go to Settings > Confluence to Obsidian
2. Enter your Confluence Cloud URL (e.g., `https://yoursite.atlassian.net`)
3. Create an API token at [Atlassian API Tokens](https://id.atlassian.com/manage-profile/security/api-tokens)
4. Enter your email and API token
5. Configure sync targets for spaces or pages you want to import

## Usage

- **Command Palette**: Use "Confluence: Sync All Targets" to sync all configured targets
- **Settings**: Configure individual sync targets with specific spaces, pages, or page trees
- **Ribbon Icon**: Click the Confluence icon to trigger a sync

## Sync Target Types

- **Space**: Sync all pages in a Confluence space
- **Page Tree**: Sync a page and all its descendants
- **Single Page**: Sync just one specific page

## Development

```bash
npm install
npm run dev    # Watch mode
npm run build  # Production build
```

## License

MIT
