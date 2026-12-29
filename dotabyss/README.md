# DotAbyss 裝備圖鑑

直接開啟 `index.html` 即可使用。網站採用相對路徑，資料與圖片都在此目錄，瀏覽時可離線使用。要發布到 GitHub Pages，可將 `equip_site` 的內容放到發布來源根目錄，例如倉庫根目錄或 `docs/`。保留 `index.html`、`.nojekyll`、`styles.css`、`app.js`、`catalog-data.js` 和 `assets/`。網站本身無須建置。 [GitHub Pages 文件](https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-github-pages-site)

## 資料來源

- 收錄 2026-12-29 快照的 457 個裝備 ID，合併後顯示 309 列。武器 350 筆、防具 56 筆、飾品 51 筆。裝備與效果相關的 11 張表逐筆對照本機遊戲快取。 [Masterdata 快照](https://github.com/DotAbyss/Masterdata/commit/671c0f41c098f973556290dcf2219dd356269855)
- 相同裝備在表格中合併為一列，優先顯示可鑑定的版本，鑑定狀態相同時保留較小的 ID。搜尋任何被合併的 ID 都會找到該列。「只顯示會心加攻」包含效果 3 的隨機池候選。
- 能力值為基礎值加上隨機加值。效果表以有效權重的能力等級查出本機 Unity 設定中的數值，顯示可出現值的上下限。三格分別查裝備 ID 的欄位設定。紋章種類取自裝備的 `mana_type`，效果 3 的可鑑定狀態取自該格的 `is_appraisal`。
- 第三格候選、權重和重複設定相同的裝備共用能力池。此次更新沿用原有的 11 個能力池，水晶大劍使用能力池 9，漆黑的弓使用能力池 10。抽中機率以各效果權重除以全池總權重，顯示至小數點後兩位，未排除前兩格已有的效果。
- 繁體中文優先採用本機 AbyssMod 的 `zh_Hant` 名稱、介面文字及效果譯文。有 28 個裝備名稱與 118 種效果描述由網站補譯。
- 110 張裝備圖示全數由本機 Unity 快取解包。機械式鶴嘴與ルーンピッケル由第九層掉落預覽載入，機械式魔書、ルーンブック與飢餓のタリスマン由遊戲批次下載補齊。此次新增水晶の大剣與開運のかんざし的圖示，漆黒の弓沿用既有圖示。
- `assets/frames/` 收錄遊戲裝備縮圖的外框、RANK 角標與數字、分類和紋章圖示。稀有度 3 用金框，4 用紅框。RANK 4 使用分段框，5–7 使用花紋框，角標顯示實際 RANK。沒有紋章的裝備會省略左側圖示。

## 更新資料

在網站目錄執行以下指令，即可從本機遊戲快取重建 26 張縮圖素材。工具使用 UnityPy 1.25.0 與 Pillow，從 `Thumbnail_Equipment_174` 讀取分類及紋章對應，並從 TextMeshPro 圖集擷取 RANK 數字。

```powershell
python tools/extract_frames.py "D:\twinklestarknightsx\dot\dotabyss_x_cl"
```

`tools/` 僅在重建資料時使用。以下以遊戲資料夾為工作目錄，Masterdata 的 `data` 子目錄使用與遊戲版本相符的快照。解包工具使用 Python 的 UnityPy 套件。傳入 `--archive` 可用另一份遊戲安裝的本機快取補圖。

```powershell
python equip_site/tools/extract_assets.py <Masterdata-data> . <temp-effect-index.json>
python equip_site/tools/build_data.py <Masterdata-data> <temp-effect-index.json> BepInEx/plugins/AbyssMod/cache/translations --revision <commit> --date <YYYY-MM-DD>
```
