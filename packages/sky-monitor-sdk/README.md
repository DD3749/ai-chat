# @interview/sky-monitor-sdk

Plugin-based browser monitoring SDK used by AI Chat.

## Capabilities

- Error, unhandled rejection, Fetch/XHR, performance and SPA route plugins.
- AI stream metrics including response time, TTFT, TTLB, stalls, bytes and chunks.
- Batched transport with exponential backoff, online retry and page-hide Beacon fallback.
- IndexedDB offline queue with event-id deduplication on the report server.
- ESM, CommonJS and declaration outputs built by `tsup`.

## Local development

```bash
npm run build -w @interview/sky-monitor-sdk
```

The root workspace consumes this package by package name. Source ownership lives entirely in this
directory; the application no longer re-exports an implementation from `src/monitor-sdk`.
