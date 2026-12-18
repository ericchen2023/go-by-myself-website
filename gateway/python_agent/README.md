[GoByMyself](../../README.md)　/　[文件中心](../../docs/README.md)　/　[Gateway](../README.md)　/　Python

# Jetson Python agent

這個目錄提供車端契約 v2 的測試工具。只支援 `dry-run`，沒有 Aurora S、ROS 1 硬體控制、實際遙測傳送或健康檢查服務。正式環境會拒絕啟動。

| 目的 | 入口 | 是否讀取命令 |
| --- | --- | --- |
| 本機驗證契約 | [測試程式](test_contract.py) | 否，使用測試資料 |
| 確認單車身分 | [connection_check.py](connection_check.py) | 否，只讀取本車狀態 |
| 模擬命令與回報 | [agent.py](agent.py) | 是，會向測試站寫入事件 |

## 本機契約測試

使用 Python 3.10 以上，在網站專案根目錄執行。車端專案須記錄所用網站契約的完整 commit SHA。

```sh
npm run test:python-agent
```

## 唯讀連線預檢

1. 依[車端交接的連線步驟](../../docs/VEHICLE_PC_AI_HANDOFF.md#53-唯讀連線預檢)準備環境。[範例檔](vehicle.env.example)只列公開設定。`ROBOT_CLIENT_TOKEN` 由負責人輪替並透過安全管道交付，不寫入範例或 Git。
2. 在 Linux／Jetson 的專案根目錄執行下方指令。Windows 可用 `python` 取代 `python3`。
3. 核對 `ok`、`authenticated`、`vehicleScopeMatched` 均為 `true`。車況為空或離線時仍可能通過身分檢查。若身分不符，停止並核對設定。

```sh
python3 gateway/python_agent/connection_check.py
```

## 需要模擬命令時

唯讀驗證成功後，依[模擬命令與回報](../../docs/VEHICLE_PC_AI_HANDOFF.md#54-模擬命令與回報)執行。Agent 啟動時會再檢查單車身分。長時間 `DISPATCH` 在背景處理，主迴圈仍可接收 `CANCEL`。命令接受與最終事件都先寫入持久化紀錄，再回報控制服務。

實車整合還需要示教路線重播、定位與切換地圖、遙測 v2、實體急停程序及[現場簽核](../../docs/ROBOT_INTEGRATION_V2.md#實車啟用條件)。保留模擬器與硬體實作的區隔。
