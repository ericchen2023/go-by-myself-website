[GoByMyself](../README.md)　/　[文件中心](../docs/README.md)　/　Node Gateway

# 車端 Gateway 模擬器

這個 Node.js 服務模擬車輛如何向控制服務取得命令、回覆結果及傳送位置。它主動對外連線，只在本機提供健康檢查。目前隨附的 [SimulatorHardware](src/simulator-hardware.js) 用於測試契約，正式環境會拒絕啟動。

## 先在本機檢查

在專案根目錄、未設定車輛身分的環境中執行。若已安裝相依套件，可跳過 `npm ci`。

```sh
npm ci
npm run gateway
```

| 預設網址 | 未設定身分時的預期結果 |
| --- | --- |
| [程序狀態](http://127.0.0.1:8788/health/live) | `200` · `ok`，健康檢查服務運作中 |
| [連線就緒狀態](http://127.0.0.1:8788/health/ready) | `503` · `degraded`，尚未啟動命令輪詢 |

按 `Ctrl+C` 停止服務。[預設設定](src/config.js)使用 `local` 與 `simulator`，可用 `GATEWAY_PORT` 更換本機連接埠。

## 接入測試站前

> [!IMPORTANT]
> 設定完整的控制服務網址與單車身分後，Gateway 會主動輪詢、回報命令及傳送遙測。只想確認身分時，請先用 [Python 唯讀預檢](python_agent/README.md#唯讀連線預檢)。

1. 依[車端交接](../docs/VEHICLE_PC_AI_HANDOFF.md#5-連線測試環境)取得核准的測試身分。車端不得持有 Supabase 特權金鑰。
2. [工作程序](src/worker.js)核對通訊契約 v2、期限、車輛及路線校驗值，使用[持久化紀錄](src/command-ledger.js)避免重複執行同一個 `commandId`。
3. `DISPATCH` 在背景執行。即使一段行程需 3 至 8 分鐘，主迴圈仍可接收 `CANCEL`。`accepted`、`rejected`、`completed`、`failed` 各自代表不同事件。
4. 預設每 2 秒輪詢命令，每秒回報遙測。公開頁只使用路段及進度，原始位置留在受保護資料層。

[車端契約 v2](../docs/ROBOT_INTEGRATION_V2.md)　·　[現場盤點表](../docs/ROBOT_QUESTIONNAIRE.md)　·　[異常處理](../docs/RUNBOOKS.md)
