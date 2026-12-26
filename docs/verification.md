# CSP 工作台驗證紀錄

## IIS 匯出與遷移驗收工具

2026-12-26 在 Windows 本機執行，使用開發分支及模擬 HTTP 回應。

| 項目 | 結果 | 實際檢查範圍 |
| --- | --- | --- |
| `npm test` | 77 項通過，無跳過 | 含 PowerShell 模擬案例、XML 跳脫、繼承項目輸出順序、固定 nonce 限制、雜湊與標頭比對。 |
| `npm run test:browser` | 24 項通過 | Chromium、Firefox、WebKit 各 8 項，每個引擎都包含工作台的 20 組操作回歸。涵蓋兩種政策模式、實際下載完整檔與合併片段、XML 解碼比對、關閉清除貼入值、手動驗收狀態及 320px 和 390px 操作。 |
| PowerShell 7.7 與 Windows PowerShell 5.1 | 各 14 個模擬案例通過 | 以本機 HTTP 伺服器測試正常、額外、缺少、重複與變更標頭，另測非 HTML、302、404、500，以及請求前拒絕四種無效參考檔。 |

PowerShell 7.7 的案例已包含在 `npm test`。Windows PowerShell 5.1 另行執行。未在 Windows Server 2012 或 2025 上部署，未測實際 IIS 繼承、代理、回報收件或 ZAP 告警。實機操作見 [IIS 遷移指南](iis-deployment.md)。

## 2.1.1 CSP 歷史與原理介紹頁

2026-11-11，本機驗證完成：

- 新增 `about-csp.html` 與專用 `primer.css`；文章無 JavaScript 相依，單一 h1、頁內目錄及引用錨點全部有效。
- 以 Mozilla、W3C、MDN、OWASP 與 ZAP 原始資料查核內容；16 組來源就近標示並附完整連結。獨立內容檢視未發現需修正的實質問題。
- 桌面與 390px、320px 窄版實際檢視，頁面 scrollWidth 等於 clientWidth；歷史章節跳轉、來源跳轉及原生 FAQ 展開正常。
- 首頁與學習指南兩個入口均實際開啟新分頁，原工作台未儲存的專案名稱保持不變。
- 既有瀏覽器回歸 **15 組通過、0 失敗**，涵蓋基線、整合、匯入匯出、草稿、雜湊與政策模擬。既有 Node 回歸 **43 項通過、0 失敗**。
- 本次不變更政策引擎及產出設定的行為；資產版本參數更新為 `2.1.1`。

## 2.1.0 建議基線與整合指南

2026-11-09，本機驗證完成：

- Node 原生回歸 **43 項通過、0 失敗**；app/core/catalog/guidance/browser-test 腳本語法檢查與 diff 空白檢查通過。
- `tests/browser.html` 的 **15 組真實瀏覽器回歸通過、0 失敗**：包含基線、預覽/套用/復原/重做、元素 CDN 規則、錯誤 URL、JSON 往返、未知/空指令、File.text/DataTransfer 匯入、過大檔案、多重政策拒絕、本機草稿、HTML 文字跳脫、SHA-256/384/512、模擬、六種輸出與 strict-dynamic 衝突。
- 另外透過瀏覽器 UI 逐一驗證 10 種整合，來源、metadata 與未修改指令保持正確。CDN query/fragment 不進入來源規則；不放寬 script-src-attr 或 default-src。
- 獨立檢視發現並補測：fallback 中不適用的執行關鍵字、萬用來源及不支援的主機語法。另以瀏覽器重現 URL 主機字元正規化差異，修正後拒絕明文與 percent-encoded 萬用主機。
- 320px、390px 手機與 768px 平板檢查無頁面水平溢出；長 URL 的預覽對話框已修正換行，對話框 scrollWidth 等於 clientWidth。恢復測試時的 viewport 覆寫。
- 實際點擊複製，再 Ctrl+V 貼回匯入欄位，確認政策標頭正確。實際下載 `csp-local-validation-20261109.csp.json`，檔案解析為完整 version-1、Report-Only 專案。
- 檔案匯入已使用瀏覽器原生 File、DataTransfer 與實際 change handler 驗證；未要求擴大擴充功能的檔案系統權限，未使用作業系統檔案選擇對話框。這與下方 2.0 時尚未完成的程式路徑驗證有所不同。
- 測試與 docs 透過 `_config.yml` 排除於正式 Pages 輸出。資產版本參數為 `2.1.0`。

以上是工具功能與本機來源規則驗證，不是目標網站的弱掃或真實 Google/CDN 服務相容性保證。指南本身不主動載入第三方服務；實際整合仍需依需求、官方文件與完整頁面流程驗證。

### 已部署到原站點並完成公開驗證

