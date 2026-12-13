# IDEF0 concepts

IDEF0 is a function-modeling method derived from SADT (Structured Analysis and Design Technique) and standardized in the United States as FIPS PUB 183 in 1993. It describes **what a system or enterprise does** — its functions, the information and resources those functions need, and the results they produce — rather than the implementation structure that performs them.

A model is a hierarchy of diagrams. The top page is a **context diagram** with a single activity; each activity can be decomposed into a **child diagram** whose boundary arrows are the parent activity's arrows. The hierarchy is what makes an IDEF0 model both readable at a glance and detailed where it matters.

## Purpose and viewpoint

Two statements frame every model:

- **Purpose** — why the model exists (for example “agree the scope of order fulfilment” or “explain where inventory is locked”).
- **Viewpoint** — whose perspective it takes (operations, system architecture, finance, compliance).

They are not decoration: they decide what is inside the model and what is environment. The same business can produce different valid IDEF0 models under different viewpoints. Record both in `meta.purpose` and `meta.viewpoint` and keep the model consistent with them.

## Activities

An activity (also called a function or box) is a named transformation. It is written as a **verb phrase**:

- good: 接收订单, 校验库存, 承运发运, 结算费用
- poor: 订单系统, 仓库, 库存数据, 流程

Poor names usually mean the author is modeling a system, a place, or a data object. Those belong on the arrows or as mechanisms. An activity may carry a short `note` for scope or method; the note is not a second label.

IDEF0 guidance keeps a diagram to roughly **three to six activities**. Fewer is often too coarse to be useful; more makes the arrow network unreadable and usually means a level is missing.

## ICOM arrows

Every box has four fixed sides. Arrows are called ICOMs after the four roles:

| Role | Side | Means | Typical examples |
|---|---|---|---|
| **I**nput | left | what the activity consumes or transforms | 客户订单, 支付结果, 原始数据, 待发包裹 |
| **C**ontrol | top | rules and constraints on how it is done | 履约策略, 服务等级协议, 合规规则, 价格表 |
| **O**utput | right | what the activity produces | 有效订单, 分配结果, 已交付订单, 报告 |
| **M**echanism | bottom | who or what performs the activity | OMS 系统, 仓储团队, 承运商, 工具 |

The distinction between input and control is the one authors most often blur:

- An input is **consumed, transformed, or moved** by the activity. If it disappears into the result, it is an input.
- A control is **read but not consumed**. It constrains the activity and normally also constrains several activities at once. If it is a rule, policy, standard, schedule, or decision criterion, it is a control.

Mechanisms are **resources**, not data: a system, team, role, facility, or tool. “库存快照” is normally an input; “WMS” is a mechanism.

Each arrow has a label. Label the thing that travels, not the action. A boundary arrow is an arrow that crosses the diagram frame; an internal arrow connects two boxes on the same sheet.

## Arrow shapes

- **Boundary arrow** — enters from or exits to the diagram frame. On a child diagram it must correspond to an arrow on the parent box.
- **Internal arrow** — an output of one box feeding an input, control, or mechanism of another box on the same sheet.
- **Branch (fork)** — one output feeds several destinations. In IDEF0 the arrow is drawn once and branches; this renderer draws one trunk from the source or boundary port, runs a bus, then branches to each destination with a single label.
- **Join (merge)** — several outputs feed the same input/control/mechanism. At a boundary output this renderer merges the sources into one arrow; several internal sources enter the destination port as separate arrows.
- **Feedback** — a later activity's output returns to an earlier activity. Feedback is normal and should be modeled explicitly, not implied by proximity.
- **Tunnel arrow** — an arrow deliberately suppressed on a parent or child diagram. This renderer does not draw tunnels; keep every arrow continuous and use a note to explain a deliberate omission.

Arrows are always orthogonal, labels sit near the line, and the arrowhead points at the consuming side. In this renderer: blue = input, amber = control, green = output, violet = mechanism.

## Decomposition and node numbering

The hierarchy has its own numbering scheme:

- The **context diagram** is node **A-0** and contains exactly one box, **A0**.
- The decomposition of A0 is diagram **A0**; its boxes are **A1, A2, … A6**.
- The decomposition of A1 is diagram **A1**; its boxes are **A11, A12, …**.
- In general, a box's child diagram has the box's number as its node number, and its child boxes append an index.

So “A11” means “the first activity inside A1”, and the diagram labelled A11 is the decomposition of that activity. The diagram labelled A1 is the decomposition of A1, not A1 itself. This renderer uses the node number as the in-page route (`#/A0`, `#/A1`, `#/A11`), with the context at `#/A-0`; with `--split`, the same nodes become `A0.html`, `A1.html`, `A11.html` and the context is `index.html`.

A child diagram is not a free-standing picture. Its **boundary arrows are exactly the parent box's arrows**:

- the same input, control, output, and mechanism arrows appear on the frame;
- each continues into the child activity that consumes or produces it;
- an arrow may branch inside the child to several boxes;
- an arrow that is genuinely irrelevant at the child level is a tunnel, not a silent deletion.

This renderer enforces role continuity: a control on the parent box cannot become an input on the child diagram without an error. If the role really changes, add a separate port on the parent and model both arrows.

