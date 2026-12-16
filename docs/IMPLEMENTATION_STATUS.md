# Implementation status

更新日期：2026-09-02。這份文件區分「程式已落地」、「hosted staging 已驗證」與「真車／正式營運已核准」，避免把網站上線誤稱為校園實機可用。

## 已實作與已取得的證據

| Scope | Maturity | Evidence |
|---|---|---|
| Foundation / UI | IMPLEMENTED + LIVE QA VERIFIED | Vite/Vanilla JS、checked JS、demo/production-shaped 兩種 build、Go by myself 專案標誌、responsive/a11y baseline；Step 2／3 首屏層級、四站路網、人社一館／二館短支線、行駛中路線優先、有限首頁動態與 reduced-motion 已完成桌機／390px／320px rendered review，console/page error 為 0；production shell regression test 保證不輸出 `null`，staging 不再宣稱 simulator |
| Canonical route | IMPLEMENTED | `contracts/route-graph.v5.json` 是單一資料來源；四站、version/checksum、edge 與 SVG geometry 由 CI 核對。v5 改用實測道路中心線（`routes_site/pass_spine.csv`）：四站沿單一走廊 LIBRARY–HSS2–HSS1–ADMIN，三條帶折線幾何的邊，每條示教路線對應一條邊。v4 的主幹＋分支拓撲會讓 LIBRARY→ADMIN 略過兩個人社站，車子被畫在沒走過的路段上 |
| Second site: 花創展場 | IMPLEMENTED / NOT TAUGHT / NOT YET ON HOSTED | 獨立場地 `huachuang`：`contracts/route-graph.huachuang-v1.json`，兩站（大門 `MAIN_GATE`、側門 `SIDE_GATE`）、一條繞展場的邊，兩段路線大門→側門、側門→大門（車端 leg `HC_MAIN_SIDE`／`HC_SIDE_MAIN`，未簽核）。每個場地各一張 active graph（`route_graph_one_active_per_site`），兩張圖之間沒有任何邊或站點配對，跨場地下單由 DB 拒絕。寄件第一步在有兩個以上可服務場地時顯示場地選擇；demo 只提供校園。車上還沒有花創的 `.stcm` 與 plan |
| Exhibition demo | IMPLEMENTED + HOSTED | Zero-secret、fake clock、八步 sender/recipient、robot 離線仍可展示；Vercel `main` 保持 demo artifact |
| Hosted staging control plane | HOSTED | Supabase `go-by-myself-staging`（project ref `aiuajbflpwdzkaeeocab`，Tokyo）已套用30個immutable migrations（2026-11-06補上第29、30筆），hosted pgTAP最近一次完整執行為93項（在第28–30筆之前）；v5 route active、4個visible stops、0個approved physical legs。repository同為30個migrations／131個pgTAP（RLS 28＋route integration 103） |
| Hosted staging frontend | HOSTED + CONFIG READY | Vercel `staging` branch固定網址：<https://go-by-myself-website-git-staging-hsuanisgay.vercel.app>；branch-scoped public config指向staging Supabase並已啟用Google CTA，`main`與其他Preview不取得staging設定 |
| Auth boundary | HOSTED CONFIG READY / LIVE E2E PENDING | 前端已移除`hd`提示與email登入fallback；Google External app已發布，Supabase provider與auth migration已啟用；trusted RPC要求Google identity與`email_verified=true`。首次登入、再次登入與session resume仍需一般Google帳號live E2E |
| Robot contract v2 | IMPLEMENTED + UNIT VERIFIED | Command/telemetry/event JSON Schema、正反 fixtures、checksum/leg/expiry/state 驗證；v1 只保留 legacy fixture |
| Route jobs | IMPLEMENTED + DB VERIFIED | Route job/legs、多段狀態、30 分鐘起跑期限、未 accepted 過期回復、terminal reservation release 已由 hosted pgTAP 驗證 |
| Taught-route safety | IMPLEMENTED + HOSTED | UI只提供車端已示教且可服務的站點配對；車輛目前位置可獨立於delivery projection保存；route command使用實際示教leg ID。三項均已在hosted staging |
| Telemetry ingest | HOSTED HTTP VERIFIED | 單一 transactional RPC、server received time、boot/sequence ordering、last-known-good 與 safe projection；hosted v2 idle telemetry 回 202 並更新 online/current，錯 schema 回 422 |
| Private Realtime | DB AUTH VERIFIED / WIRE PENDING | `delivery:{id}` 與 `route-validation:{id}` topic policies、10s/60s reconciliation 已由 pgTAP 驗證；真實 authenticated WebSocket reconnect/resync 仍待 synthetic account E2E |
| Node simulator gateway | IMPLEMENTED + UNIT VERIFIED | DISPATCH 背景執行、CANCEL 可並行、durable dedup、telemetry v2、production simulator fail closed |
| Jetson Python agent | CONTRACT HARNESS | 新增不取command、不接hardware的read-only連線預檢；既有outbound poller、背景command executor、durable ledger、CANCEL並行、v2 fixtures；Aurora/ROS hardware adapter尚未實作 |
| Operator route validation | IMPLEMENTED UI / CAPABILITY OFF | 四站 dynamic map、state/SLAM/connectivity/leg/lateral/voltage、folded diagnostics、安全停止要求；`routeValidationEnabled=false`，無 PII、無 delivery completion |
| Edge Functions | HOSTED HTTP VERIFIED | `delivery-intent`（platform JWT）、`pickup`（public credential flow）、`robot-api`（per-client constant-time token）均 ACTIVE；GBM-01交接token已於2026-08-31輪替，read-only state preflight 200且scope一致；錯 token 401、跨車 403、pickup generic 404、CORS exact-origin 204 |
| Repository governance | ENABLED | `main` 與 `staging` 都要求 PR、strict `quality/browser/database/edge-contract` checks、linear history 與 conversation resolution；enforce admins，禁止 force-push 與 deletion |
| Vercel deployment protection | ENABLED + AUTOMATION BYPASS VERIFIED | Standard Protection維持開啟；CI／E2E專用bypass只存GitHub Actions secret，header對staging health實測通過，不提供給browser bundle或車端 |
| Tests | IMPLEMENTED BASELINE | 126 Vitest、26 Playwright/axe（另3個依環境或project刻意skip）、10 Python unittest、5 Deno runtime tests、repository／GitHub database baseline 131個pgTAP、hosted staging baseline 93個pgTAP（第28–30筆之前）；normal-motion專案另外驗證首頁動態只跑一次、兩條人社支線存在、車輛沿SVG路線移動、方向流光有限次且不使用`transition: all`；另有contract/build/boundary/bundle、protected staging health與production shell E2E |

