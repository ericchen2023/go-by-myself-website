[GoByMyself](../README.md)　/　文件中心

# GoByMyself 文件中心

第一次看專案，可以從[花創展場](https://go-by-myself-website.vercel.app/?site=huachuang)開始。接手網站或車端前，先確認[各環境的驗證進度](IMPLEMENTATION_STATUS.md)。

## 依工作找文件

| 我想做什麼 | 建議閱讀順序 |
| --- | --- |
| 現場展示一次完整投遞 | [展示指南](DEMO.md) → [切換異常情境](DEMO.md#試試異常情境) |
| 修改介面或地圖 | [設計系統](../DESIGN.md) → [架構決策](ARCHITECTURE.md) → [瀏覽器測試](TESTING.md#瀏覽器與無障礙) |
| 驗證連線版或準備發布 | [驗證進度](IMPLEMENTATION_STATUS.md) → [測試指南](TESTING.md) → [部署與回復](DEPLOYMENT.md) |
| 接手 Jetson 或車端電腦 | [車端交接](VEHICLE_PC_AI_HANDOFF.md) → [現場盤點表](ROBOT_QUESTIONNAIRE.md) → [車端整合](ROBOT_INTEGRATION_V2.md) |
| 排查異常或通報問題 | [異常處理手冊](RUNBOOKS.md) → [安全與私下通報](../SECURITY.md) |

## 兩個場地，各自一份路線圖

<p align="center">
  <img src="assets/campus-map.png" width="48%" alt="校園地圖，車輛前往圖資中心，收件站為行政大樓">
  <img src="assets/huachuang-map.png" width="48%" alt="花創展場地圖，車輛從側門前往大門">
</p>

- **[校園](https://go-by-myself-website.vercel.app/?site=campus)**　圖資中心、人社二館、人社一館、行政大樓。查閱[四站路線圖](../contracts/route-graph.v5.json)與[實體對照表](../contracts/physical-route-manifest.v1.json)。
- **[花創展場](https://go-by-myself-website.vercel.app/?site=huachuang)**　大門與側門可雙向展示。查閱[兩站路線圖](../contracts/route-graph.huachuang-v1.json)與[實體對照表](../contracts/physical-route-manifest.huachuang.v1.json)。

兩張圖都擷取自展示版。連線版依伺服器回傳的配對提供選項。實車需另行確認示教紀錄、路段對照及現場安全條件。

## 維護參考

| 範圍 | 文件與原始碼 |
| --- | --- |
| 程式規範與自動檢查 | [專案指引](../CLAUDE.md) · [測試](../tests/) · [工具腳本](../scripts/) · [GitHub Actions](../.github/workflows/) |
| 網站與資料層 | [共用程式](../src/) · [展示版](../src/demo/) · [連線版](../src/production/) · [資料庫與 Edge Functions](../supabase/) |
| 車端與模擬器 | [通訊契約及測試資料](../contracts/) · [Node Gateway](../gateway/README.md) · [Jetson Python agent](../gateway/python_agent/README.md) |

更新測試數字或部署紀錄時，請把日期、版本與證據放在[驗證進度](IMPLEMENTATION_STATUS.md)，並執行 `npm run docs:check` 核對連結與車端版本。公開文件請使用虛構資料。
