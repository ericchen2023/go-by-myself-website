[![GoByMyself 花創展場｜播放 1 分 25 秒的寄件與取件流程影片](docs/assets/film-banner.webp)](https://go-by-myself-website.vercel.app/?site=huachuang#film)

# 自走車投遞體驗

**[▶ 觀看流程影片](https://go-by-myself-website.vercel.app/?site=huachuang#film)**　[1080p MP4](https://go-by-myself-website.vercel.app/media/huachuang.mp4) · [繁中字幕](public/media/huachuang.vtt)

在 **GoByMyself** 的 85 秒示範中，自走車從側門沿展場左側開到大門，載著文件原路返回。影片可分段觀看，從選站、開艙放件到憑碼取件，跟著寄件人和收件人看完整趟投遞。

**立即體驗**　[花創展場](https://go-by-myself-website.vercel.app/?site=huachuang) · [校園](https://go-by-myself-website.vercel.app/?site=campus)　｜　[文件中心](docs/README.md) · [驗證進度](docs/IMPLEMENTATION_STATUS.md)

**學生專題，非官方服務。** 公開展示免登入，使用模擬車輛，不會派出實車或寄送通知。請只填寫虛構資料。

## 從放件到取件

<p align="center">
  <img src="docs/assets/station.png" width="32%" alt="在花創展場選擇大門作為放件站">
  <img src="docs/assets/journey.png" width="32%" alt="四輪車沿著花創路線前往放件站，畫面顯示行駛進度">
  <img src="docs/assets/pickup.png" width="32%" alt="收件人在側門核對車輛，準備輸入展示取件碼">
</p>

1. **選站**　開啟[花創展場](https://go-by-myself-website.vercel.app/?site=huachuang)，按「進入展示流程」。放件選「大門」，收件選「側門」。
2. **叫車**　填好示範資料，檢查內容後按「確認投遞」和「呼叫車輛」。地圖會先顯示車輛前往大門的進度。
3. **放件**　車輛抵達後，開啟置物艙，按「確認已放入並關門」。等車輛抵達側門。
4. **取件**　按「前往收件人取件頁」，輸入 `DEMO 4826`。驗證開艙後按「模擬物品已取出並關門」，再回寄件頁查看完成紀錄。

想試試車輛離線或位置逾時？[展示指南](docs/DEMO.md)附有測試資料、兩個場地的路線和異常情境。

## 在本機執行

建議使用 Node.js 24 LTS、npm 10 以上及 Git。只跑展示版不需要帳號、金鑰或車端設備。

```sh
git clone https://github.com/ericchen2023/go-by-myself-website.git
cd go-by-myself-website
npm ci
npm run demo
```

開啟本機的[花創展場](http://127.0.0.1:4173/?site=huachuang)或[校園路線](http://127.0.0.1:4173/?site=campus)。準備開發時，另裝 Python 3.10 以上並執行 `npm run doctor`，再依[測試指南](docs/TESTING.md)驗證變更。

## 展示版與連線版

兩個版本共用介面、地圖與投遞狀態機。建置時就決定資料來源，切換場地只會改變預覽的地圖。

| 入口 | 使用方式 | 資料來源 |
| --- | --- | --- |
| [公開展示](https://go-by-myself-website.vercel.app/) · `main` | 免登入，體驗寄件與取件 | 瀏覽器分頁內的模擬資料 |
| [連線測試](https://go-by-myself-website-git-staging-hsuanisgay.vercel.app/) · `staging` | 需通過 Vercel 存取保護，再用 Google 登入 | 獨立的 Supabase 測試環境 |

連線版由伺服器提供可選站點。**實車路線驗證與正式投遞尚未開放。** 各階段的證據和待驗項目請看[驗證進度](docs/IMPLEMENTATION_STATUS.md)。

## 參與開發

| 想了解的部分 | 從這裡開始 |
| --- | --- |
| 品牌、動態地圖與無障礙設計 | [設計系統](DESIGN.md) · [介面](src/app/) · [地圖](src/map/) |
| 投遞狀態、資料流與權限 | [架構決策](docs/ARCHITECTURE.md) · [領域邏輯](src/domain/) · [Supabase](supabase/) |
| 測試、建置與版本發布 | [測試指南](docs/TESTING.md) · [部署與回復](docs/DEPLOYMENT.md) · [CI 紀錄](https://github.com/ericchen2023/go-by-myself-website/actions/workflows/ci.yml) |
| 車端通訊與接手 | [車端交接](docs/VEHICLE_PC_AI_HANDOFF.md) · [通訊契約](contracts/) · [Gateway](gateway/README.md) |

[完整文件索引](docs/README.md)　·　[異常處理](docs/RUNBOOKS.md)　·　[安全與私下通報](SECURITY.md)
