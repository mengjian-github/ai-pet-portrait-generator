# Site memory

<!-- site-memory/1 -->

What this site's agents (the engineer, its repairs, the designer and the maker) decided and learned, so a mistake fixed once stays fixed.
Every build, repair and design run reads it first. It is your file: edit, add or delete any line, and add sections of your own.
One line per entry: `- date · what — why: reason (from where)`.
An owner decision that relays your words reads `- date · intent — owner's words: "…" — examples, not rules: … — why: …`: your words kept verbatim, the intent in one sentence, and what you named only as an example.

## Owner decisions
- 2026-12-25 · Keep the existing handleShipsiteAuth, handleShipsiteRelay and /api/pay/webhook handlers unchanged, and never change pricing on this site. — owner's words: "Keep the existing handleShipsiteAuth, handleShipsiteRelay and /api/pay/webhook handlers unchanged; never change pricing." — why: The operator wants the billing additions made without disturbing the existing auth, relay and webhook handlers or the site's prices. [seen 2×] (from owner)
- 2026-12-25 · Keep this site's pages and pricing unchanged while mounting the rev-4 Google sign-in bridge, Stripe relay and the /api/pay/webhook handler. — owner's words: "Do not change pages or pricing." — examples, not rules: pages; pricing — why: The operator wants the payment and auth wiring fixed without disturbing the existing page layout or pricing. (from owner)
- 2026-12-25 · Mount the shared Google sign-in bridge and Stripe relay modules into worker.mjs on this site's current code as given, without adding pages or altering pricing. — owner's words: "Mount the platform unified Google sign-in bridge and verified Stripe relay modules in worker.mjs on the current code (exact provided files), sharing the site fulfillment logic; never create pages or change pricing." — examples, not rules: never create pages; change pricing — why: The operator wants the site upgraded in place with the platform's proven auth and payment modules while keeping its page set and prices untouched. (from owner)
- 2026-12-18 · 仅应用所附样式，首页居中突出上传，并修复图标、说明和页头对齐；选图后呈现预览与完整编辑选项，窄屏先显示画布，同时保留最新可选登录、匿名编辑与本地导出，不修改交互逻辑、数据、支付或文案，并等待人工验收。 — owner's words: "仅应用所附样式，首页居中突出上传，修复图标、说明和页头对齐。选图后呈现预览与完整编辑选项，窄屏先显示画布。保留最新可选登录、匿名编辑与本地导出，不修改交互逻辑、数据、支付或文案，等待人工验收。" — why: 这是针对 AI Pet Portrait Generator 当前样式与布局的具体改动要求。 (from owner)

## Never do
_(none yet)_

## Product decisions
_(none yet)_

