# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.1.0] - 2026-08-24

### Security

- `MCP_API_KEY` / `auth.apiKey` is the expected server secret only. Callers must send `meta.apiKey` or `Authorization`; the env var is never treated as a client credential.
- Auth and forbidden failures now set `result.code` (`UNAUTHORIZED` / `FORBIDDEN`) so hosts can distinguish them from tool errors.
- `auth.required` without a configured key fails closed instead of authenticating as anonymous.

### Changed

- Documented the auth contract in the README Auth + RBAC example.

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
