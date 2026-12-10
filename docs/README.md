# Documentation assets

This directory contains human-facing documentation assets. The PNG/GIF files are screenshots and short interaction recordings of the built demos used in the repository README and release notes; they are **not** inputs to the Skill, the validator, or the renderer.

They are grouped by example:

```text
docs/
├─ order-fulfillment/
│  ├─ demo-inspector.gif     single-click A2 → inspector + branch motion (no navigation)
│  ├─ demo-drilldown.gif     inspector button → #/A2 child diagram
│  ├─ demo-flow.gif          click flow label → whole control bundle
│  ├─ preview-context.png    A-0 context diagram
│  ├─ preview-a0.png         A0 decomposition
│  ├─ preview-a2-light.png   A2 in light theme
│  ├─ preview-inspector.png  static inspector still
│  ├─ preview-flow-label.png static flow-label still
│  └─ preview-motion.png     static full-flow still
├─ paper-structure/
│  └─ preview-a0.png         paper-structure A0
└─ import-skill-quickstart.md beginner import guide
```

The three GIFs are short, looped interactions:

- `demo-inspector.gif` — single-click `A2` and watch the inspector open while only the trunk/branches actually connected to `A2` animate. It does **not** navigate.
- `demo-drilldown.gif` — from that inspector, click **打开 A2 拆解图**; the route changes from `#/A0` to `#/A2` and the A0 sheet is replaced by the A2 child diagram.
- `demo-flow.gif` — click the **合规与风控规则** text; the whole control bundle highlights (the top boundary trunk plus branches into A1 接收订单, A2 库存分配, A5 异常处理, and A6 履约结算), while other flows and labels dim.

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
