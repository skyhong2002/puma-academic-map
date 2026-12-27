# 沈伯洋學界後援會署名地圖

[<img src="assets/puma-signature.webp" alt="署名地圖標誌" width="96" height="96">](https://puma-academic.observe.tw/)

[**開啟署名地圖**](https://puma-academic.observe.tw/) · [查看原始聯署名單](https://sites.google.com/view/academic-kouenkai-for-puma/)

這張地圖把沈伯洋學界後援會的公開署名，整理成可以按姓名查找、也可以從校區和系所瀏覽的名錄。點進一筆署名，就能看到原始名單怎麼寫，以及本站找到哪些公開資料可以核對。

原始名單與登記表由學界後援會維護。[前往後援會登記表](https://forms.gle/joAmvcST4U4jUX137)

## 怎麼用

1. **想找一個人**，就在上方輸入姓名。也可以用學校、系所或縣市名稱搜尋，再依結果類型篩選。
2. **想看一個地方有哪些人署名**，就點地圖上的圓點，或從首頁選地區和機構。大校區的名單依系所分組，也能在名單內篩選。地圖右上角可切換臺灣與海外。
3. **想看研究方向**，可在人物頁查看研究關鍵字。「相關研究者」會列出有共同研究主題的署名者，點姓名就能換到對方的頁面。展開「參考資料」可以看到關鍵字、任職或點位的公開來源。
4. **想分享某一筆署名**，就按人物頁的「複製人物連結」。網址列不會自動帶入人物代碼。瀏覽器的上一頁會回到剛才的名單。

正式站的留言板已關閉。可從「公開留言」或人物頁查看關閉前的公開留言。

## 資料怎麼整理

- **姓名與身分**沿用原始聯署文字。名單的最後更新時間標在地圖首頁，沒有地圖點位的署名仍可在名錄搜尋。
- **地圖位置**依公開的校區、系所或機構地址查證。查到系館時會標在系館，只能確認到校區時就用校區點位。同一筆署名可能有多個任職地點。署名代表個人意見，校徽與機構名稱用於辨識地點。
- **研究關鍵字**整理自公開的校方或研究機構頁面、教育部師資資料、著作與學術個人檔案。每個人的資料量會因公開來源而異。相關研究者以共同關鍵字配對，例如「漫畫創作」與「漫畫史」會配對到共同主題「漫畫」。
- **更正資料**可以到 GitHub 開 issue，附上人物姓名、需要更正的內容和可核對的來源。署名原文的更新請以後援會名單為準。[回報地圖資料問題](https://github.com/skyhong2002/puma-academic-map/issues)

正式站使用 Google Analytics 統計瀏覽和功能使用次數。自訂事件記錄搜尋、開啟校區資料及點選登記表等操作的事件名稱。

## 分支與資料存放

資料和實作分開在兩條分支，請不要整條合併資料分支。

| 分支 | 放什麼 | 說明 |
| --- | --- | --- |
| `main` | **實作與已發布的資料**：網站程式、`src/departments.js`（把簡稱與全名歸為同一系所）、`data/unit-aliases.json`，以及收集用的工具腳本與流程文件（`scripts/`、`docs/professor-profile-collection.md`） | 預設分支，正式站的基準。 |
| `data/professor-profiles` | **收集到的人物資料**：頭像（`data/portraits/enr-*`）、研究關鍵字（`data/person-research.json`、`data/research/enr-*.json`）、機構標誌（`data/emblems/enr-*`）、系所位置（`data/units/`、`data/institutions/`），以及收集紀錄 `profile-collection/` | 只放資料。收集、審核後先存在這裡，再依需要部署。 |

- 要找某位人物新增的頭像或研究關鍵字，到 `data/professor-profiles`。
- 要改收集或合併的程式、頭像臉部統一、標誌轉檔，到 `main`。
- 資料分支新增的資料搭配 `main` 的實作才能正確分組。production 不會從分支自動部署，部署流程見下方「正式站部署」。

## 圖資、照片與授權

- 底圖使用 OpenStreetMap，資料採 ODbL 授權。[OpenStreetMap 版權與授權](https://www.openstreetmap.org/copyright)
- 臺灣縣市界線來自內政部國土測繪中心，採政府資料開放授權。本站使用簡化後的界線作為瀏覽導覽。機構位置以公開校區資料及文教、醫療設施資料為主。[縣市界線](https://data.gov.tw/dataset/7442) · [GeoJSON 轉製來源](https://geo.maderaojen.me/datasets/tw-counties/releases/v1/2026-08-07.1/data.geojson) · [文教設施](https://data.gov.tw/dataset/139251) · [醫療設施](https://data.gov.tw/dataset/139250) · [政府資料開放授權條款](https://data.gov.tw/license)
- 世界國界來自 Natural Earth v5.1.2，地圖互動參考 taiwan-election-map。[Natural Earth 國界資料](https://www.naturalearthdata.com/downloads/110m-cultural-vectors/110m-admin-0-countries/) · [taiwan-election-map](https://github.com/twoheart1222/taiwan-election-map)
- 人物照片依個別來源和條件使用，程式碼採 MIT 授權。[照片來源與授權](data/portraits/README.md) · [MIT License](LICENSE)

Caro Shih、Sky Hong

<details>
<summary>開發與維護</summary>

### 在自己的電腦上執行

使用 Node.js 24。安裝套件並啟動開發伺服器後，開啟終端機顯示的網址。

```sh
npm ci
npm run dev
```

只有 `npm run dev` 會連到本機留言 API。測試寫入時，在另一個終端機執行 `npm run comments`，使用獨立測試資料。

### 更新名單與來源

```sh
python3 scripts/import_signatories.py
python3 scripts/check_institutions.py
python3 scripts/check_institutions.py --unmatched
```

- [名單快照](data/signatories.json)依原站段落保存署名原文。重新匯入會列出新增和移除的文字，改過的原文會以一筆移除和一筆新增呈現。
- [機構資料](data/institutions/)保存機構別名和校區地址。檢查工具會列出機構名稱的比對候選。確定校區時，請一起核對署名與機構公開資料。
- [任職來源](data/affiliation-sources.json)、[已核對的個別資料](data/research/)和[研究關鍵字](data/person-research.json)保存可追溯的來源。人物資料以原站段落和完整署名原文辨識，避免把資料接到同名者。
- 要用教育部師資資料補任職來源，執行 `python3 scripts/import_moe_affiliations.py 路徑.csv`。預設讀 114 學年度資料，使用 108 學年度檔案時在檔名後加上 `108`。[114 學年度下載專區](https://udb.moe.edu.tw/ulist/Resource) · [108 學年度資料集](https://data.gov.tw/dataset/27931)

### 正式站靜態建置

正式站使用靜態檔案。建置前，把既有發行版的公開快照放在 `public/comments-snapshot.json`，不要提交這個檔案。不要用 SQLite 資料庫或含管理欄位的匯出檔替代。保留原發行版和快照備份。

執行 `npm run build` 後，確認 `dist/comments-snapshot.json` 與原快照一致。快照沒有隨程式入庫，缺檔時請勿發布。先在隔離環境核對公開留言總數、人物頁和舊連結，署名原文或原站段落如有變更，須先確認既有留言板 ID 仍能對應。正式站不啟動留言 API，也不需要部署 Compose 留言服務。

</details>
