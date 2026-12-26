# IIS 遷移與 CSP 驗收

Windows Server 2012 的 IIS 8 和 Windows Server 2025 的 IIS 10 都可使用 `system.webServer/httpProtocol/customHeaders`。在工作台選擇政策模式，於「即時政策輸出」選 **IIS web.config**，再依下表選擇匯出範圍。下載檔先存到站台目錄以外，同時儲存 JSON 專案供日後修改。[Microsoft 的 customHeaders 版本與繼承說明](https://learn.microsoft.com/en-us/iis/configuration/system.webserver/httpprotocol/customheaders/)

| 使用情境 | 選擇 | 檔案用途 |
| --- | --- | --- |
| 新建站台或準備 PowerShell 驗收 | 新建 web.config | `web.config` 是完整 XML 範本。請勿覆蓋既有檔案。 |
| 從舊站搬移規則，目標站已有 web.config | 已有 web.config | `customHeaders.fragment.txt` 只含 remove / add，需併入目標站的 customHeaders，不能單獨部署。 |

**使用 nonce 的站台**須由應用程式在每次回應時產生不可預測的新值，同步寫入 CSP 標頭及對應的 script 或 style 元素。靜態 customHeaders 無法逐次更新，因此兩種 IIS 輸出都會停止。可保留 JSON，將 HTTP 標頭當作開發參考。固定的行內內容可使用工作台的雜湊工具，修改內容時須重新計算。[W3C CSP 規範第 7.1 節](https://www.w3.org/TR/CSP3/#nonce-reuse)

## 步驟一：記錄 2012 現況

1. 在來源主機確認站台名稱、應用程式路徑與實體目錄。保留一份原始 HTML 回應標頭，以及登入、付款、iframe、API 等流程的測試結果。
2. 分別備份站台與子應用程式的 web.config，以及伺服器層級組態。將副本放在站台目錄外。AppCmd 的伺服器備份與站台檔案備份用途不同。若新主機已有設定，也先備份新機自己的版本。
3. 在兩台主機的系統管理 PowerShell 分別執行下列唯讀查詢。把站名改成實際的 IIS 路徑，例如子應用程式可填 `My Site/Portal`。比較結果可找出由上層提供的項目。[Microsoft AppCmd 指南](https://learn.microsoft.com/en-us/iis/get-started/getting-started-with-iis/getting-started-with-appcmdexe)

~~~powershell
$appcmd = Join-Path $env:windir 'System32\inetsrv\appcmd.exe'
& $appcmd list config 'My Site/' /section:system.webServer/httpProtocol /config:*
~~~

## 步驟二：在 2025 測試站合併

已有 web.config 時，保留現有 authentication、handlers、rewrite、aspNetCore 等設定，在對應的 `configuration/system.webServer/httpProtocol/customHeaders` 中逐項合併下載檔的內容。缺少的容器只建立一次。同一層已有同名項目時，整理成一對 remove/add，避免重複鍵。若應用程式發布流程會重建 web.config，請把修改納入發布範本。

| 匯出狀態 | IIS 預期結果 |
| --- | --- |
| 觀察模式 | 先移除繼承的同名 Report-Only 值，再新增這份觀察政策。若父層已有強制 CSP，瀏覽器仍執行該強制政策。 |
| 強制模式 | 只取代同名強制 CSP。先比較父層限制，新值會取代該集合中的父層值；經確認後才移除已完成觀察的舊 Report-Only 項目。 |
| 同時設定 `report-to ops` 與 HTTPS 端點 | 另輸出一對 Reporting-Endpoints 的 remove/add。它取代整個同名標頭；若原先還有其他用途的群組，請在同一個 add 的值中合併，例如 `ops="https://reports.example/csp", other="https://reports.example/other"`，寫入 XML 時雙引號使用 `&quot;`。 |
| 未指定完整回報設定 | 不輸出 Reporting-Endpoints 項目，現有值依 IIS 規則繼承。若 report-to 指向繼承的群組，請以實際回應確認名稱與網址。 |

匯出不使用 `<clear />`。remove 作用於 IIS 的 customHeaders 集合。應用程式、中介軟體、反向代理或 CDN 加上的標頭，仍要逐層查核。收到多份強制政策時，瀏覽器會同時套用。另請檢查子應用是否應繼承本次變更，逐一驗證其 HTML。

XML 中的 `&apos;self&apos;`、`&quot;` 與網址中的 `&amp;` 會在 IIS 讀取 XML 後還原。瀏覽器應收到原本的單引號、雙引號及 `&`。回報服務須另外提供 HTTPS 接收端點。[Reporting-Endpoints 說明](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Reporting-Endpoints)

## 在瀏覽器比對登入後的文件

1. 用測試帳號完成登入，從開發者工具 Network 選擇最後載入的 HTML 文件，確認 URL 與狀態碼。避免選到登入轉址、API 或 JS 檔。
2. 從 Response Headers 只複製 `Content-Security-Policy`、`Content-Security-Policy-Report-Only` 和 `Reporting-Endpoints`。每行保留名稱、冒號與值。請勿貼上 Cookie 或憑證。
3. 從工作台的 HTTP／IIS 輸出面板或「安全上線」開啟比對視窗。結果依草稿逐項列出。若草稿採觀察模式，卻看到額外的強制政策，先查父層 IIS、應用程式、代理及 CDN，再判斷封鎖原因。

標頭名稱不分大小寫。值會去除兩端空白，再逐字比較。順序、內部空白、額外回報群組等差異會標記為不同，即使實際效果可能相同。關閉視窗後清除貼入內容。工具不會自動勾選驗收項目，也無法得知未貼入的標頭。

## 步驟三：用 PowerShell 比對最終回應

在可連到測試站的管理端，從專案根目錄執行下例。`-ExpectedConfig` 請指定工作台匯出的**完整 web.config**。單獨的 remove/add 合併片段、含 DTD 的 XML，或同名標頭重複的檔案都會在發送請求前遭拒。若已人工合併其他回報群組，請用經審核、包含完整期望值的 XML 副本。腳本以 GET 讀取指定 HTML，不跟隨重新導向。請使用最終文件網址。受保護頁面另以已登入的測試瀏覽器檢查。

~~~powershell
.\docs\Test-IisCsp.ps1 -Uri 'https://staging.example.test/portal/index.html' -ExpectedConfig '.\review\web.config'
~~~

腳本要求 HTTP 200 HTML。遇到重新導向、404 或 500 等回應時，先依顯示的 HTTP 狀態碼檢查網址和站台。預期的 CSP 與選配的 Reporting-Endpoints 必須各出現一次且逐字相符。缺少、重複或合併後值不同都會報錯。額外的另一種 CSP 或回報標頭會列為警告。比對訊息只列標頭名稱與結果，避免將回報網址中的權杖寫入紀錄。請在瀏覽器 Network 核對實際值及來源。

對 2012、2025 測試站以及經代理的對外網址分別記錄結果。若舊站政策和新站不同，請為兩者各自準備期望檔。觀察模式先走完實際業務流程，在 Console 檢查違規。若已設定回報，另查接收端是否收到、群組是否正確。傳送可能延遲。

若遇 IIS 500.19，先依詳細錯誤辨認：`0x800700b7` 常見於集合重複鍵，`0x80070021` 表示該區段在上層鎖定。請由管理員在獲准層級調整；無須為單一站台全面解鎖。回復時還原這台主機先前備份的站台檔案與實際改過的上層項目，再核對最終回應及受影響流程。[Microsoft 500.19 排錯](https://learn.microsoft.com/en-us/troubleshoot/developer/webapps/iis/site-behavior-performance/http-error-500-19-webpage)

## OWASP ZAP 課堂案例：同一頁面，兩種政策模式

在自有測試站準備一頁普通 HTML。用 ZAP 啟動測試瀏覽器，手動開啟該頁，等被動掃描佇列清空。在 History 選取該次 GET，對照 Response 與 Alerts。每階段記錄請求時間、URL、完整標頭、告警 ID 與頁面實測結果。[ZAP 被動掃描](https://www.zaproxy.org/docs/desktop/start/features/pscan/)

1. **觀察**。匯入 `default-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self';`。選 Report-Only 後於測試站合併 XML。預期回應具有 Report-Only 標頭，可觀察 [10038-3](https://www.zaproxy.org/docs/alerts/10038-3/)。
2. **辨認過寬來源**。只在隔離的教學頁面，於上述政策加入 `connect-src *`，切換為強制模式並套用至該頁面。再次載入，確認該次 GET 回應帶有強制標頭。對照 [10055-4](https://www.zaproxy.org/docs/alerts/10055-4/) 的 connect-src 範例。這項檢查以實際強制政策為準，僅修改工作台草稿或只送出 Report-Only 都不足以演示。[ZAP 規則實作](https://github.com/zaproxy/zap-extensions/blob/main/addOns/pscanrules/src/main/java/org/zaproxy/zap/extension/pscanrules/ContentSecurityPolicyScanRule.java)
3. **縮小範圍並複測**。若 API 都在同源，將測試頁的強制政策改為 `connect-src 'self'`。如需跨站 API，另列確切的 HTTPS origin。重新載入同一頁，核對新回應與本次告警，再測登入與搜尋。檢查舊觀察標頭是否仍有用途。舊告警可能留在工作階段，可另開新 session。依規則版本與其他並存的政策，告警可能不同，請保留該次回應作為判讀依據。

## 驗證範圍

程式回歸涵蓋兩種模式、完整檔與片段、群組與端點配對、XML 編碼、同名 remove/add 順序、固定 nonce 和非法輸入。瀏覽器測試下載 web.config，用 XML 剖析器讀回值，與工作台 HTTP 標頭逐字比對。PowerShell 測試使用本機模擬的 HTTP 回應。

遷移驗收仍需在實際 IIS 上確認設定鎖定、父子應用程式繼承、代理最終回應、回報服務與業務流程。本次交付未執行 IIS 部署或 ZAP 掃描。
