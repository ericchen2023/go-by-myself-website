[GoByMyself](../README.md)　/　[文件中心](README.md)　/　測試指南

# 測試與驗收

改文件可先執行 `npm run docs:check`。準備交付時，跑完本機檢查與瀏覽器測試，再查看 [GitHub CI](../.github/workflows/ci.yml) 的四項結果。各環境的最近一次實測數字見[驗證進度](IMPLEMENTATION_STATUS.md)。

## 本機快速檢查

建議使用 Node.js 24 LTS、npm 10 以上、Python 3.10 以上和 Git。專案接受 Node.js 22 至 24。CI 使用 Node.js 24 與 Python 3.10。

```sh
npm ci
npm run doctor
npm run check
```

`check` 會執行 ESLint、TypeScript 型別檢查、Vitest、Python 單元測試、契約與文件檢查，接著建置展示版、連線版和 Vercel 版本，最後檢查依賴隔離與 gzip 大小。瀏覽器、資料庫和 Deno 另有獨立工作。

| 只想驗證某一層 | 在專案根目錄執行 |
| --- | --- |
| 本機文件連結、車端交接的校園版本及校驗值 | `npm run docs:check` |
| 共用狀態機、資料驗證與介面邏輯 | `npm run test:unit` |
| JSON Schema、正反測試資料與路線 | `npm run contract:fixtures` |
| Python 預檢、車端契約、重啟與取消 | `npm run test:python-agent` |
| 展示及連線版建置 | `npm run build:demo`、`npm run build:production` |
| 匯入隔離、建置成品大小 | 建置兩版後依序執行 `npm run boundary:check`、`npm run bundle:check` |

Windows 會先尋找 `python`，Linux 會先尋找 `python3`。若有多個版本，可將環境變數 `PYTHON` 指向正確的執行檔。車端預檢應拒絕缺少車輛 ID 的回應，把未授權轉成 `ROBOT_IDENTITY_INVALID`，且不在輸出暴露權杖、授權標頭、原始位置或錯誤堆疊。

## 瀏覽器與無障礙

```sh
npx playwright install chromium
npm run test:e2e
```

| 檢查 | 應看到的結果 |
| --- | --- |
| [展示流程](../tests/e2e/demo-happy-path.spec.js) | 寄件、放件、抵達、取件到交接完成。抵達時仍留在第 7 步 |
| [校園幾何](../tests/e2e/map-geometry.spec.js)與[花創展場](../tests/e2e/huachuang.spec.js) | 校園四站、三段主路及兩條人社短支線。花創兩站雙向、場地不混用 |
| [動態](../tests/e2e/motion.spec.js) | 正常動態下首頁播放一次，車輛沿 SVG 行駛，流光有限次。減少動態時直接顯示位置，避免 `transition: all` |
| [版面](../tests/e2e/ux-flow.spec.js)與[無障礙](../tests/e2e/accessibility.spec.js) | 鍵盤可選站，窄螢幕無橫向溢出，640 px／320 px 等效重排可用 |
| [動態無障礙](../tests/e2e/dynamic-accessibility.spec.js) | 使用 axe 檢查寄件與取件的狀態變化 |

只重跑一般展示流程用 `npm run smoke:demo`。`npm run test:a11y` 只執行靜態無障礙檔，完整驗收仍需 `npm run test:e2e`。

**人工驗收**　用 NVDA 或 VoiceOver 走一次寄件和取件，檢查實際 200% 與 400% 縮放、大字、觸控、虛擬鍵盤、橫向及低高度畫面。效能需在目標裝置和網路觀察第 75 百分位的 Web Vitals。

<details>
<summary>2026-09-02 的本機效能紀錄</summary>

當時展示版 JS／CSS gzip 為 27.5／8.2 KiB，連線版為 83.6／8.2 KiB。Microsoft Edge 第一次冷啟動的 LCP 曾達 3.7 秒，後三次為 1.296、1.416、0.932 秒。這組結果只供同環境回歸比較。

</details>

## 資料庫與權限

> [!WARNING]
> `db:reset` 和 `local:reset` 都會重建本機資料庫並清除現有資料。先確認使用可丟棄的本機環境。以下指令需要可執行 Supabase CLI 的容器環境。

```sh
npm run local:up
npm run db:reset
npm run db:test
npm run local:down
```

- 從空資料庫套用全部 migration，再執行 [pgTAP](../supabase/tests/database/)。即使測試失敗也要停止本機服務。
- 用兩個不同的測試寄件人、匿名身分、操作員、已撤權的操作員及限定單車的端點分別驗證允許和拒絕。`service_role` 可略過 RLS，無法用來證明一般使用者的權限。
- 涵蓋匿名 RPC、Google 身分、私人頻道、外鍵索引、站點配對、跨場地拒絕、預約釋放、開艙、無艙門交接、終態查詢與車輛獨立位置。
- 重送舊開機識別、倒退序號、逾期命令和延遲回覆時，確認現況不會倒退。驗證偏離、逾時、最後可信位置以及實車能力關閉的行為。

## Edge Functions

CI 的 `edge-contract` 工作以 Deno 檢查三個函式和共用測試。這一步不需要 Supabase 金鑰。

```sh
deno check supabase/functions/delivery-intent/index.ts supabase/functions/pickup/index.ts supabase/functions/robot-api/index.ts
deno test supabase/functions/_shared/supabase-env_test.ts supabase/functions/robot-api/contract_test.ts
```

[錯誤回報測試](../tests/unit/edge-error-surfacing.test.js)要求登入後的投遞操作保留伺服器回傳的 `error.code` 與 `requestId`。傳輸失敗、非 JSON、缺少代碼或缺少 `retryable` 時才使用備援錯誤。公開取件頁對外統一顯示通用訊息，避免透露取件資訊是否正確。

## 線上環境

| 目標 | 執行方式 | 通過代表什麼 |
| --- | --- | --- |
| 公開展示 | 將 `PRODUCTION_BASE_URL` 設為公開展示網址，執行 `npm run smoke:production` | `/health.json` 回應正常。另依[展示指南](DEMO.md)驗證實際操作 |
| 受保護的連線測試 | 手動執行 [Staging verification](../.github/workflows/staging-verification.yml) | `npm run smoke:staging` 與 `npm run test:e2e:staging` 檢查健康狀態、登入前畫面、品牌及展示隔離 |

本機重跑連線測試須安全注入 `STAGING_BASE_URL` 與 `VERCEL_AUTOMATION_BYPASS_SECRET`。請依[部署手冊](DEPLOYMENT.md)管理權限。測試不會啟動展示伺服器，也不執行真實登入、派車或取件。

### 連線版尚需人工驗收

- [ ] 一般 Google 帳號首次登入、再次登入及恢復工作階段。切換帳號後看不到前一人的資料。
- [ ] 兩個獨立瀏覽器分別操作寄件與取件，以模擬器完成全程。
- [ ] 登入後訂閱私人頻道，斷線重連後對照快照並驗證版本去重。
- [ ] 確認測試資料庫版本，再補跑該版本的完整 pgTAP。

## 實車驗收

自動化測試通過後仍須符合[實車啟用條件](ROBOT_INTEGRATION_V2.md#實車啟用條件)。第一輪只在有人監督下空載測試，涵蓋單段、八方向、斷線、延遲回覆、重複與逾期命令、偏離及取消。置物艙和保管程序另行核准後，才驗證惰性載荷、艙門失敗、返程與交還。

---

[驗證進度](IMPLEMENTATION_STATUS.md)　·　[部署與回復](DEPLOYMENT.md)　·　[異常處理](RUNBOOKS.md)