## Open issues
- 2026-12-25 · Relay probe on owner-payments-f85d35b0.xjtumj.workers.dev returns pre-auth 403 (empty body) for this site's signed probe (/stripe/probe/prj_539ab9ce-b0b?host=aipetportraitgenerator.net): unsigned, bad-signature and corre — why: Task requires a 204 + X-Shipsite-Relay-Host probe before any payment writes (secrets, catalog); run 2026-12-25 stopped here with zero writes made. (from run_ee75165a-f24)
- 2026-12-25 · QA keeps finding: site-outcome:checkout-manage-missing: the site sells a subscription and its pricing page offers no way to manage or cancel it, on the page or in its menus (a control marked data-shipsite-billing-portal  — why: it blocked 2 QA rounds; fix its cause, and check an earlier fix did not bring it back [seen 2×] (from run_bc3c87f4-49a-infra-qa)
- 2026-12-25 · QA keeps finding: commerce:site-payment-button: disabled checkout control(s): studio, pack-10, pack-25, pack-60. Check /api/pay/plan, sign-in readiness and exact approved tier IDs. Repair the active worker checkout sessi — why: it blocked 2 QA rounds; fix its cause, and check an earlier fix did not bring it back [seen 2×] (from run_bc3c87f4-49a-infra-qa)
- 2026-12-25 · QA keeps finding: site-outcome:payment-webhook: POST /api/pay/webhook answered 405; the site sells, and its Worker takes the provider's webhook there (verify the signature with the endpoint's signing secret (STRIPE_WEBHO — why: it blocked 3 QA rounds; fix its cause, and check an earlier fix did not bring it back [seen 3×] (from run_6b78df61-790-infra-qa)
- 2026-12-24 · QA keeps finding: commerce:google-sign-in: Sign in with Google did not reach Google (at https://aipetportraitgenerator-net-preview.xjtumj.workers.dev/) — why: it blocked 2 QA rounds; fix its cause, and check an earlier fix did not bring it back [seen 2×] (from run_e1ddfc7a-870-infra-qa)
- 2026-12-24 · QA keeps finding: semantic:backend:visitor-link:/api/pay/checkout?plan=keepsake-pass:the link "Buy the Keepsake Pass" to /api/pay/checkout?plan=keepsake-pass on /pricing/ answers HTTP 404 text/html: an error page in plac — why: it blocked 3 QA rounds; fix its cause, and check an earlier fix did not bring it back [seen 3×] (from run_eb51befe-ae1-infra-qa)
- 2026-12-18 · 设计阶段首页绘制在本轮再次因站长 Cloudflare 浏览器不可用（cloud_browser_held）无法执行；首页草稿已通过源码自检并与契约色值、字体、冻结按钮文案一致，构建须按契约与草稿源码自行实现并实测渲染。 — why: 本轮 render_draft 返回 owner_browser_unavailable:cloud_browser_held，明示本阶段无法渲染；check_design 已通过，草稿 self_check_draft 无缺陷，但没有浏览器渲染参照。 (from run_4f335d49-048-design)
- 2026-12-17 · 本站设计阶段唯一一次首页渲染因站长 Cloudflare 浏览器不可用（owner_browser_unavailable）未能执行；首页草稿已写好并通过 self_check_draft 源码自检，但没有浏览器渲染参照。 — why: render_draft 返回 owner_browser_unavailable:cloud_browser_held，工具明示「No render can run in this stage; carry on」。后续构建/QA 不应假设存在已渲染的首页参照，需自行按契约与草稿源码实现并实测。 (from run_da1c14bc-1d0-design)

## Lessons
- 2026-12-29 · The build check's platform floor `search_density` needs each page's primary keyword phrase at 1-3% of body prose (phrase words / prose words), and it fails every build check until it passes; it is not in the plan files. — why: run_build_check refused to run on 2026-12-29 over /pet-photo-tips-for-portraits/ "how to take a pet photo for a portrait" at 0.253% (one use in ~3,160 prose words); four new sentences using the phrase in separate sections brought it to ~1.2% and the floor clea (from run_d9f45ddc-7f6)
- 2026-12-23 · 控件描边统一使用 --control-edge: #6B8276，在纯白 #FFFFFF、浅苔绿井底 #EBF2EE 与鼠尾草首屏色场 #D8E5DC 上均超过 WCAG 1.4.11 的 3:1 非文字对比度；首页草稿与样式中不使用 1px 分隔线、中圆点元信息串或覆盖布局套件宽高的规则。 — why: 上一轮设计复核实测发现 #7C9387 在 #EBF2EE 上对比度为 2.74:1 略低于 3:1，调整为 #6B8276 后三种表面分别达到 4.14:1、3.66:1 与 3.14:1，并消除模板分隔线与布局覆写隐患。 (from run_6535aed9-a07-design)
- 2026-12-21 · 本站视觉系统采用软工作室鼠尾草首屏色场 #D8E5DC、深松墨文字 #1A2B22、纯白工作台 #FFFFFF、浅苔绿井底 #EBF2EE 与深工作室翠绿强调色 #1F5C44，配 Lora + Work Sans 字体对与代码绘制的档案卡纸分屏快门；首页样片使用项目资产 /images/sample-dog.jpg（Orlando Allo via Pexels）置于工具下方样片区而非工具上方。 — why: check_design 全项通过（零发现、零提示）且 self_check_draft 零缺陷；本轮 render_draft 仍因 cloud_browser_held 无法渲染，构建阶段须严格按契约与已精修的首页草稿源码实现并在构建端实测渲染、对比度与导出像素。 (from run_b88f3e6a-ee6-design)
