## What changed

<!-- A short description of the problem and the change. -->

## Why

<!-- The user or contributor impact. Link an issue if one exists. -->

## Verification

- [ ] `node --test test/`
- [ ] `node test/browser-smoke.mjs` (for reader/UI changes)
- [ ] `node bin/idef0.mjs validate examples/order-fulfillment.idef0.json`
- [ ] `node bin/idef0.mjs validate examples/paper-structure.idef0.json`
- [ ] Demos rebuilt if generated output changed
- [ ] `README.md` and `README.zh-CN.md` kept in sync if user-facing docs changed

## Checklist

- [ ] No customer data, credentials, private URLs, or personal information added.
- [ ] Output remains deterministic (no timestamps, absolute paths, or random IDs).
- [ ] No runtime dependencies added without prior discussion.
- [ ] Generated HTML still escapes model text.
- [ ] Print, dark mode, and reduced-motion behavior considered.
