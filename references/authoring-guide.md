# Authoring guide: natural language → IDEF0 model

This guide is the working recipe behind the Skill. Use it when the user describes a system, a process, or a capability and wants an IDEF0 model, and when a first draft needs repair.

## 0. Start from the request, not from a blank page

Extract four things before writing JSON:

1. **Subject** — what the user is modeling (a business process, an operating capability, a service, a plant).
2. **Boundary** — where it starts and ends; what is environment. “从客户下单到订单交付与结算” is a boundary. “电商平台” is not.
3. **Purpose** — why the diagram exists: scope agreement, training, gap analysis, system design input.
4. **Viewpoint** — operations, system architecture, finance, compliance, or a named role.

If the user did not provide them, infer purpose/viewpoint from the request and state the inference in the final note. Do not block on questions that the description already answers.

## 1. Name the context activity

The A0 box is the whole subject at the chosen boundary, as a verb phrase:

- “订单履约管理”, “费用报销处理”, “设备巡检管理”, “客户投诉处理”.

Context ICOM is the outside world:

- Inputs: what enters from the environment.
- Controls: rules the environment imposes.
- Outputs: what the environment receives.
- Mechanisms: resources the environment provides.

A useful test: if an arrow can be removed by changing a policy, it is probably a control; if it is consumed, it is an input.

## 2. Discover activities

Mine the description for **verbs of transformation**:

- “接收/登记/录入” → intake activities;
- “校验/审核/审批/匹配” → validation or decision activities;
- “分配/计算/生成/转换” → processing activities;
- “执行/发送/交付/发布” → delivery activities;
- “处理异常/退回/补偿” → exception activities;
- “结算/归档/报告” → closing activities.

Then normalize:

- 3–6 activities for A0. If the user listed 9 verbs, group them: intake (receive + validate), processing (allocate + reserve), delivery (pick + ship), closing (settle + report).
- Use one verb phrase per box; keep detail in `note`.
- Avoid boxes that are systems, teams, data, or states.
- Do not create both “接收订单” and “订单接收”; choose one.

If the request names departments (“仓储部”, “财务部”), do not turn them into boxes. Ask what each department **does** and use that verb; the department becomes a mechanism.

## 3. Assign ICOM per activity

Use this worksheet for each box:

| Question | Role | Example |
|---|---|---|
| What does it consume or transform? | Input | 客户订单, 支付结果, 待发包裹 |
| What rules decide how it is done? | Control | 履约策略, SLA, 合规规则, 价格表 |
| What does it produce? | Output | 有效订单, 分配结果, 已交付订单 |
| Who or what performs it? | Mechanism | OMS, WMS, 运营团队, 承运商 |

Language cues in Chinese:

- “根据/按照/依据/符合/满足/按…规则” → **control**.
- “使用/通过/由…执行/借助/在…系统中” → **mechanism**.
- “接收/读取/获取/导入/收到” → **input**.
- “产生/输出/生成/交付/回传/形成” → **output**.

Every box should normally have one arrow of each kind. A box with only an output is usually incomplete; a box with only an input is usually a step, not a function. When a role is genuinely absent, leave it out and explain in `note`; the validator will warn once.

## 4. Draw the flow

1. **Boundary in.** For each context input/control/mechanism, connect `.<port>` to the activity that first uses it.
2. **Chain.** Connect each output to the next activity's input (or control/mechanism if that is its role).
3. **Boundary out.** Connect the producing activity's output to `.<output>`.
4. **Branches.** One output used by several activities → several flows from the same port.
5. **Joins.** Several producers feeding the same port → several flows into it.
6. **Feedback.** Rework, rejection, exception handling, and re-planning are explicit flows back to an earlier activity.
7. **Continuity.** Every context port must appear at least once. If it does not, either the model is incomplete or the port should be removed from the parent.

A first draft often has one missing input or output per box. Run `validate` and fix `port-unconnected` and `boundary-unused` warnings; they are the cheapest way to find holes.

## 5. Decompose selectively

Decompose an activity when:

- the user explicitly asks to see its internals;
- it hides a decision, a loop, or a hand-off that matters;
- it is the main risk or cost driver.

Do not decompose every box to the same depth. Two to four levels are usually enough. Each child diagram:

- has 3–6 activities;
- uses **only** its parent's boundary ports;
- keeps the parent's ICOM roles;
- connects every parent port;
- adds internal flows for the child chain.

A child diagram is not a second A0. Its scope is the parent box; anything outside that box is not on the sheet.

## 6. Worked example (condensed)

Request: “画一个订单履约的 IDEF0，从接单到发货结算，能点开看库存分配和拣货。”

