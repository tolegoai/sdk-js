# Changelog

All notable changes to `@tolegoai/sdk`.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.0] — 2026-04-20

### Added
- Initial release.
- `Tolego` client with six typed error classes.
- Endpoints: `extractText`, `qa`, `detectBlocks`, `routeIntent`.
- Knowledge-base namespace: `kb.ingest`, `kb.ingestCsv`, `kb.query`.
- Automatic retry on 429 / 5xx / network errors with exponential backoff
  honouring `Retry-After` headers.
- Per-request timeout via `AbortController`.
- File-input normaliser accepting `Buffer` / `Uint8Array` / `Blob` / `File` /
  `{ name, data, contentType }`.
- ESM + CJS dual output, bundled type declarations, zero runtime dependencies.
