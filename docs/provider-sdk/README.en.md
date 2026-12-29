# YeongduMusic Provider SDK Developer Guide

`@yeongdumusic/provider-sdk` (`v1.0.0`, API Level `1`) is the official SDK for extending YeongduMusic with custom music sources without rebuilding or reinstalling the host application.

## Supported Module Types

| Type | Format | iOS | Android | Notes |
| --- | --- | --- | --- | --- |
| `declarative` | JSON (`provider.json` / `.ydmodule`) | Dynamic install supported | Dynamic install supported | Pure data mapping, workflows, pagination |
| `javascript` | JS (`.ydmodule`) | Restricted (App Review 2.5.2) | Supported when isolated engine is bundled | Never runs on main Hermes runtime |
| `external-adapter` | REST v1 (`/ydmodule/v1/*`) | Dynamic connect supported | Dynamic connect supported | Self-hosted Node/Docker/NAS adapter |

## CLI Quick Start

```bash
node packages/provider-sdk/bin/ydmodule.cjs init json my-provider
node packages/provider-sdk/bin/ydmodule.cjs validate my-provider
node packages/provider-sdk/bin/ydmodule.cjs test my-provider
node packages/provider-sdk/bin/ydmodule.cjs build my-provider
node packages/provider-sdk/bin/ydmodule.cjs pack my-provider
```

## Security Model

- Zero `eval` / `new Function` in the app runtime.
- Strict `.ydmodule` ZIP validation: max archive 2 MB, entry 1 MB, total uncompressed 4 MB, 32 entries, 20x compression ratio, blocks path traversal, absolute paths, symlinks, and executable extensions.
- Host-enforced HTTP client: host allowlist, explicit local-network/HTTP opt-in, manual redirect re-validation, cross-origin credential stripping, timeout, concurrency, request budget, and response size caps.
- Per-instance isolated KV storage (100 keys / 256 KB) and `SecureStore` secret isolation.
- Permission diffs require explicit user re-approval on module update.

## Platform Notes

- iOS disables dynamic JavaScript execution to comply with App Review Guideline 2.5.2; use `declarative` JSON modules or `external-adapter` servers.
- Android enables dynamic JavaScript execution only when a verified native isolated engine (supporting isolation, hard interruption, and memory limits) is bundled.
- See the full Korean guide at [README.md](./README.md) and runnable examples under `examples/modules/`.
