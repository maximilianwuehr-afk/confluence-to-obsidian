# Changelog

All notable changes to the Confluence to Obsidian plugin will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2024-01-04

### Added
- Initial release
- Import individual Confluence pages by URL
- Sync entire Confluence spaces
- Sync page trees (page + all descendants)
- Configure multiple sync targets with different settings
- Automatic conversion of Confluence storage format to Obsidian-flavored Markdown
- Support for Confluence attachments and images
- Incremental sync with version-based change detection
- User mention resolution with People notes linking
- Scheduled syncs with configurable intervals
- Ribbon icon for quick sync access
- Support for both Confluence API v1 and v2
- Support for scoped API tokens via Atlassian API gateway
- Obsidian callout conversion for Confluence info/note/warning/tip panels
- Code block language detection and preservation
- Task list (checkbox) conversion
- Table conversion to Markdown format
- Expand macro conversion to HTML details elements
- Emoticon mapping

### Security
- API tokens are masked in the settings UI
- Credentials stored securely in Obsidian's plugin data

### Technical
- Full mobile compatibility (no Node.js dependencies)
- ESLint configuration for code quality
- TypeScript strict mode
