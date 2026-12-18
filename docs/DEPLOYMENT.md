[GoByMyself](../README.md)　/　[文件中心](README.md)　/　部署與回復

# 部署與版本回復

先確認要發布的分支與建置模式，再核對[驗證進度](IMPLEMENTATION_STATUS.md)。**Vercel 的 Production 網址目前提供公開展示。** 連接 Supabase 的網站部署在受保護的 `staging` Preview。

## 環境對照

| 目標 | 建置模式 | 資料與權限 |
| --- | --- | --- |
| [公開展示](https://go-by-myself-website.vercel.app/) · `main` | `demo` | 獨立網址、模擬資料，無伺服器或車端密鑰 |
| [連線測試](https://go-by-myself-website-git-staging-hsuanisgay.vercel.app/) · `staging` | `production` | 獨立 Supabase 測試專案、分支限定的公開設定、Vercel Standard Protection |
| 本機連線開發 | `npm run dev:production` | 本機 Supabase 與模擬 Gateway |
| 自動測試 | 依工作建立 | 暫時資料庫、虛構帳號與測試資料 |
| 正式營運 | 尚未啟用 | 需獨立網域、資料庫、登入、通知服務與 Gateway。實車能力預設關閉 |

其他 Preview 不可取得測試站專屬的登入設定，也不得取得正式環境的 Supabase、OAuth、通知或車端憑證。展示站和連線站的資料、建置成品及存取保護須分開管理。

## 發布前核對

1. 從目標分支建立工作分支。使用 `git diff --name-status` 核對預計發布的檔案，特別留意兩個分支的 migration 差異。
2. 依[測試指南](TESTING.md)執行 `npm ci`、`npm run check` 和 `npm run test:e2e`。從空的本機或 CI 資料庫驗證不可變更的 migration 及 pgTAP。
3. 建立 PR。`main`、`staging` 都要求分支跟上基底、解決審查討論，且 `quality`、`browser`、`database`、`edge-contract` 全部通過。規則同樣適用於管理員，要求線性歷史並禁止強制推送及刪除。
4. 確認部署對應的分支、commit、目標環境與固定網址。連線站要使用 `staging` 分支專屬的設定，一般 PR 預覽無法代替這項驗收。
5. 公開站執行 `npm run smoke:production` 與[雙場地展示](DEMO.md)。連線站執行 [Staging verification](../.github/workflows/staging-verification.yml)，並確認登入前畫面沒有展示帳號、模擬車輛文案或 `null`。

純文件與前端發布不需要重設資料庫、重新建立車輛或切換實車功能。

## 設定放在哪裡

### 建置與前端

[建置腳本](../scripts/build-vercel.mjs)會檢查模式及部署環境。`npm run build:production` 保留主機提供的 `VITE_DEPLOY_ENV`。

| 變數 | 公開展示 | 連線測試 |
| --- | --- | --- |
| `VITE_APP_MODE` | `demo` | `production` |
| `VITE_DEPLOY_ENV` | `demo` | `staging` |
| `VITE_SUPABASE_URL` | 不需要 | `https://aiuajbflpwdzkaeeocab.supabase.co` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | 不需要 | 測試專案的公開金鑰 |
| `VITE_GOOGLE_AUTH_ENABLED` | 關閉 | 僅 `staging` 分支設為 `true` |

`VITE_` 變數會進入瀏覽器，僅能放公開設定。本機可用 `npm run env:init` 從[範例](../.env.example)建立 `.env.local`，既有檔案不會被覆寫。`npm run env:check` 檢查目前程序接收到的環境變數，不會自行載入 `.env.local`。

### Supabase 與 Edge

測試專案為 `go-by-myself-staging`，識別碼 `aiuajbflpwdzkaeeocab`，區域 Tokyo。請在部署前核對目標專案。

- **瀏覽器來源**　`APP_ORIGIN` 要設為 `https://go-by-myself-website-git-staging-hsuanisgay.vercel.app`。未設定時只允許 `http://127.0.0.1:4173`，遠端 `delivery-intent` 及 `pickup` 會遇到 CORS 拒絕。
- **金鑰**　[Edge 環境讀取](../supabase/functions/_shared/supabase-env.ts)優先使用平台注入的 `SUPABASE_SECRET_KEYS` 和 `SUPABASE_PUBLISHABLE_KEYS` 內的 `default`。單數或舊版名稱保留給相容環境。`CREDENTIAL_PEPPER_V1` 只放在伺服器端。
- **車端 API**　[robot-api](../supabase/functions/robot-api/index.ts)保留 `verify_jwt=false`，由函式核對每個用戶端的 `ROBOT_<CLIENT>_TOKEN` 及 `ROBOT_<CLIENT>_VEHICLE_ID`。身分缺失、權杖錯誤或車輛不符都會在存取資料前被拒絕。
- **Gateway**　明確指定 `GATEWAY_DEPLOY_ENV` 與 `GATEWAY_HARDWARE_ADAPTER`。目前只有模擬器，正式環境會拒絕啟動。車端只持有單車身分，不取得 Supabase 特權金鑰。

### 受保護的連線測試

保留 Vercel Standard Protection。GitHub Actions 以 `STAGING_BASE_URL` 變數指定固定網址，以 `VERCEL_AUTOMATION_BYPASS_SECRET` 密鑰供手動驗證流程使用。測試僅透過 `x-vercel-protection-bypass` 請求標頭傳遞。

不得把密鑰放進網址、指令歷史、範例檔、瀏覽器程式、日誌或車端。車端直接存取 Supabase 上的 `robot-api`。

## Google 登入設定

任何經 Google 驗證電子郵件的帳號皆可登入，不限學校網域。首次登入由 Supabase 建立帳號。網站不另設密碼，也不提供登入信備援。既有 Auth SMTP 和投遞通知須分別驗證。

<details>
<summary>重建測試環境時，依序核對 Google、Supabase 和 Vercel</summary>

1. 在 Google Auth Platform 建立測試專用的 `Web application`，Audience 選 `External`，範圍限 `openid`、`email`、`profile`，確認應用程式已發布。
2. JavaScript 來源設為 `https://go-by-myself-website-git-staging-hsuanisgay.vercel.app`。
3. Google 授權重新導向網址設為 `https://aiuajbflpwdzkaeeocab.supabase.co/auth/v1/callback`。Google 先回到 Supabase，再由 Supabase 返回前端。
4. 在 Supabase Authentication 的 Google provider 設定 client ID 與 client secret 並啟用。密鑰只存在 provider 設定。
5. Site URL 使用測試站來源。Redirect URLs 包含 `https://go-by-myself-website-git-staging-hsuanisgay.vercel.app/`。
6. 核對[登入權限 migration](../supabase/migrations/20260831233000_allow_verified_google_accounts.sql)與後續版本。非 Google 舊帳號回到 `pending`，投遞要求 Google 身分與 `email_verified=true`。
7. 僅對 Vercel Preview 的 `staging` 分支啟用 Google 按鈕，部署後確認設定有生效。

</details>

**待驗收**　用非學校網域的新帳號及既有 Google 帳號分別確認首次建立、再次登入、工作階段恢復與同一使用者識別。未驗證和非 Google 身分不得獲得投遞權限。正式營運須另建 OAuth client、來源及回呼網址。

## 後端與車端發布順序

僅在涉及相關元件的發布中執行。涉及資料的操作先驗證備份及還原。

1. 先做向下相容的資料庫擴充，再部署相容的後端。從空環境重建時，確認 migration 完成後才執行[測試車輛初始化](../supabase/snippets/provision_staging_simulator.sql)。現有 `GBM-01` 已建立，任何實體對照已核准時此腳本應拒絕執行。
2. 在測試站驗證登入、資料列權限、模擬器、收件流程、回應標頭及健康檢查。逐一測試錯誤身分、舊開機識別、倒退序號、逾期命令、延遲回覆與取消，避免舊資料覆寫現況。
3. 確認 `delivery:{id}` 與 `route-validation:{id}` 私人頻道的允許及拒絕案例，觀察 10 秒逾時、60 秒離線與重新同步。
4. 保持實車功能關閉並部署前端及 Gateway。完成[實車啟用條件](ROBOT_INTEGRATION_V2.md#實車啟用條件)後，才可由負責人逐車核准空載驗證。第一輪限一車、一段、有人監督的時段，不載物也不建立完成的投遞。

## 版本回復

| 問題 | 優先動作 | 回復後驗證 |
| --- | --- | --- |
| 前端或服務異常 | 關閉受影響功能，重新部署上一個相容版本 | 核對分支、固定網址、健康檢查及關鍵流程 |
| 可修復的資料庫錯誤 | 新增修正用 migration，保留已套用檔案 | 從空資料庫重建，重跑 pgTAP 並核對版本 |
| 可能造成資料遺失 | 停止寫入並依已驗證程序還原備份 | 核對投遞狀態、車輛預約、保管紀錄及資料完整性 |

展示環境保持獨立。若車端或物品狀態不明，先依[異常處理手冊](RUNBOOKS.md)處理，再恢復相關功能。
