[GoByMyself](../README.md)　/　[文件中心](README.md)　/　驗證進度

# 驗證進度與上線條件

**2026-12-18 核對** · [公開展示](https://go-by-myself-website.vercel.app/) · [連線測試](https://go-by-myself-website-git-staging-hsuanisgay.vercel.app/)

公開展示可走完寄件和取件。連線測試站已部署新版介面，已驗證服務健康狀態與登入前畫面。**實車移動、載物投遞與正式營運均未核准。**

## 各階段能做什麼

**公開展示可體驗。** 成果展前請用現場設備跑一次[完整流程](DEMO.md)。

**連線測試局部通過。** 還要驗證 Google 實際登入、Realtime 斷線重連，並用兩個瀏覽器分別操作寄件與取件。

以下三個階段均為 **NO-GO**。

| 階段 | 尚缺的驗收 |
| --- | --- |
| 空載測試 | 站點對照、車端硬體介面、用戶端憑證、現場監督、實體急停及八個校園方向的逐段驗證 |
| 實車載物 | 置物艙、門鎖、物品感測器、保管與異常交還證據 |
| 正式試行 | 校方、隱私與營運核准，通知服務、事件通報與實車驗收 |

## 這次版本的證據

| 環境 | 核對版本 | 驗證範圍 |
| --- | --- | --- |
| `main` · 公開展示 | [08c072a · PR #78](https://github.com/ericchen2023/go-by-myself-website/pull/78) | 花創桌機、校園手機版皆完成模擬寄件、取件與返回寄件進度 |
| `staging` · 連線測試 | [e7e32fa · PR #79](https://github.com/ericchen2023/go-by-myself-website/pull/79) | 同一套前端。保留 Vercel 存取保護、Google 登入和獨立 Supabase 設定 |
| Supabase 測試資料庫 | `go-by-myself-staging` | 唯讀核對站點配對與 migration 紀錄，未送出派車指令 |

### 自動化檢查

以下數字對應[這次的 main CI](https://github.com/ericchen2023/go-by-myself-website/actions/runs/50321242348)與[連線站驗證](https://github.com/ericchen2023/go-by-myself-website/actions/runs/50321503675)。重跑方式見[測試指南](TESTING.md)。

| 工作 | 結果 | 涵蓋範圍 |
| --- | --- | --- |
| [quality](https://github.com/ericchen2023/go-by-myself-website/actions/runs/50321242348/job/155224412998) | Vitest 154 項、Python 14 項通過 | 型別、契約、車端預檢、文件、建置、依賴隔離與檔案大小 |
| [browser](https://github.com/ericchen2023/go-by-myself-website/actions/runs/50321242348/job/155224413033) | 41 項通過，3 項依測試設定略過 | Chromium、手機版面、鍵盤、axe、雙場地地圖與動態 |
| [database](https://github.com/ericchen2023/go-by-myself-website/actions/runs/50321242348/job/155224412917) | pgTAP 139 項通過 | CI 從空資料庫重建，含 RLS 28 項與路線整合 111 項 |
| [edge-contract](https://github.com/ericchen2023/go-by-myself-website/actions/runs/50321242348/job/155224412473) | Deno 8 項通過 | 三個 Edge Functions 型別、環境設定與車端契約 |
| [Staging verification](https://github.com/ericchen2023/go-by-myself-website/actions/runs/50321503675) | 健康檢查及 2 項瀏覽器測試通過 | 受保護站點的健康狀態、品牌、登入入口與展示隔離 |

這次 gzip 結果為展示版 JS 33.8 KiB、連線版 JS 89.7 KiB，兩者 CSS 均為 14.1 KiB。各版本上限為 JS 150 KiB、CSS 30 KiB。

### 分支和資料庫版本

- `main` 與已部署的 Supabase 測試資料庫各有 **32 筆** migration。`staging` 分支有 **31 筆**，少了[收件人開艙指令修正](../supabase/migrations/20261217000000_recipient_open_command_matches_the_contract.sql)。比較分支或重建環境時請分開核對。
- 測試站資料庫最近留存的完整 pgTAP 紀錄為 **93 項**，執行於第 28 筆 migration 之前。仍需補跑目前版本。上表的 139 項僅適用於 CI 資料庫。
- 2026-11-06 已在測試資料庫套用實際路段 ID、移除學校網域限制、車輛未回應時的取消收尾。後續加入花創場地及收件開艙修正。

## 路線與實車權限

`get_serviceable_stop_pairs` 回傳的是**可選的起訖配對**。它不會驗證現場示教時間或核准實車移動。

| 場地 | 網站讀取結果 | 車端狀態 |
| --- | --- | --- |
| [校園四站](../contracts/route-graph.v5.json) | 8 組有方向的配對 | [A–D 對照](../contracts/physical-route-manifest.v1.json)仍未核准，空載路線驗證關閉 |
| [花創展場](../contracts/route-graph.huachuang-v1.json) | 大門、側門雙向共 2 組 | `HC_MAIN_SIDE`、`HC_SIDE_MAIN` 的 `taught_at` 仍空白，[實體對照](../contracts/physical-route-manifest.huachuang.v1.json)未核准 |

兩個場地使用獨立路線圖，資料庫拒絕跨場地投遞。車輛可以獨立保存目前位置。路線工作使用實際路段 ID，建立工作仍受車輛能力與實體對照檢查限制。

## 已驗證的功能與限制

| 範圍 | 已有證據 | 還缺什麼 |
| --- | --- | --- |
| 介面 | 雙行與橫式字標、四輪車、兩場地、行駛追蹤、減少動態。已有桌機、390 px 與 320 px 檢查 | 真機觸控、讀屏和實際縮放驗收 |
| 身分 | Google External 與 Supabase provider 已設定。資料庫要求 Google 身分和 `email_verified=true`，允許跨網域，已核對匿名拒絕及登入授權 | 一般帳號首次登入、再次登入與工作階段恢復 |
| 即時更新 | 已驗證私人頻道權限、版本比對與逾時邏輯 | 真實登入後的 WebSocket、重連同步及不同分頁間的收件流程 |
| 路線工作 | 已驗證多段工作、30 分鐘起跑期限、未接受即過期的復原及終態釋放車輛 | 受監督的實車回報和安全演練 |
| 遙測 | 伺服器記錄收件時間，依開機識別與序號處理延遲資料，保留最後可信位置 | 真車定位、地圖切換與路線重播 |
| 車端 | v2 規格及正反例、Node 模擬器、Python 唯讀預檢與 dry-run，支援背景執行、取消和持久化去重 | Aurora／ROS 介面、實際遙測、用戶端憑證及輪替 |
| 操作員 | 校園四站驗證介面提供車況、連線、定位、路段、偏移、電壓與要求安全停止 | `routeValidationEnabled=false`。尚缺保管、艙門、事件指派、警報負責人及現場程序 |
| 通知 | 展示版可模擬通知，Supabase Auth 保留既有 SMTP 設定 | 投遞用簡訊或 Email 服務、送達回執、支援窗口及隱私審查 |

### 先前的連線測試紀錄

2026-08-31 的測試使用限定單車權限的 `GBM-01`。交接憑證已輪替，以下只記錄結果。2026-09-01 完成 Google 登入設定。

| 介面 | 當時觀察到的回應 |
| --- | --- |
| `robot-api` | 輪替後讀取本車狀態 `200`，身分不符 `401`，跨車 `403` |
| 遙測 v2 | 合法閒置回報 `202`，更新為 `idle / online`。錯誤版本 `422` |
| `pickup` | 指定來源的跨域預檢 `204`，不存在的公開編號取得通用 `404` |
| `delivery-intent` | 缺少登入權杖時由平台拒絕，回傳 `401` |

---

[重跑驗證](TESTING.md)　·　[部署與回復](DEPLOYMENT.md)　·　[實車核准條件](ROBOT_INTEGRATION_V2.md#實車啟用條件)
