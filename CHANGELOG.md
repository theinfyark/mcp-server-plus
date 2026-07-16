# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.1] - 2026-07-16

### Changed

- Improved npm keywords for better discoverability

## [1.0.0] - 2026-07-15

### Added
- MCP Server Toolkit for building Model Context Protocol servers quickly
- Tool / prompt / resource registration with ergonomic `server.tool(name, def)` API
- Authentication, authorization (roles/scopes), middleware pipeline
- Logging + metrics snapshots
- Stdio start + streaming via official MCP SDK transport
- CLI scaffolder (`mcp-server-plus init`)
- In-process testing helpers (`mcp-server-plus/testing`)