1. Boundary: 客户订单 → 已交付订单 + 结算单. Purpose: scope + ICOM review. Viewpoint: 履约运营与系统架构.
2. A0 activities: 接收订单、库存分配、拣货包装、承运发运、异常处理、履约结算.
3. Context:
   - I: 客户订单、支付结果
   - C: 履约策略、SLA、合规与风控规则
   - O: 已交付订单、履约结算单、履约分析报告
   - M: OMS、WMS、TMS、履约运营团队
4. Main chain: 有效订单 → 分配结果 → 待发包裹 → 运单信息 → 结算单. Boundary outputs from 承运发运 and 履约结算.
5. Feedback: 异常处理的“调整指令”回到库存分配与拣货包装. Branch: 缺货清单 from 库存分配 to 异常处理.
6. Decompose 库存分配 into 校验库存、选择履约仓、锁定库存、处理库存缺口. Decompose 拣货包装 and 承运发运 similarly. Leave 异常处理 and 履约结算 as leaves in this pass.
7. Build; open the single HTML at A0; check that every parent control (履约策略, SLA, 合规规则) reaches a child box, and that the feedback is visible below the row.

The full model is [`examples/order-fulfillment.idef0.json`](../examples/order-fulfillment.idef0.json); its built pages are in `demo/order-fulfillment/`.

## 7. Checklist before building

- [ ] Purpose and viewpoint are one sentence each.
- [ ] A0 has 3–6 verb-phrase activities.
- [ ] Every activity has input/control/output/mechanism, or a stated reason.
- [ ] Every context port appears on A0.
- [ ] Every output has a consumer or leaves the boundary.
- [ ] Every input/control/mechanism has a producer.
- [ ] Feedback loops are explicit.
- [ ] A control/input/mechanism used by several activities is one boundary arrow with branches, not one separate line per box.
- [ ] An output used by several activities branches once; several sources into a boundary output merge into one arrow.
- [ ] Parent and child boundary ports match, in role and label.
- [ ] No duplicate port ids inside one box.
- [ ] Every decomposition has 3–6 activities.
- [ ] Labels are stable and do not embed node numbers.
- [ ] No invented policy, threshold, date, or org name.
- [ ] The sheet is under the density budget (≤36 flows, ≤30 boundary flows); otherwise split an activity into a child diagram.
- [ ] Control/mechanism channel order is correct; labels sit at their source and no label is crossed by a foreign line.
- [ ] Status is advanced only through `idef0 status` with real `--by`/`--note`; no invented approver or date.

## 8. Prompt template for the user's request

When the request is long or ambiguous, use this internal template (do not paste it into the answer):

```
Subject:
Boundary (starts / ends):
Purpose:
Viewpoint:
Activities (3–6): verb → verb → verb
For each activity:
  I (consumed):
  C (rules):
  O (produced):
  M (resources):
Flows:
  boundary in:
  chain:
  branches/joins:
  feedback:
Decompose (only if asked/relevant): activity → 3–6 children
```

## 9. Repair loop

1. Run `validate model.json --json`.
2. Fix `severity: "error"` first; each diagnostic includes a `fix` sentence and a JSON path.
3. Re-run until errors are zero.
4. Read warnings: `boundary-unused`, `port-unconnected`, and `activity-port-empty` usually indicate a missing arrow, not a formatting problem. `diagram-density` means the sheet is over budget; split it. `mechanism-role-audit` means a mechanism label is really feedback or a conclusion.
5. Run `build`. If a build fails on routes, the model declared a decomposition whose level could not be produced; check that every `activities[].decomposition` has at least one activity.
6. Open the single `index.html` and follow the reading path. Do not claim the diagram reads well without looking at it. Check activity focus, that channel labels sit at their source, and the status panel.
7. When the user reports a layout or label problem, change the JSON (shorter labels, fewer activities, different boundary port), rebuild, and re-check. Do not hand-edit generated SVG/HTML.
8. Status advances are a separate audited command (`idef0 status --set … --by … --note …`); never patch `meta.status` directly.

## 10. What not to do

- Do not write HTML by hand. The generator owns the single-file HTML; the JSON is the source of truth.
- Do not create one model per level. One JSON contains the whole hierarchy.
- Do not add a `decomposition` just to show a list of steps; if the parent is a leaf, leave it a leaf.
- Do not rename an activity id to change its label; ids are flow references.
- Do not delete an arrow to silence a warning unless the arrow is genuinely wrong.
- Do not use IDEF0 for service topology, sequence diagrams, or data schemas; use a tool dedicated to those notations instead.
