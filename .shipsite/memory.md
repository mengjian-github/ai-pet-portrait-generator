# Site memory

<!-- site-memory/1 -->

What this site's agents (the engineer, its repairs, the designer and the maker) decided and learned, so a mistake fixed once stays fixed.
Every build, repair and design run reads it first. It is your file: edit, add or delete any line, and add sections of your own.
One line per entry: `- date · what — why: reason (from where)`.
An owner decision that relays your words reads `- date · intent — owner's words: "…" — examples, not rules: … — why: …`: your words kept verbatim, the intent in one sentence, and what you named only as an example.

## Owner decisions
_(none yet)_

## Never do
_(none yet)_

## Product decisions
_(none yet)_

## Open issues
- 2026-12-18 · 设计阶段首页绘制在本轮再次因站长 Cloudflare 浏览器不可用（cloud_browser_held）无法执行；首页草稿已通过源码自检并与契约色值、字体、冻结按钮文案一致，构建须按契约与草稿源码自行实现并实测渲染。 — why: 本轮 render_draft 返回 owner_browser_unavailable:cloud_browser_held，明示本阶段无法渲染；check_design 已通过，草稿 self_check_draft 无缺陷，但没有浏览器渲染参照。 (from run_4f335d49-048-design)
- 2026-12-17 · 本站设计阶段唯一一次首页渲染因站长 Cloudflare 浏览器不可用（owner_browser_unavailable）未能执行；首页草稿已写好并通过 self_check_draft 源码自检，但没有浏览器渲染参照。 — why: render_draft 返回 owner_browser_unavailable:cloud_browser_held，工具明示「No render can run in this stage; carry on」。后续构建/QA 不应假设存在已渲染的首页参照，需自行按契约与草稿源码实现并实测。 (from run_da1c14bc-1d0-design)

## Lessons
_(none yet)_
