[GoByMyself](../README.md)　/　[文件中心](README.md)　/　車端整合

# 車端整合與通訊契約 v2

**當前範圍為模擬器及唯讀連線驗證。** 需要在車端電腦執行指令時，先讀[交接手冊](VEHICLE_PC_AI_HANDOFF.md)。實車狀態請看[驗證進度](IMPLEMENTATION_STATUS.md)。

## 三個驗收階段

| 階段 | 使用設備 | 驗收內容 |
| --- | --- | --- |
| 連線測試 | Node 模擬器 | 透過測試站完成寄件、車況更新及取件 |
| 有人監督的空載驗證 | 核准路線與實車 | 路線、定位回報、取消、斷線及故障。不得產生收件憑證、通知或已完成投遞 |
| 實車載物 | 完整置物與安全設備 | 另驗證艙門、鎖、物品感測器、保管及交還流程 |

## 契約與資料來源

車端專案必須記錄網站 `main` 的完整 commit SHA。更新時同步核對路線圖、實體對照、資料格式和測試資料，避免自行維護第二份座標或校驗值。

| 項目 | 權威檔案 |
| --- | --- |
| 校園四站 | [路線圖 v5](../contracts/route-graph.v5.json) · [實體路段與 A–D 對照](../contracts/physical-route-manifest.v1.json) |
| 花創展場 | [路線圖 v1](../contracts/route-graph.huachuang-v1.json) · [大門與側門對照](../contracts/physical-route-manifest.huachuang.v1.json) |
| 訊息格式 | [命令](../contracts/delivery-command.schema.json) · [遙測](../contracts/telemetry.schema.json) · [事件](../contracts/command-event.schema.json) · [故障](../contracts/robot-fault.schema.json) |
| 測試樣本 | [有效資料](../contracts/fixtures.json) · [拒絕案例](../contracts/invalid-fixtures.json) · [舊版 v1](../contracts/fixtures.v1.json) |

**版本要分開看。** 通訊格式使用 v2，校園路線圖使用 v5，花創路線圖使用 v1。花創的站點配對已可供網站選擇，現場示教與車端核准仍須另行完成。不可沿用校園的 A–D 對照。

## 命令與位置回報

- **執行前**　比對主版本、路線版本與校驗值、命令期限、車輛身分和允許路段。資料不符時拒絕執行。相同 `commandId` 只回覆既有結果。
- **執行中**　長時間 `DISPATCH` 在背景處理，主迴圈繼續輪詢 `CANCEL`。收到 `accepted` 只代表車端接下工作，完成或失敗要另行回報。
- **重新連線**　伺服器依車輛記錄開機識別。同一次開機的序號須遞增。接受新開機識別後，舊識別的延遲封包僅留下稽核紀錄，回傳 `TELEMETRY_OUT_OF_ORDER`，不能覆寫目前位置。

## 車端身分與權限

[robot-api](../supabase/functions/robot-api/index.ts) 使用獨立的車端身分驗證。平台 JWT 檢查在此函式關閉，由函式核對每個用戶端的權杖及車輛範圍。

| 位置 | 允許的設定 |
| --- | --- |
| Edge | `ROBOT_GBM_01_TOKEN`、`ROBOT_GBM_01_VEHICLE_ID` 與平台注入的 `SUPABASE_SECRET_KEYS` |
| 車端 | `CONTROL_PLANE_URL`、`ROBOT_CLIENT_ID`、`ROBOT_VEHICLE_ID`、限定單車的 `ROBOT_CLIENT_TOKEN`，以及日後核准的 TLS 資料 |

`SUPABASE_SECRET_KEY` 和 `SUPABASE_SERVICE_ROLE_KEY` 只供相容環境使用，不得提供給車端。第一次連線請依[唯讀預檢](VEHICLE_PC_AI_HANDOFF.md#53-唯讀連線預檢)完成身分核對。

## 連線測試順序

1. 安裝 Docker Desktop 或相容容器環境，依[資料庫測試](TESTING.md#資料庫與權限)在可重建的本機環境驗證 migration 與 pgTAP。
2. 以兩名虛構寄件人、操作員、已撤權的操作員驗證 RLS 和私人廣播。
3. 啟動 [Node 模擬器](../gateway/README.md)，確認每秒回報、10 秒逾時、60 秒離線，以及重連後的快照與版本去重。
4. 用兩個獨立瀏覽器跑完寄件和取件，確認抵達後仍等待收件人交接。
5. 測試命令逾期、重複、延遲回覆、重啟、斷線、錯誤路段及同時取消。
6. 用 `npm run test:python-agent` 驗證 [Python agent](../gateway/python_agent/README.md) 能處理同一組測試資料。

## 實車啟用條件

變更 `physical_route_legs.mapping_approved` 或 `vehicles.route_validation_enabled` 前，須有可追溯的書面核准。以下為校園空載驗證所需證據。

- [ ] [現場盤點表](ROBOT_QUESTIONNAIRE.md)已完成並簽核，A–D 對應站點和各方向允許路段均已確認。
- [ ] 核對 `.stcm` 檔案校驗值、方向、切換順序與每段路線。
- [ ] 確認 Aurora／ROS 座標系、回報頻率、重新定位逾時與斷線處置。
- [ ] 指定實體急停負責人、隨車人員、受控區域及事故聯絡窗口。
- [ ] 取得每車獨立憑證，完成 TLS、輪替與撤銷演練。

第一輪只跑單車、單段、空載。單段證據通過後再逐一測試八個方向。任何對照或校驗值不符時停止驗證，保持能力關閉。

---

[車端交接](VEHICLE_PC_AI_HANDOFF.md)　·　[現場盤點表](ROBOT_QUESTIONNAIRE.md)　·　[異常處理](RUNBOOKS.md)