## 尚未取得的驗證證據

- Hosted Realtime真實WebSocket、sender/recipient不同browser contexts與reconnect/version dedup尚未完成；目前不能宣稱完整integration-ready staging GO。
- Public Google OAuth的程式、Google client、External發布、Supabase provider、hosted migration與staging branch flag已完成；尚缺一般Google帳號的首次註冊／再次登入／session resume live E2E。
- 投遞用SMS/email notification provider、provider receipt、正式support owner、privacy/legal review尚未完成；這與已設定的Auth登入信SMTP是兩套不同服務。
- A／B／C／D 到四個公開站點的正式 mapping 全部是 `unapproved`，`route_validation_enabled=false`；server 會拒絕建立真車 route job。
- Python agent只有read-only連線預檢與dry-run adapter；沒有Aurora S map switch、ROS1 taught-route replay、真實telemetry或client certificate rotation。
- 沒有置物艙、門鎖、item sensor、QR scanner 或 remote emergency stop，因此真實投遞維持 NO-GO。
- Operator workspace 不是完整營運 console；custody、door、incident assignment 與 alert owner 仍待後續 phase。
- Repository 目前為 public；secret 值只存在 Supabase encrypted secrets 與車端安全交付管道，不得寫入 GitHub 或文件。

## Phase gate

| Phase | Current result |
|---|---|
| Exhibition Demo | SOFTWARE + HOSTED GO CANDIDATE；仍需成果展設備現場 smoke |
| Production-shaped staging | HOSTED CONTROL-PLANE READY / FULL E2E PENDING；DB、RLS、Edge、Vercel、robot HTTP與public Google OAuth hosted設定已完成，Google帳號live journey、Realtime與multi-context E2E未完成 |
| Supervised route validation | NO-GO；mapping、hardware adapter、現場 owner、實體 e-stop、client TLS 與八方向 drill 未完成 |
| Full physical delivery | NO-GO；compartment/door/sensor/custody 缺失 |
| Limited Production Pilot | NO-GO；校方、privacy、provider、incident 與 physical evidence 未完成 |