- [PR #1](https://github.com/kaoshou/csp-generator/pull/1) 已合併到 `main`，功能版本提交為 `f81564868f9324ae95edcf94bf92f6370e14f2d4`（2.1.0）。
- 分支、PR 與 main 的回歸 CI 通過；[Pages 建置與部署](https://github.com/kaoshou/csp-generator/actions/runs/42514820131) 成功。
- 正式站點：[https://csp.yuhan.tw/](https://csp.yuhan.tw/)。逐一 HTTP 取得 HTML、CSS、catalog/core/guidance/app 四份 JavaScript 及圖示：全部 200、MIME 正確，正規化換行後與已測試的本機資產內容完全一致。
- 正式站點 `tests/browser.html` 與 `docs/verification.md` 均為 404，符合開發資料排除設定；文件仍保留於 GitHub repository。
- 在正式 HTTPS 網址透過瀏覽器 UI 逐一操作 10 種整合，確認來源正確，script fallback 未被非預期改寫；復原／重做正確。
- 公開站 JSON 匯出再貼回逐字一致；多重政策不能套用；raw/header/nginx/apache/json 格式正常，Report-Only meta 正確阻止輸出；實際複製再 Ctrl+V 貼回標頭成功。
- 公開站 SHA-256／384／512 的 hello 範例全部符合已知值，hash 加入政策正常；同源圖片允許、外站腳本封鎖推演正常，保留觀察模式差異說明。
- 公開站本機草稿儲存／載入／清除成功，只操作本次產生的測試草稿。實際下載 `csp-online-validation-20261109.csp.json` 並解析內容成功。
- 公開站 390px 頁面與整合預覽對話框均無水平溢出；測試 viewport 已重設。最後擷取的瀏覽器 JavaScript error 紀錄為空，並將預覽恢復到正式首頁。

以上驗證對應未變動的 2.1.0 執行期資產；後續僅補上本驗證紀錄與計畫勾選狀態，不修改工具程式。

## 2.0 開發紀錄（保留歷史）

日期：2026-11-09。環境：Windows、Node.js 24.14.0、Google Chrome，本機 loopback 開發伺服器。

## 自動檢查

`npm test`：29 項通過，0 失敗。`node --check`：app、core、catalog、serve 全部通過。`git diff --check`：無空白錯誤。

範圍包含：HTTP／JSON 往返、Reporting-Endpoints、重複指令第一個生效、未知與空指令保留、多重政策拒絕、JSON 結構與危險鍵名拒絕、none 混用、關鍵字適用範圍、meta 限制、Apache 百分比與 Nginx 變數、fallback、同源／連接埠／子網域／目錄邊界、inline nonce/hash、strict-dynamic、sandbox、HTTPS 升級，以及精確 UTF-8 SHA-256。

## 瀏覽器操作驗證

| 操作 | 結果 |
| --- | --- |
| 首頁、25 項規則及預設 Report-Only 輸出 | 正常載入 |
| 匯入含未知 x-future、無參數 sandbox 的完整標頭 | 預覽、套用、輸出均保留 |
| 修改 img-src 加入 data: | 即時輸出與變更比較同步 |
| 復原與重做 | 原值／新值正確還原 |
| JSON 輸出後貼回匯入 | 完整輸出逐字一致 |
| 多份政策匯入 | 顯示錯誤，禁止套用，目前政策保持不變 |
| 帶未知指令的政策改套情境 | 發現舊 DOM 卡片的 metadata 存取錯誤，修正後重做完整流程通過 |
| 教學情境模擬同源圖片 | 回退 default-src none，顯示若強制執行將封鎖 |
| 為 img-src 加入 self 再模擬 | 顯示有效規則允許 |
| Report-Only 匯出 meta | 明確阻止輸出，禁止複製 |
| none 與 https: 混用 | 顯示錯誤，禁止部署格式複製 |
| SHA-256 計算 hello 並加入腳本規則 | 得到 LPJNul+wow4m6DsqxbninhsWHlwfp0JecwQzYpOLmCQ= 並寫入政策 |
| 點擊本機儲存、修改名稱、載入草稿 | 先預覽再套用，名稱與 hash 正確恢復；測試草稿已清除 |
| 點擊複製後 Ctrl+V 貼回匯入欄位 | 貼入正確的 Content-Security-Policy-Report-Only 標頭 |
| 點擊儲存專案下載 | 實際下載 .csp.json，檔案內容確認為完整有效專案 |
| 桌面約 1495px 與手機 390px、320px | 檢視實際畫面；窄版工具列修正後無垂直文字，沒有頁面水平溢出 |

## 獨立程式檢視

另一名 reviewer 進行唯讀檢視，指出 6 項可重現問題：Apache `%`、Nginx `$`、任意字串誤作 hash、strict-dynamic 外部 hash 的 SRI 不確定性、sandbox 被提前成功返回略過，以及 self 的 HTTPS 升級。每項已補回歸案例，先確認失敗再修正；完整測試通過。另補目錄斜線邊界與事件屬性 strict-dynamic 回退的案例。

## 尚未驗證的範圍

- 檔案輸入控制的自動化驗證受 Chrome 擴充功能未開啟 file URL 存取權限限制；後續原生視窗驗證因工具無法可靠確認當前瀏覽器網址而停止。未擴大瀏覽器權限。檔案讀取功能已實作，但此紀錄不宣稱檔案選取匯入已通過端到端測試。貼上相同 JSON 的匯入與下載檔案內容已分別驗證。
- 未在 Apache／Nginx 實際伺服器載入產出設定；字元處理依官方文件與來源碼查核及回歸案例驗證，部署前仍需執行主機語法檢查。
- 未修改真實網站政策、回報端點或 CDN 設定，未做實際應用程式的登入／付款等相容性測試。
- 未做 Firefox／Safari 跨瀏覽器測試、完整無障礙稽核或 repository 安全稽核。模擬器明確限制為來源規則推演。