Every parent boundary arrow should be carried into the child. A missing one produces a `boundary-unused` warning, because the parent and child would then tell different stories.

## The diagram sheet

A standard IDEF0 page carries:

- a **frame** with a double border;
- a **full-width header strip** with used-at, author, project, date, revision, notes, reader, status, and context;
- a **full-width footer strip** with node, title, and page number;
- the **node badge** (A-0, A0, A1, …);
- the activity boxes with their node numbers in the lower-right corner;
- ICOM arrows and labels;
- optionally a node tree and author/reader notes.

This renderer adds a breadcrumb, a hierarchy drawer, and a details panel for the digital page while keeping the printed sheet recognizable.

## Reading a model

Start at A-0 and ask: what is the boundary of this system? Then open A0 and follow the main output chain from left to right. At each box ask:

1. What does it consume? (input)
2. What constrains it? (control)
3. What does it produce? (output)
4. Who or what performs it? (mechanism)
5. Which output is missing a consumer, and which input has no producer?

Then descend only into the boxes whose internals matter. A good model reads as a chain of transformations at every level; a weak one is a list of departments.

## Modeling procedure

1. **State purpose and viewpoint.** One sentence each.
2. **Draft activities.** Verb phrases at the level the reader needs; 3–6 per diagram.
3. **Assign ICOM.** For each box, decide input/control/output/mechanism; then check the distinction between input and control.
4. **Connect arrows.** Outputs to inputs/controls/mechanisms; boundary arrows from the context; branches, joins, and feedbacks explicitly.
5. **Decompose selectively.** Only activities whose internals matter. Keep every parent arrow continuous.
6. **Review for consistency and balance.** Does every output have a destination? Does every input have a source? Is any box really a mechanism? Do two boxes share a name?
7. **Read it back.** Follow the main path and each branch/feedback at the intended reading size.

## Common modeling errors

- **Noun boxes** — “仓库”“OMS”“订单” as activities. They are mechanisms or arrows.
- **Input/control confusion** — a policy listed as an input, or an order listed as a control.
- **Mechanism as data** — a system listed as an input, or a data set listed as a mechanism.
- **Orphan arrows** — outputs with no consumer, inputs with no producer, boundary arrows that never reach a box.
- **Role drift between levels** — a control becomes an input without being modeled as two arrows.
- **Too many boxes** — seven or more boxes make the arrow network unreadable; add a level instead.
- **Reused activity names** — two boxes with the same label usually mean one is the child of the other.
- **Missing feedback** — rework, rejection, and exception paths are part of the function model, not an implementation detail.
- **Numbering by hand** — numbers come from position in the hierarchy; labels should not embed them.

## How this renderer realizes IDEF0

- One diagram = a diagonal cascade of 3–6 activities, from the top-left to the bottom-right.
- Forward flows run left-to-right above the activity they leave; feedback flows run right-to-left below it. This matches the upper-right / lower-left direction of a classic IDEF0 sheet.
- The cell gap between diagonal boxes gives adjacent flows a clean vertical lane; controls enter from the top and mechanisms from the bottom.
- Control bundles get a dedicated top band, mechanism bundles a bottom band. Each bundle has its own horizontal row and a trunk source spread across the band near its target region; the label sits immediately beside its source, not in a far column or behind a long leader, and no target-arrow hint is added. Rows are at least one text line apart, and different flows do not share a vertical lane when their y ranges overlap. High-density sheets grow the canvas rather than crossing text with lines.
- A full-width header strip and footer strip frame the activity area with metadata, status, node, title, and number.
- The default palette is light paper with pastel activity boxes and role-colored arrows; the node numbers, ICOM colours, legend, and page naming follow the conventions above.
- All levels are embedded in one HTML and routed by `#/node`; `--split` writes one file per level for workflows that require it.
- Selecting an activity enters activity focus: the activity, its ICOM flows, and their labels stay lit while unrelated content recedes; only the branch that actually feeds or leaves the activity animates. Clicking a flow label switches to flow focus.
- Decomposed activities carry a **＋** badge. In the browser, single click shows details; double-click, Enter, or right-click opens the child level in the same HTML; Shift+right-click opens the action menu.
- `WORKING` / `DRAFT` / `RECOMMENDED` / `PUBLICATION` follow the FIPS 183 review lifecycle. The reader shows a read-only status rail and history; advancing status is an audited CLI operation.
- `validate` reports structural errors and modeling warnings (including a density budget and a mechanism-role audit); `build` writes only after every level renders and every `#/node` route resolves.

## References

- FIPS PUB 183, *Integration Definition for Function Modeling (IDEF0)*, 1993. Diagramming conventions and node numbering are summarized in the archived excerpt: [IDEF0 Diagramming Conventions](https://archive.org/download/DTIC_ADA329179/DTIC_ADA329179_text.pdf).
- Oregon State University, *IDEF0 Standard* slides: [Diagram features, box numbers, node numbers, tunnel arrows](https://classes.engr.oregonstate.edu/mime/fall2017/ie545-001/Slides/01-3b%20&%2002-3a%20IDEF0.pdf).
- SchemaTex IDEF0 notes: [ICOM boundary arrows and tunnelled arrows](https://github.com/schematex/schematex/blob/8f2365057a110ca9a769df5ebd7fd59aeb891db4/website/content/docs/idef0.mdx).
