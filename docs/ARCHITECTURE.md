[GoByMyself](../README.md)　/　[文件中心](README.md)　/　系統架構

# 系統架構與設計決策

兩個版本從同一套畫面開始。展示版在分頁內模擬事件，連線版由伺服器驗證操作、保存進度，並接收車端回報。建置時選定版本。

```mermaid
flowchart TB
    UI["共用介面與狀態機"]
    UI -->|展示版| Demo["模擬帳號與時鐘"]
    Demo --> Tab["分頁儲存空間"]
    UI -->|連線版| App["Supabase 用戶端"]
    App -->|寄件與取件| Edge["delivery-intent / pickup"]
    Edge --> DB["PostgreSQL 狀態與紀錄"]
    DB -->|授權後的狀態更新| App
    Vehicle["車端 Gateway"] -->|輪詢與回報| API["robot-api"]
    API --> DB
    classDef core fill:#04392d,color:#ffffff,stroke:#147859
    classDef local fill:#e3f054,color:#04392d,stroke:#788727
    classDef hosted fill:#e4f3eb,color:#04392d,stroke:#147859
    classDef robot fill:#ffeadf,color:#592616,stroke:#cb573b
    class UI,DB core
    class Demo,Tab local
    class App,Edge hosted
    class Vehicle,API robot
```

[網站原始碼](../src/)　·　[資料庫版本](../supabase/migrations/)　·　[Edge Functions](../supabase/functions/)　·　[通訊契約](../contracts/)

## ADR-001　共用核心，建置時隔離資料來源

[建置設定](../vite.config.js)讀取 `VITE_APP_MODE`，用 `#runtime-adapter` 和 `#mode-presentation` 選擇對應實作。兩版共用 [domain](../src/domain/)、[map](../src/map/) 與 [app](../src/app/)。

| 模式 | 資料來源 | 隔離規則 |
| --- | --- | --- |
| [demo](../src/demo/adapter.js) | 合成身分、可重現的模擬時鐘、`sessionStorage` | 車端離線時仍可展示，不呼叫連線版 API |
| [production](../src/production/adapter.js) | Google 登入、Supabase、即時更新 | 禁止引入展示情境、展示碼與模擬器 |

[依賴檢查](../scripts/check-boundaries.mjs)檢查匯入關係，[建置檢查](../scripts/check-bundles.mjs)檢查成品。`?site=huachuang` 只指定偏好的場地，不能改變模式或授權。

## ADR-002　由伺服器決定下一個狀態

寄件人按下「呼叫車輛」時，瀏覽器送出操作意圖、當前版本與去重識別碼。以下是結構範例，識別碼皆為虛構。

```json
{
  "schemaVersion": 1,
  "intent": "REQUEST_DISPATCH",
  "expectedVersion": 12,
  "idempotencyKey": "14222c66-3356-410b-a0e1-8090ad6c502f",
  "deliveryId": "632db1ce-4829-4cb8-bc43-aaac7f0ce18f"
}
```

[delivery-intent](../supabase/functions/delivery-intent/index.ts) 將派車意圖交給 `public.execute_delivery_intent`。資料庫在同一筆交易檢查寄件人、版本、前置條件、車輛預約與重複請求，並寫入歷程、待送事件及稽核紀錄。瀏覽器不能指定目標狀態或直接增刪改投遞資料。

## ADR-003　區分命令回覆與實際交接

| 收到的訊號 | 可以確認的事 |
| --- | --- |
| 命令 `accepted` | Gateway 接受命令，尚待硬體回報結果 |
| 命令 `completed` 或可信感測證據 | 對應動作已完成，例如開艙。其他動作仍須各自確認 |
| `arrived_dropoff`、`awaiting_recipient`、`picked_up` | 維持第 7 步，等待取件或保管交接完成 |
| `CUSTODY_CONFIRMED` | [投遞狀態機](../src/domain/state-machine.js)進入 `completed`，顯示第 8 步 |

車輛離線、資料逾時和偏離路線各自記在連線或事件狀態，不覆寫投遞進度。通知服務接受請求也不能證明收件人已收到物品。

## ADR-004　以資料庫快照校正即時畫面

1. 先取回授權範圍內的狀態快照，再訂閱私人頻道 `delivery:{id}` 或 `route-validation:{id}`。
2. 寄件頁只接收必要的狀態、版本、路段進度、連線品質與可信的時間估計。投遞版本或位置版本更新時才採用新資料。
3. 重新訂閱成功後再抓快照。進行中的投遞每 15 秒另行核對，避免漏掉最後一筆廣播而停在舊畫面。
4. 收到位置後滿 10 秒沒有更新，保留最後可信位置並標記逾時。滿 60 秒標為離線。偏離路線時隱藏未驗證位置。

## ADR-005　一次性取件憑證

[發碼端](../supabase/functions/delivery-intent/index.ts)從 32 個字元中隨機選出 8 碼，排除容易混淆的 `0`、`O`、`1`、`I`。原碼只在發行時回傳，45 分鐘後失效，重發會讓舊碼失效。

- Edge 以 HMAC-SHA-256 和有版本的伺服器密鑰計算摘要。資料庫與日誌不得保存原碼。
- [取件端](../supabase/functions/pickup/index.ts)將兌換、可恢復的嘗試紀錄及適用的開艙命令放在同一筆交易。公開錯誤訊息不得洩漏哪個欄位正確。
- QR 的設計規格為 256 位元隨機值，功能預設關閉。固定展示碼只存在展示流程。

## ADR-006　路線工作與車端契約 v2

`route_jobs` 表示路線工作，`route_job_legs` 記錄每一段行程。`to_pickup` 與 `to_dropoff` 可連回投遞。`validation` 與 `return` 則可獨立執行。第一階段實車驗證只允許空載 `validation`，不建立取件憑證、通知或完成的投遞。

| 場地 | 路線資料 | 設計依據 |
| --- | --- | --- |
| 校園 | [四站 v5](../contracts/route-graph.v5.json) | 依實測道路中心線 `routes_site/pass_spine.csv` 建立三段折線。舊版主幹與分支會讓圖資中心至行政大樓的路徑略過兩個人社站 |
| 花創展場 | [兩站 v1](../contracts/route-graph.huachuang-v1.json) | 大門與側門共用同一條雙向折線。展場插畫只供辨識，兩個場地不能跨圖下單 |

`DISPATCH` 用 `target.kind` 和 `target.id` 指定工作，綁定實際路段、公開起訖站、路線版本和 SHA-256 校驗值。Gateway 在背景執行長任務，持續輪詢以接收 `CANCEL`。取消命令不綁定可能已變動的車況字串，避免狀態競爭擋住停止要求。

車端回報 `segmentId + progress`，伺服器記錄 `receivedAt`。公開地圖以 SVG 路徑長度定位，不接收原始 SLAM 座標。電池校正前只保留電壓，百分比為 `null`。

## ADR-007　實車驗證的權限邊界

操作員工作區顯示校園四站的空載驗證狀態。A–D、原始定位、偏移量及電壓只供受保護的診斷使用。實體站點對照、各段可用路徑或車輛能力未經簽核時，伺服器以 `PHYSICAL_CAPABILITY_DISABLED` 或 `PHYSICAL_MAPPING_UNAPPROVED` 拒絕執行。

---

[地圖與動態規範](../DESIGN.md)　·　[車端整合](ROBOT_INTEGRATION_V2.md)　·　[測試指南](TESTING.md)
