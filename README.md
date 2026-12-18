# GoByMyself · 自走車定點投遞

從網站叫車，到開鎖取件。GoByMyself 讓寄件人在固定站點之間投遞物品，收件人到站後憑一次性取件碼開艙。

<p>
  <a href="https://go-by-myself-website.vercel.app/#overview"><img width="49%" src="docs/assets/overview-banner.webp" alt="播放專題介紹，3 分 58 秒。校園自走車，從網站到車端"></a>
  <a href="https://go-by-myself-website.vercel.app/?site=huachuang#film"><img width="49%" src="docs/assets/film-banner.webp" alt="播放流程展示，1 分 25 秒。花創展場，從大門寄件到側門取件"></a>
</p>

**[專題介紹 · 03:58](https://go-by-myself-website.vercel.app/#overview)**　網站如何派車？自走車怎麼認路？跟著一份公文，了解雲端、車端與電子鎖如何協作。 [繁中字幕](public/media/overview.vtt)

**[流程展示 · 01:25](https://go-by-myself-website.vercel.app/?site=huachuang#film)**　在花創展場選站叫車、放入文件，沿展場左側送到側門，再憑碼取件。 [繁中字幕](public/media/huachuang.vtt)

校園與花創展場的自走車物品投遞學生專題。專案採 shared-core dual-adapter：展示模式與 production-shaped 模式共用狀態機、驗證、路線圖與 UI projection，但在建置時隔離認證、儲存、通知、telemetry 與 robot adapters。

> 這是學生專題，不是校方官方服務。未完成校方、隱私、營運與實體安全核准前，production 能力維持關閉。

## 快速開始

需求：Node.js 24 LTS、npm 10+。目前程式也允許 Node 22 進行本機開發；CI 固定使用 Node 24。

```powershell
npm ci
npm run doctor
npm run demo
```

開啟 <http://127.0.0.1:4173>。展示模式不需要 Supabase、OAuth、SMS、email 或自走車憑證，也不會呼叫 production API。

### 花創展場與校園

- 開啟 <http://localhost:4173/?site=huachuang> 可直接預覽花創大門與側門。首頁可切換場地、反向預覽及重播。實際放件和收件站點在寄件流程內選擇。
- 展示模式可模擬兩個場地的完整流程。進入展示後選擇同一場地的兩站，確認投遞、叫車及放件。送達後打開收件人頁，輸入 `DEMO 4826` 完成模擬取件。
- 連線版沿用 `VITE_APP_MODE=production` 的建置流程和既有 Google 登入、Supabase 連線。可選站點來自 `get_serviceable_stop_pairs`。網址的 `site` 只指定偏好場地，無法啟用路線或實車功能。
- 校園與花創各有獨立的路線圖。花創的展場插畫只供辨識，實際行駛示意依據 `contracts/route-graph.huachuang-v1.json` 和車端回報。現場示教、實車核准和安全程序仍須另外完成。

## Hosted staging

- Frontend：<https://go-by-myself-website-git-staging-hsuanisgay.vercel.app>
- Supabase project ref：`aiuajbflpwdzkaeeocab`（Tokyo）
- Maturity：hosted control-plane ready；不是 supervised robot 或 production GO。
- Google OAuth 已改為接受任何經 Google 驗證 Email 的帳號；首次登入即建立專題帳號。Staging 的 Google client、Supabase provider、32 筆 migration 與 branch-scoped Vercel capability flag 均已完成；hosted 與 repository 的 migration 已一致，包含實際 leg ID、移除學校網域判斷、取消收尾、花創場地與收件開艙指令修正。仍需以一般 Google 帳號完成首次登入／再次登入／session resume 的 live E2E，才能升級成熟度。
- `GBM-01`只允許scoped robot API；token不在repository或文件。A–D mapping與physical route validation維持disabled。

`main`與`staging`均為protected branch，禁止force-push/deletion並要求`quality`、`browser`、`database`、`edge-contract` checks。部署、rollback與剩餘驗證請見[Deployment](docs/DEPLOYMENT.md)及[Implementation status](docs/IMPLEMENTATION_STATUS.md)。

## 主要指令

- `npm run demo`：啟動 deterministic 展示模式。
- `npm run build:demo`／`npm run build:production`：建立隔離的兩種 artifact。
- `npm run check`：lint、checked JavaScript、unit、Python agent、contract、文件連結、build、boundary 與 bundle 檢查。
- `npm run test:e2e`：執行 Chromium desktop/mobile E2E 與 accessibility baseline。
- `npm run smoke:staging`：以 `STAGING_BASE_URL` 檢查 hosted health；受 Vercel 保護時由 `VERCEL_AUTOMATION_BYPASS_SECRET` 自動加入官方 bypass header。
- `npm run test:e2e:staging`：對 production-shaped staging 執行 health 與前端 shell E2E，不啟動本機 demo server。
- `npm run test:python-agent`：以可用的 `python3`／`python` 執行車端 contract／restart／CANCEL harness。
- `npm run env:init`／`npm run env:check`：建立與檢查本機環境設定。
- `npm run local:up`／`local:reset`／`local:down`：Supabase CLI local stack。
- `npm run gateway`：啟動 robot gateway simulator health server。

## 安全邊界

- 瀏覽器只送出 intent、`expectedVersion` 與 `idempotencyKey`，不送 target status。
- Demo build 只匯入 `src/demo/`；production build 只匯入 `src/production/`。
- Robot gateway 使用 scoped identity 呼叫 trusted endpoints，不持有 Supabase secret key。
- `arrived_dropoff`、command `accepted`、notification `accepted` 都不等於完成。
- 一次性 credential 的 raw value 不進資料庫、log 或 production bundle。

## 目錄

```text
src/                 shared domain、UI、map 與 mode adapters
contracts/           versioned JSON Schema 與 fixtures
gateway/             outbound robot gateway skeleton/simulator
supabase/             migrations、RLS、RPC、seed 與 Edge Functions
tests/                unit、contract、Playwright、a11y
docs/                 architecture、operations、privacy 與 launch gates
scripts/              doctor、environment、boundary、bundle checks
```

## 技術文件

- [完整文件索引](docs/README.md)：依接手、架構、測試、部署與現場營運分類的入口。
- [目前完成度與未啟用能力](docs/IMPLEMENTATION_STATUS.md)
- [車端電腦 AI 技術交接](docs/VEHICLE_PC_AI_HANDOFF.md)：Jetson／ROS 現場盤點、staging provisioning、hardware adapter、真車 GO／NO-GO 與可直接交給下一位 AI 的提示。
- [Robot integration v2 runbook](docs/ROBOT_INTEGRATION_V2.md)
- [Robot integration questionnaire](docs/ROBOT_QUESTIONNAIRE.md)
- [Operational runbooks](docs/RUNBOOKS.md)
