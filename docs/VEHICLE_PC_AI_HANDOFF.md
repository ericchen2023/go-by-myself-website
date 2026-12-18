[GoByMyself](../README.md)　/　[文件中心](README.md)　/　車端交接

# 車端電腦與 AI 技術交接

適用於接手 Jetson、工控機、Aurora S 或 ROS 1 的工程師與 AI 助理。請從受保護的 [main](https://github.com/ericchen2023/go-by-myself-website/tree/main) 接手。版本紀錄見[驗證進度](IMPLEMENTATION_STATUS.md)與[契約 v2 整合歷程](https://github.com/ericchen2023/go-by-myself-website/pull/1)。

> [!WARNING]
> **目前僅開放唯讀預檢與受控模擬。** 第一次連線使用 `connection_check.py`。`agent.py` 會讀取命令和回傳事件。未通過第 8 節全部條件前，保持 `capabilityEnabled` 與 `route_validation_enabled` 關閉。

| 目前的任務 | 依序閱讀 |
| --- | --- |
| 第一次接手 | [安全邊界](#2-不可跨越的安全邊界) → [建立基線](#3-建立車端測試基線) → [唯讀盤點](#4-車端唯讀盤點) |
| 確認測試站連線 | [身分設定](#5-連線測試環境) → [唯讀預檢](#53-唯讀連線預檢) → [模擬命令](#54-模擬命令與回報) |
| 準備實車評估 | [硬體介面](#6-aurora-與-ros-硬體介面) → [校園站點對照](#7-核准校園站點對照) → [空載驗證](#8-有人監督的空載驗證) |
| 查契約或交接 | [通訊契約](#9-車端通訊契約-v2) · [檔案索引](#10-關鍵檔案) · [交付清單](#11-下一位-ai-的交付清單) · [AI 起始提示](#12-可直接交給另一台電腦-ai-的起始提示) |

## 1. 接手時先掌握的結論

第一輪只做環境盤點、契約測試和身分預檢。實車測試另需核准，第一階段限單車、單段、空載、受控區域，現場人員持有實體急停裝置。驗證路線不建立收件人、通知或已完成投遞。

| 項目 | 現況 | 負責單位 |
| --- | --- | --- |
| 網站與公開地圖 | 校園四站及花創兩站，依 `segmentId + progress` 呈現位置 | 網站團隊 |
| 通訊契約 v2 | 命令、事件、遙測、測試資料、版本及校驗值檢查已建立 | 網站專案維護規格 |
| 測試站 | 已部署路線工作、預約、命令回覆、遙測與三個 Edge Functions | 網站與 Supabase 負責人 |
| 模擬工具 | Node 可回報 v2 遙測並接收取消。Python 支援唯讀預檢、背景輪詢、持久化紀錄與 dry-run | 網站及車端團隊 |
| 實車硬體 | 缺少實際遙測、SLAM 地圖切換與示教路線重播 | 車端團隊 |
| TLS | 已有 HTTPS 伺服器驗證，尚缺用戶端憑證、雙向 TLS 及輪替 | 車端及測試站負責人 |
| 路段對照 | 校園 A–D 及花創兩站均未核准，實體對照值為 `null` | 車端、場地與專題負責人 |
| 現場安全 | 需驗證移動、實體急停、斷線及事故處置 | 現場安全負責人 |
| 物品交接 | 置物艙、門鎖、感測及保管程序尚未接入 | 實車投遞階段另行驗收 |

### 1.1 網站端已完成的工作

- `main` 與 `staging` 都要求 PR 及四項必要檢查，禁止強制推送和刪除。請依[測試指南](TESTING.md)重現驗證。
- Supabase 測試專案已部署 `delivery-intent`、`pickup`、`robot-api`。身分、車輛範圍、遙測及格式錯誤的 HTTP 實測見[連線測試紀錄](IMPLEMENTATION_STATUS.md#先前的連線測試紀錄)。
- 網站端保存車輛獨立位置，命令使用車端認得的實際路段 ID。`GBM-01` 為測試車，`routeValidationEnabled=false`。
- Vercel 測試站保留存取保護。車端只以單車權杖連到 Supabase 控制服務，不得取得 Vercel 自動化密鑰、Google 密鑰或 Supabase 特權金鑰。
- Google 登入、Auth SMTP、投遞通知與 Realtime 瀏覽器驗收由網站團隊負責。車端接手時沿用既有契約，優先補足硬體證據與介面。

### 1.2 介面與場地變更紀錄

| 日期 | 對車端的影響 |
| --- | --- |
| 2026-09-02 | 校園地圖改為固定走廊與兩條人社站顯示支線。支線只影響畫面，不改變 v5 契約、校驗值、車輛 UUID 或 Edge 端點 |
| 2026-12-18 | 公開展示與連線站均使用新版介面。新增的[花創場地](../contracts/route-graph.huachuang-v1.json)有獨立路線圖和[實體對照表](../contracts/physical-route-manifest.huachuang.v1.json)，大門與側門可選，示教日期仍空白 |

本文第 7 至 9 節的 A–D、八個方向及固定版本只適用於**校園四站**。車端不用回傳站名、CSS 座標或動畫資料。`invalid` 與 `off_route` 不更新公開位置，`stale` 保留最後可信位置。

畫面在 `preparing` 或 `localizing` 時提示換段準備，`moving` 才進行一般追蹤。抵達或進入終態時停止動畫。動畫結束不能當作命令回覆、到站或物品交接的證據。

## 2. 不可跨越的安全邊界

1. `dry-run` 只供模擬。接入 Aurora 或 ROS 之前，先確認實際的 topic、座標系、單位、方向、地圖切換及安全停止條件，不得猜測。
2. 網站 `CANCEL` 是取消要求。真車移動時必須另有現場負責人與實體急停裝置。
3. 車端只持有單車權杖與日後核准的 TLS 資料。禁止保存 `SUPABASE_SECRET_KEY` 或其他伺服器密鑰。
4. GitHub、聊天、截圖與日誌不得出現權杖、私鑰、精準座標、姓名、電話或取件憑證。
5. `accepted` 只代表接受命令。硬體完成且有可信證據後才能回報 `completed`。
6. 路線校驗值、車輛範圍、期限、開機識別、序號或允許路段任一不符時，拒絕執行。
7. 置物艙與保管證據未通過驗收前，不載物，也不執行完整實車投遞。

## 3. 建立車端測試基線

本節只在未設定車輛身分的環境驗證原始碼和契約。

### 3.1 取得主分支並記錄契約版本

```bash
git clone --branch main --single-branch https://github.com/ericchen2023/go-by-myself-website.git
cd go-by-myself-website
git pull --ff-only origin main
git rev-parse HEAD
```

確認 `git status --short --branch` 沒有本機變更，並核對 GitHub 上同一個版本的 `quality`、`browser`、`database`、`edge-contract` 全部通過。將 `git rev-parse HEAD` 的完整 SHA 記入車端依賴文件，避免分支更新後無法重現測試。

### 3.2 確認工具版本

```bash
node --version
npm --version
python3 --version
git --version
```

基準為 Node.js 24 LTS、npm 10+、Python 3.10+。專案允許 Node 22–24，但 CI 使用 Node 24。

### 3.3 安裝並執行免密鑰測試

```bash
npm ci
npm run doctor
npm run check
```

Linux 優先使用 `python3`，Windows 優先使用 `python`。若有需要，將 `PYTHON` 指向核准的執行檔。以下三項可分開重跑。

```bash
npm run contract:fixtures
npm run test:python-agent
npm run docs:check
```

- `doctor` 列出的工具、套件鎖定檔與命令格式檔都應顯示 `✓`。
- 契約測試會載入命令、遙測和故障資料，驗證 `ndhu-four-stop-route-v5`。
- Python 測試應顯示 `OK`。項目數請對照相同版本的 CI 紀錄。
- 文件檢查必須通過本機連結、校園版本、校驗值和四個公開站點的比對。

若任何指令失敗，先檢查執行環境及取得的版本，暫停車控整合。

### 3.4 確認設定不足時會拒絕啟動

**只在未載入車端憑證的乾淨環境執行這項負向測試。** 身分完整時，`agent.py` 通過預檢後會開始取得命令。要驗證連線請改用[唯讀預檢](#53-唯讀連線預檢)。

```bash
python3 gateway/python_agent/agent.py
```

未設定身分時，程式應回報 `Robot identity/control plane environment is incomplete.`。若 `PYTHON_AGENT_ADAPTER` 指定了 `dry-run` 以外的值，應回報 `Aurora/ROS adapter is not implemented` 並停止。

## 4. 車端唯讀盤點

請先由車端團隊確認車輛靜止、輪子架空或處於指定的安全狀態，再蒐集資料並完成[現場盤點表](ROBOT_QUESTIONNAIRE.md)。本階段不變更控制程式。

### 4.1 系統與 ROS 基線

在 Linux／Jetson 核對系統。只有已確認使用 ROS 1 的環境才執行 ROS 相關指令。

```bash
uname -a
cat /etc/os-release
uname -m
python3 --version
node --version
rosversion -d
rosversion ros
printenv ROS_MASTER_URI
rosnode list
rostopic list
```

其他環境請記錄實際的中介軟體與版本，無須安裝 ROS 1。分享前先遮蔽 IP、使用者名稱、主機名稱、權杖、憑證路徑及校園網路資訊。

### 4.2 確認控制器通訊介面

下列 topic、service 和訊息型別都是占位名稱。以現場確認的名稱替換，只執行讀取和型別檢查。

```bash
rostopic info /candidate_topic
rostopic type /candidate_topic
rosmsg show PACKAGE/MessageType
rosservice list
rosservice info /candidate_service
```

只有車端負責人同意且車輛處於安全狀態時，才能擷取一筆非敏感樣本。

```bash
rostopic echo -n 1 /candidate_pose_topic
```

| 盤點項目 | 必須留下的依據 |
| --- | --- |
| 定位 | topic、訊息型別、頻率、frame ID、座標單位、朝向定義，以及 `map`、`odom`、`base_link` 與 Aurora S 的關係 |
| 示教路線 | `.stcm` 的啟動、取消、安全停止、完成及失敗介面 |
| 地圖切換 | 重新定位的開始、成功、逾時和失敗訊號 |
| 供電與異常 | 電壓、低電量處置、障礙物和故障狀態 |
| 復原 | 控制器重新啟動、斷線及命令重送時的行為 |
| 現場安全 | 實體急停的負責人、觸發方式與復原步驟 |

### 4.3 盤點完成的輸出

將這份紀錄存放在車端的非公開專案。保留證據來源，不填入任何密鑰。

```text
Vehicle / controller model:
OS / architecture:
ROS or middleware / version:
Pose topic + type + rate:
Frames / units / heading:
Route file inventory + SHA-256:
Route start / cancel / completion interface:
Disconnect behavior:
Safe-stop behavior:
Physical e-stop owner:
On-site operator / incident contact:
Network egress constraints:
Known gaps:
```

`.stcm` 可記錄檔名、方向與 SHA-256，但不要把校園精準座標或未公開的 map 放進 public repository。

## 5. 連線測試環境

下方列出可公開的測試站網址及測試車輛識別資料。權杖、憑證雜湊密鑰與 Supabase 特權金鑰只透過核准管道交付。

```text
Frontend: https://go-by-myself-website-git-staging-hsuanisgay.vercel.app
Supabase project ref: aiuajbflpwdzkaeeocab
Robot control plane: https://aiuajbflpwdzkaeeocab.supabase.co/functions/v1/robot-api
Staging vehicle code: GBM-01
Staging vehicle UUID: 52a9b769-0e51-4c9c-9490-1c0b4ca0f7d2
```

2026-08-31 完成 `GBM-01` 的 256 位元權杖輪替。負責人已驗證本車狀態端點回傳 HTTP 200，且身分範圍符合預期。需要新憑證時請由負責人透過受控管道交付，不從日誌、GitHub 或前端程式找回。

### 5.1 測試站負責人的設定

1. 核對 `go-by-myself-staging` 已套用的 migration。版本差異見[分支和資料庫版本](IMPLEMENTATION_STATUS.md#分支和資料庫版本)。
2. 確認 `robot-api` 已部署。[設定檔](../supabase/config.toml)保留 `verify_jwt=false`，由函式核對單車權杖。
3. 確認 `GBM-01` 已建立且 `routeValidationEnabled=false`，未核准前維持關閉。
4. 每車使用獨立高熵權杖。以 `clientId=gbm-01` 為例，前兩個值由負責人設定，最後一個由平台注入。

```text
ROBOT_GBM_01_TOKEN
ROBOT_GBM_01_VEHICLE_ID
SUPABASE_SECRET_KEYS (auto-injected; JSON key dictionary)
```

Supabase 特權金鑰只留在 Edge。`APP_ORIGIN` 使用[測試站來源](DEPLOYMENT.md#supabase-與-edge)，不可填入公開展示網址。

### 5.2 車端的單車身分設定

使用下方網址作為 `CONTROL_PLANE_URL`。

```text
https://aiuajbflpwdzkaeeocab.supabase.co/functions/v1/robot-api
```

車端所需變數：

```text
CONTROL_PLANE_URL
ROBOT_VEHICLE_ID=52a9b769-0e51-4c9c-9490-1c0b4ca0f7d2
ROBOT_CLIENT_ID=gbm-01
ROBOT_CLIENT_TOKEN
SUPPORTED_CONTRACT_VERSION=2
GATEWAY_DEPLOY_ENV=staging
PYTHON_AGENT_ADAPTER=dry-run
PYTHON_AGENT_LEDGER=/var/lib/go-by-myself/python-agent-ledger.json
```

憑證只載入目前程序，或以權限受限的服務設定交付。憑證檔案只供服務帳號讀取，不寫入版本控制或環境範例。完成輪替及撤銷演練前，不進行實車測試。

Node 設定雖有 `ROBOT_CERT_PATH` 與 `ROBOT_PRIVATE_KEY_PATH`，但 Node 與 Python 都只驗證 HTTPS 伺服器憑證。還須實作用戶端憑證傳輸及輪替測試，才能宣稱支援雙向 TLS。

### 5.3 唯讀連線預檢

第一次連線只讀取本車的 `GET /api/v1/robot/vehicles/{id}/state`。預檢不取得命令、不回報事件、不呼叫硬體，也不變更資料庫。

<details>
<summary>交接人員變更、疑似外洩或定期輪替時的處理步驟</summary>

1. 由測試站負責人在 Supabase Edge 以至少 32 位元組的高熵值更新 `ROBOT_GBM_01_TOKEN`。不得沿用早期測試權杖。
2. 透過受控密碼管理器或面交等核准管道交付。不要貼到聊天、issue、PR、截圖或文件中。
3. 只將權杖載入執行程序或受保護的服務設定。輪替後確認舊權杖無法通過預檢。
4. `ROBOT_GBM_01_VEHICLE_ID` 應與車端 UUID 一致。若有變更，Edge 與車端必須同步更新。

</details>

公開設定見 [vehicle.env.example](../gateway/python_agent/vehicle.env.example)。依作業系統選擇下列其中一組指令。

**Linux 或 Jetson**

```bash
export CONTROL_PLANE_URL='https://aiuajbflpwdzkaeeocab.supabase.co/functions/v1/robot-api'
export ROBOT_VEHICLE_ID='52a9b769-0e51-4c9c-9490-1c0b4ca0f7d2'
export ROBOT_CLIENT_ID='gbm-01'
export SUPPORTED_CONTRACT_VERSION='2'
export GATEWAY_DEPLOY_ENV='staging'
export PYTHON_AGENT_ADAPTER='dry-run'
read -rsp 'Scoped robot token: ' ROBOT_CLIENT_TOKEN; export ROBOT_CLIENT_TOKEN; echo
python3 gateway/python_agent/connection_check.py
```

**Windows PowerShell 7**

```powershell
$env:CONTROL_PLANE_URL = 'https://aiuajbflpwdzkaeeocab.supabase.co/functions/v1/robot-api'
$env:ROBOT_VEHICLE_ID = '52a9b769-0e51-4c9c-9490-1c0b4ca0f7d2'
$env:ROBOT_CLIENT_ID = 'gbm-01'
$env:SUPPORTED_CONTRACT_VERSION = '2'
$env:GATEWAY_DEPLOY_ENV = 'staging'
$env:PYTHON_AGENT_ADAPTER = 'dry-run'
$env:ROBOT_CLIENT_TOKEN = Read-Host 'Scoped robot token' -MaskInput
python gateway/python_agent/connection_check.py
```

成功時只輸出 `ok`、`authenticated`、`vehicleScopeMatched`、`vehicleId`、`vehicleState` 與 `connectivity`。尚未送出遙測時，`vehicleState` 為 `null` 或 `connectivity=offline` 仍可能通過身分檢查。若回傳的狀態物件缺少正確車輛 ID，程式會拒絕繼續。摘要不含權杖、授權標頭、工作識別碼或原始位置。

| 預檢錯誤 | 處理方式 |
| --- | --- |
| `ENV_CONFIG_INVALID` | 補齊本機環境變數，此時尚未連到 Supabase |
| `ROBOT_IDENTITY_INVALID` | 停止重試，由車端及測試站負責人核對用戶端身分與輪替紀錄 |
| `ROBOT_SCOPE_DENIED` | 核對授權車輛 UUID，不嘗試其他車輛 |
| `CONTROL_PLANE_RESPONSE_INVALID` | 停止程序，保留去識別化的 HTTP 狀態，請網站團隊查驗回應格式 |
| `CONTROL_PLANE_UNREACHABLE` | 依序檢查 DNS、TLS、代理伺服器、防火牆與對外 HTTPS |

### 5.4 模擬命令與回報

唯讀預檢成功後，才可在核准的測試環境執行 `agent.py`。程式會重新驗證身分與車輛範圍，再輪詢並回報事件。`PYTHON_AGENT_ADAPTER=dry-run` 不控制硬體，但會在測試站留下紀錄。

```bash
python3 gateway/python_agent/agent.py
```

驗收時逐項確認以下結果。

- [ ] 權杖不符時，服務回報 `ROBOT_IDENTITY_INVALID`。身分正確時只能取得本車命令。
- [ ] 重複的 `commandId` 不再執行。網路恢復後可重送最終事件。
- [ ] 長時間 `DISPATCH` 期間仍可收到 `CANCEL`。
- [ ] `accepted` 與 `completed` 分開記錄，重新啟動後紀錄仍在，且不含權杖或個資。

Python 目前沒有遙測傳送及健康檢查服務。驗證遙測逾時、離線和 SVG 位置時，改用 [Node 模擬器](../gateway/README.md)。

```bash
npm run gateway
```

預設的本機健康檢查端點如下。

```text
GET http://127.0.0.1:8788/health/live
GET http://127.0.0.1:8788/health/ready
```

尚未設定控制服務時，`live` 應回傳 200，`ready` 應回傳 503 及 `degraded`。

## 6. Aurora 與 ROS 硬體介面

建議在獨立的非公開車端專案實作，記錄網站契約的 commit SHA。Aurora 專用相依套件不加入公開網站。

### 6.1 現有 Python agent 可重用的部分

| 檔案 | 用途 |
| --- | --- |
| [agent.py](../gateway/python_agent/agent.py) | 主動輪詢、背景執行、並行取消及持久化命令紀錄 |
| [contract.py](../gateway/python_agent/contract.py) | 驗證版本、期限、車輛、校驗值與實體對照 |
| [fixtures.json](../contracts/fixtures.json) | 有效的命令、遙測與故障樣本 |
| [invalid-fixtures.json](../contracts/invalid-fixtures.json) | 必須拒絕的錯誤樣本 |

### 6.2 硬體介面的最小需求

下列介面需支援多執行緒安全存取。

```python
class HardwareAdapter:
    def execute(self, command: dict) -> dict:
        """Return state=completed|failed|rejected plus allow-listed evidence."""

    def telemetry(self) -> dict:
        """Return the current physical state needed to build telemetry v2."""

    def health(self) -> dict:
        """Report controller/localization readiness without secrets or precise public pose."""
```

| 命令或情境 | 必須遵守的行為 |
| --- | --- |
| `DISPATCH` | 核對當前狀態後啟動單一示教路段，收到控制器完成訊號才回覆 `completed` |
| `CANCEL` | 可與派車並行。安全停止應能去重，且不受競爭中的車況字串阻擋 |
| `RETURN_TO_BASE` | 車端團隊提出證據前，維持不支援或拒絕 |
| `OPEN_COMPARTMENT` | 目前沒有實體能力，必須拒絕，不得模擬成功 |
| 異常中止後重啟 | 已接受但結果未知的命令須交由操作員核對，不得推定完成 |

### 6.3 補齊 Python 遙測傳送功能

Python 仍缺少這項功能。實作時依[遙測格式](../contracts/telemetry.schema.json)逐項核對。

1. 每次啟動產生一個固定的 UUID 作為 `bootId`。同次啟動的 `sequence` 必須嚴格遞增。
2. `receivedAt` 由伺服器產生。電池可回報電壓，未校正時 `percent` 必須為 `null`。
3. 在車端或 Gateway 將位置對應到路線，公開地圖只收 `segmentId + progress`。路段須屬於目前行程，版本與校驗值須符合第 9 節。
4. `degraded` 可保留最後可信位置。`invalid` 或 `off_route` 不更新公開標記。
5. 網路中斷時可以暫存資料。補送時，過期的開機識別或倒退序號不能覆寫現況。

### 6.4 硬體介面的必測案例

| 類別 | 必測情境 |
| --- | --- |
| 契約與身分 | 未知主版本、錯車、錯誤校驗值、路段或位置不符 |
| 命令生命週期 | 逾期、重複、接受或完成回覆遺失、重啟後重送 |
| 取消 | 在 3 至 8 分鐘的派車途中收到 `CANCEL`。安全停止失敗須回報失敗或故障，不可回報取消成功 |
| 定位與網路 | 控制器中斷、定位逾時、偏離、障礙物及故障 |
| 回報順序 | 更換開機識別、倒退序號與舊封包重送 |
| 電池 | 只有電壓時，不推算電量百分比 |

## 7. 核准校園站點對照

[校園實體路段檔](../contracts/physical-route-manifest.v1.json)目前維持下列安全設定。

```text
capabilityEnabled = false
mappingStatus = unapproved
A / B / C / D = null
所有 physical leg allowedSegmentIds = []
```

正式對照須由車端團隊、網站地圖與現場負責人共同簽核，並保存以下證據。

- A、B、C、D 與 `LIBRARY`、`ADMIN`、`HSS1`、`HSS2` 的實際對照，不可依列出順序推定。
- 八個方向 `A_B`、`B_A`、`B_C`、`C_B`、`C_D`、`D_C`、`A_D`、`D_A` 的路線檔校驗值及各段允許的路徑順序。
- 從實體座標換算到 `segmentId + progress` 的校正方法和誤差證據。
- 切換地圖與重新定位時的停車、逾時及恢復規則。

透過審查更新對照檔、migration 及測試。`npm run contract:fixtures` 與資料庫 CI 通過、現場條件齊備後，才由負責人逐車啟用。禁止直接手動變更測試資料庫的開關。

## 8. 有人監督的空載驗證

### 8.1 實車移動前的核准清單

第一段移動前必須全部確認。

- [ ] [30 題現場盤點](ROBOT_QUESTIONNAIRE.md)已由車端負責人確認。
- [ ] Aurora／ROS 介面通過 v2 契約樣本和故障測試。
- [ ] A–D 對照、路線校驗值、方向與允許路段已簽核。
- [ ] 已驗證測試車輛、單車權杖、TLS、憑證輪替與撤銷。
- [ ] 現場操作員、車端負責人、事故聯絡人已具名。
- [ ] 實體急停已測試，裝置由現場人員持有。
- [ ] 測試區域受控，車輛空載，沒有一般路人進入路線。
- [ ] 可執行安全停止、斷線、偏離及控制器故障的處置程序。
- [ ] 操作員看得到連線狀態、車況、路段、進度及最後更新時間。
- [ ] 可立即關閉實車功能，且不影響公開展示。

### 8.2 執行順序

1. 車輛靜止時驗證錯誤權杖、錯車、逾期、重複命令及校驗值不符。
2. 在輪子架空或團隊認可的靜態條件下，檢查接受與完成回覆、遙測和取消。
3. 在受控區域以單車、單段、空載方式進行。隨車人員步行陪同並持有實體急停。
4. 演練網路中斷、回覆延遲、程序重啟、偏離路線及安全停止。
5. 單段驗證通過後，才逐一測試八個已示教方向。
6. 最後可完成路線驗證工作，**不得將投遞標示為完成**。

若實測結果與核准檔、校驗值或座標系不符，立即關閉實車能力。保留遮蔽敏感資料後的證據，重新校正並調查原因。

## 9. 車端通訊契約 v2

### 9.1 校園固定版本

```text
schemaVersion: 2
routeGraphVersion: ndhu-four-stop-route-v5
routeGraphChecksum: sha256:903ad46062842c61458665472452f6f56bdeddd32c1f8bc6948214a5081ffd9e
visible stops: LIBRARY, HSS2, HSS1, ADMIN
```

以[校園四站路線圖](../contracts/route-graph.v5.json)為準，不在車端專案另寫一份站點或校驗值。

### 9.2 API 端點

| 方法 | 路徑 | 用途 |
| --- | --- | --- |
| `GET` | `/api/v1/robot/commands?vehicleId=&after=` | 讀取本車 v2 待處理或已接受的命令 |
| `POST` | `/api/v1/robot/commands/{id}/events` | 回報接受、拒絕、完成或失敗 |
| `POST` | `/api/v1/robot/telemetry` | 寫入 v2 遙測並更新公開狀態 |
| `POST` | `/api/v1/robot/faults` | 寫入允許項目內的故障證據 |
| `GET` | `/api/v1/robot/vehicles/{id}/state` | 讀取本車目前狀態 |

命令查詢必須帶入本車 `vehicleId`，可用 `after` 指定起始時間。每次請求使用下列標頭，權杖只在執行時載入。

```text
x-robot-client-id: gbm-01
authorization: Bearer <scoped-token>
```

### 9.3 車況與位置品質

```text
vehicleState = idle | preparing | localizing | moving | at_stop |
               safe_stopped | returning_to_base | fault

quality = valid | degraded | invalid | off_route
connectivity = online | stale | offline
```

連線測試站在最後可信回報滿 10 秒時標為 `stale`，滿 60 秒標為 `offline`。實車測試後需依實測評估門檻。

### 9.4 常見回應

| HTTP 與錯誤碼 | 建議處理 |
| --- | --- |
| `401 ROBOT_IDENTITY_INVALID` | 停止重試，請負責人核對用戶端 ID、權杖與 Edge 車輛對照 |
| `403 ROBOT_SCOPE_DENIED` | 目標超出本車範圍，拒絕執行並確認指派 |
| `409 ROUTE_VERSION_MISMATCH` | 重新核對契約 commit 和路線校驗值，不自行改值 |
| `409 ROUTE_SEGMENT_NOT_ALLOWED` | 目前路段不允許這個位置，暫停公開標記並校正對照 |
| `409 TELEMETRY_OUT_OF_ORDER` | 檢查重啟、暫存與序號，避免舊封包覆寫現況 |
| `409 ROBOT_STATE_INVALID` | 前置條件不符，回報可信車況並等待操作員判斷 |
| `409 COMMAND_EXPIRED` | 超過開始期限，只有尚未接受的命令才能由伺服器安全重派 |
| `422 CONTRACT_SCHEMA_INVALID` | 修正不符合 JSON Schema 的內容，不放寬驗證 |
| `429 RATE_LIMITED` | 逐次延長重試間隔。遙測上限為每分鐘 180 次 |
| `503 ENV_CONFIG_INVALID` | 請測試站負責人檢查 Edge 設定，勿將伺服器密鑰複製到車端 |

## 10. 關鍵檔案

| 範圍 | 檔案 |
| --- | --- |
| 校園 | [四站路線圖](../contracts/route-graph.v5.json) · [A–D 對照及實體路段](../contracts/physical-route-manifest.v1.json) |
| 花創 | [兩站路線圖](../contracts/route-graph.huachuang-v1.json) · [大門與側門實體對照](../contracts/physical-route-manifest.huachuang.v1.json) |
| 契約 v2 | [命令](../contracts/delivery-command.schema.json) · [遙測](../contracts/telemetry.schema.json) · [事件](../contracts/command-event.schema.json) · [故障](../contracts/robot-fault.schema.json) |
| Jetson | [命令處理](../gateway/python_agent/agent.py) · [唯讀預檢](../gateway/python_agent/connection_check.py) · [環境範例](../gateway/python_agent/vehicle.env.example) · [契約檢查](../gateway/python_agent/contract.py) |
| 控制服務 | [Node 模擬器](../gateway/src/simulator-hardware.js) · [robot-api](../supabase/functions/robot-api/index.ts) |
| 維護 | [整合步驟](ROBOT_INTEGRATION_V2.md) · [異常處理](RUNBOOKS.md) · [驗證進度](IMPLEMENTATION_STATUS.md) |

## 11. 下一位 AI 的交付清單

| 階段 | 交付內容 |
| --- | --- |
| 首輪盤點 | 遮蔽敏感資訊的系統、ROS 和控制器清單。完成 30 題盤點，未查證處標示 `UNKNOWN` |
| 連線證據 | 記錄固定的網站契約 commit SHA。預檢摘要只保留成功與否、驗證結果、授權範圍是否一致、車況及連線狀態 |
| 實作計畫 | Aurora／ROS 硬體介面與控制器證據。列出遙測、健康檢查、就緒狀態、開機識別及序號持久化的測試 |
| 故障驗證 | 正反樣本、重複命令、延遲回覆、重啟、取消、斷線及偏離的測試結果 |
| 核准前 | A–D 對照、八方向校驗值、允許路段提案，及不含密鑰的單車身分、TLS、輪替與撤銷程序 |
| 現場核准後 | 單段空載計畫、具名負責人、回復及緊急停用方式。驗證後交付去識別化的證據與 GO／NO-GO 結論 |

## 12. 可直接交給另一台電腦 AI 的起始提示

```text
你正在可連接車輛的電腦上接手 GoByMyself 車端整合。
校園 v5 與花創 v1 有各自的路線圖和實體對照，禁止跨場地套用。

先讀 docs/VEHICLE_PC_AI_HANDOFF.md、docs/ROBOT_QUESTIONNAIRE.md、
docs/ROBOT_INTEGRATION_V2.md、docs/RUNBOOKS.md 與 contracts/ 的 v2 格式檔。

從受保護的 main 取得契約，執行 git pull --ff-only origin main。
確認四項必要檢查通過，將 git rev-parse HEAD 的完整結果記錄在車端專案。

依交接手冊第 5 節及 gateway/python_agent/vehicle.env.example 核對測試環境。
ROBOT_CLIENT_TOKEN 由測試站負責人安全交付，不得要求貼到聊天、文件或 Git。

第一輪只做唯讀盤點、契約測試及 gateway/python_agent/connection_check.py 預檢。
身分及單車授權範圍確認前，不跑 dry-run agent。
不要控制真車、啟用實車功能、猜測 ROS topic、座標系或單位。
不要把網站取消當成實體急停。不要公開權杖、私鑰、精準位置或個資。

請交付五項結果。
1. 已確認的作業系統、CPU、ROS、控制器、路線、位置與安全停止條件。
2. 30 題盤點結果，未確認者標示 UNKNOWN。
3. 可重現的測試結果及去識別化的唯讀預檢摘要。
4. Aurora／ROS 硬體介面和遙測傳送功能的實作計畫。
5. 阻擋受監督空載驗證的項目與 GO／NO-GO 結論。

先規劃再實作，每階段都審查程式碼、契約、安全性和現場條件。
硬體證據不足時維持未驗證。車端負責人核准介面、站點對照與校驗值，
且單車身分、TLS、現場操作員和實體急停全部就緒後，才提出單車單段空載測試。
置物艙及保管證據未完成前，不載物、不產生已完成的投遞。
```

## 13. 為什麼採這個邊界

公開地圖依場地呈現中文站點和路段進度。原始 SLAM 座標只留在受保護環境，避免將示意地圖當成實體導航，並保護精準車位。

Gateway 負責把控制器回報轉成契約事件。資料庫再以交易決定路線工作或投遞能否前進。即時連線、命令回覆或網路中斷時，畫面不會因動畫播放完畢或單次 HTTP 成功就宣稱車輛抵達、艙門開啟或物品交接完成。

---

[回到交接起點](#車端電腦與-ai-技術交接)　·　[現場盤點](ROBOT_QUESTIONNAIRE.md)　·　[異常處理](RUNBOOKS.md)
