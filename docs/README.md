# Documentation assets

This directory contains human-facing documentation assets. The PNG files are screenshots of the built demos used in the repository README and release notes; they are **not** inputs to the Skill, the validator, or the renderer.

They are grouped by example:

```text
docs/
├─ order-fulfillment/
│  ├─ preview-context.png     A-0 context diagram
│  ├─ preview-a0.png          A0 decomposition
│  ├─ preview-a2-light.png    A2 in light theme
│  ├─ preview-inspector.png   activity inspector
│  ├─ preview-flow-label.png  whole-flow highlight
│  └─ preview-motion.png      continuous flow mode
├─ paper-structure/
│  └─ preview-a0.png          paper-structure A0
└─ import-skill-quickstart.md beginner import guide
```

## Why not put them next to the models?

- `examples/*.idef0.json` are **source models**. Screenshots are documentation output, not model input.
- `demo/*` is **generated output** and can be rebuilt. Mixing curated screenshots into a generated directory makes it unclear which files the build owns.
- Grouping screenshots under `docs/<example>/` keeps the association without turning the source or build directories into documentation folders.

## Regenerating screenshots

Build the matching demo first:

```bash
node bin/idef0.mjs build examples/order-fulfillment.idef0.json --out demo/order-fulfillment
node bin/idef0.mjs build examples/paper-structure.idef0.json --out demo/paper-structure
```

Then open the relevant route in a browser and capture a screenshot:

```text
demo/order-fulfillment/index.html#/A-0
demo/order-fulfillment/index.html#/A0
demo/order-fulfillment/index.html#/A2
demo/paper-structure/index.html#/A0
```

The committed screenshots were captured at 1440×900 with the reader chrome visible. The `docs/` directory is intentionally excluded from the Skill zip; it is repository documentation, not runtime payload.
