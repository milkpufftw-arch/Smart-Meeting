# M0-B 技術驗證紀錄

2026-12-13｜接續基線 `d88808331e8ae4f955f50f1c4d83fec88ed6bd77`｜分支 `codex/ai-handoff`

**目前判定為 NO-GO。** 個人 Gmail 多帳號、Drive 隔離及撤權實測受阻，安全門檻仍未取得通過證據。此判定適用於是否前進，候選架構的實測結果仍待取得。

## 授權與執行狀態

使用者已核定接手報告並授權 M0-B。先用獨立測試帳號及合成資料驗證個人 Gmail 身分、實體 Drive 權限和撤權，通過後才驗零來源、零 AI 的主管會議。正式環境操作及 M1 均在授權範圍之外。[接手確認報告](TAKEOVER.md) · [開發計畫](v1.2/CODEX_DEVELOPMENT_PLAN.md)

初次執行時，Codex Cloud 的工作環境未配置可用 Google 測試身分，亦無可用的 Apps Script CLI 登入。這次尚未建立 Apps Script 沙盒部署、Drive 檔或 Google 權限。

### 2026-12-13 續測

使用者回報四個獨立 Gmail 測試帳號已登入共用 Cloud 桌面。以 `f78190dfb2eb5ede0d28e8e46f249f777a89aa16` 接續，抓取後與遠端差異 0／0，原工作樹乾淨。實際透過這則對話的共用 Chrome 開啟 Apps Script 管理入口，頁面轉到 Google 開發者說明。開啟 My Drive 則顯示「Sign in to continue to Google Drive」與帳號輸入欄，未顯示可選帳號。這個瀏覽器工作階段尚無可確認的測試登入，因此第一關仍為 BLOCKED。登入畫面只證明目前的工作階段需要登入，尚無撤權或配置失敗的結果。已保留 Drive 登入頁供使用者確認該視窗或提供正確的 Chrome 設定檔。

本次在 Node v24.22.3 重新執行 `node --test handoff/m0-b/probe/check.mjs`，7 通過、0 失敗。Google 沙盒實測仍為 0 項，零來源、零 AI 主管會議依安全門檻維持 NOT_RUN。未建立測試檔、授權或部署。

### 2026-12-13 沙盒帳號確認

從 `975e94957e34e1a96c17aa2a6ffcb37a5ffccd23` 接續。本次已可進入第一個 Gmail 帳號的 My Drive。列表出現可能屬正式業務資料的項目，尚未確認該登入可作為獨立測試身分。先暫停 Apps Script 專案與 Drive 測試資源建立。探針目前使用帳號範圍的 Drive 唯讀 OAuth 權限，資料夾隔離無法限制這個授權範圍。未開啟既有檔案、未新增雲端資源、未授予 OAuth，亦未存錄帳號或檔案識別資訊。需確認現有 Drive 只含合成資料，或切換至無正式資料的獨立 Gmail 後續測。目前只需要部署者帳號，待建立沙盒和確認部署者側基線後再請其他測試身分加入。

本機已預備三個符合探針標記的合成純文字檔（一般、限制、私有儲存），長度均在 128 bytes 內。`node --test handoff/m0-b/probe/check.mjs` 重跑 7 通過、0 失敗。第一關實測仍為 BLOCKED，Google 沙盒真實案例執行 0 項，主管會議流程仍為 NOT_RUN。

### 2026-12-13 獨立測試帳號沙盒

使用者已切換至獨立 Gmail 測試帳號並交還控制。已核對 Drive 與 Apps Script 顯示為同一個新測試身分。在該帳號建立專用 Drive 資料夾及 Apps Script 專案，三個合成純文字檔已上傳，應用程式保存部署者角色與測試檔參照。Drive 分享視窗確認三檔的一般存取權均為「限制」，目前各由測試部署者持有，未新增共用角色。此結果是初始 ACL 的介面檢查，跨帳號與撤權尚待實測。

已載入唯讀探針，Apps Script 解析到 `doGet`，manifest 設為身分電子郵件及 Drive 唯讀。僅部署者可存取的測試部署已開始設定；Google 要求部署者本人驗證，待完成 Google 驗證與指定範圍授權，才可驗證端點及部署者的三個讀取案例。沒有傳送驗證碼或確認 OAuth，沒有對其他人開放測試檔或 Web App。第二個測試帳號稍後才需要。

### 2026-12-13 Google 登入交接

從 `d513074c498281c534d0170c99dfaa3f114bd16a` 接續。共用桌面目前的 Drive 工作階段可見先前命名的沙盒資料夾，也可見沙盒外的私人檔案。先前的帳號交接結果無法證明目前工作階段適合授權。探針的 `drive.readonly` 涵蓋整個授權帳號，因此此處暫停，請使用者先在隔離瀏覽工作階段登入只含合成資料的獨立 Gmail。只在介面核對工作階段，未開啟其他檔案，未變更 Drive 資源、分享、OAuth 或部署。

Node v24.22.3 本次執行 `node --test handoff/m0-b/probe/check.mjs`，7 通過、0 失敗。Google 身分、Drive ACL 及撤權的真實案例本次執行 0 項。先建立合格部署者帳號的基線，再使用第二個獨立 Gmail 驗證未授權時拒絕、授予測試檔案檢視權後可讀，以及撤權後重開原連結被拒絕。進階判定維持 NO-GO。

### 2026-12-13 部署者登入與 Google 驗證

從 `aabf6b7f331c550a2f89e54abd923179ae4c8a92` 接續。使用者確認本次登入帳號僅含測試資料。介面核對 Drive、Apps Script 與 Google 驗證畫面均為同一個個人 Gmail。A1 在 Drive 預覽讀到一般及限制合成檔的預期標記。私有儲存檔及三檔的應用端讀取均待確認。

核對探針 manifest 僅要求電子郵件身分與 Drive 唯讀。Apps Script 的測試部署頁要求先建立網頁應用程式部署，因此沙盒設定為以部署者執行、只有部署者本人可存取。畫面開始 OAuth 流程後，Google 提示備援電話最近有異動並要求本人驗證。已交接授權畫面，尚未確認授權或部署完成。本次無共享權限變更，跨帳號 ACL、停用、直接及繼承撤權與舊連結重開均未執行。探針本機測試 7 通過、0 失敗。進階判定維持 NO-GO。

### 2026-12-13 私人 Google 登入版

使用者另行授權以常用 Gmail 驗證基本身分，將會議保留為合成資料，範圍限 M0-B 私人測試。`demo/` 的私人模式採 Google OpenID Connect `openid email`。授權回呼驗證瀏覽器與請求綁定，以及 ID token 簽章、發行方、有效期限、audience 和指定的 Gmail。通過後開啟合成角色工作階段，所有會議資料沿用本機儲存，scope 限身分。

本機測試在 Node v24.22.3 執行 `node --test demo/*.test.mjs handoff/m0-b/probe/check.mjs`，25 通過、0 失敗。Chromium 用合成的 Google 回應驗證登入後回到原會議連結、顯示合成角色及登出後拒絕資料請求。共用桌面本機服務已啟動，等待測試 OAuth 用戶端與帳號本人登入。此測試只涵蓋可信身分鏈路的候選實作。Apps Script 的兩種執行身分、Drive 隔離與撤權仍待獨立測試帳號實測，原門檻及 NO-GO 結論維持。

| 檢驗 | 需求／案例 | 結果與證據 |
|---|---|---|
| 官方平台限制 | R01、R02、R23 | 已查閱 Apps Script Session、Web Apps、Drive 權限及配額文件，HTTP 200。有文件證據，實際帳號行為未測。 |
| 本機探針 | T01、T02、T30 的部分拒絕邏輯 | `node --test handoff/m0-b/probe/check.mjs`，Node v24.22.3，2026-12-13 UTC，7 通過、0 失敗。測試替身覆蓋操作者與執行者不同、空白身分、非成員、範圍外請求、下一次呼叫拒絕已停用成員、Drive 讀取失敗及錯誤設定。 |
| 個人 Gmail 真實操作者 | R01、T01、T40 | **BLOCKED**。兩種執行模式、部署者與兩名授權成員分開辨識、未登入及非成員行為待用獨立帳號查證。 |
| 實體 Drive 與範圍隔離 | R02、R22、R23、T02–T04、T44 | **BLOCKED**。已檢查三個合成檔的初始 ACL；應用與直接連結、兩套安裝、跨角色隔離、直接和繼承權限仍待實測。 |
| 應用及 Drive 撤權 | R01、R02、R22、R23、T30、T41、T44 | **BLOCKED**。尚未取得停用後下一次請求、舊連結與父層或群組授權撤除後的實際結果。 |
| 零來源、零 AI 主管會議 | R25–R27、T18–T22、T33–T39 相關步驟 | **NOT_RUN**。待前一關通過。後續文件、表格、定稿、兩種匯出、追蹤、10 人同編與 50 頁量測均未執行。 |

上述 7 例是探針的本機測試。已在 Drive 介面檢查 3 個測試檔的初始 ACL。Google 沙盒端點及跨帳號案例執行 0、通過 0、失敗 0。v1.2 的 78 個產品驗收案例均未完整執行。最新文件檢核通過 64 處本地連結及錨點，探針的 manifest 限於身分電子郵件與 Drive 唯讀範圍。

## 候選配置與風險

- **以部署者執行。** 執行身分是部署者。官方說明這類 Web App 認不出未自行授權腳本的使用者電子郵件，並指出同網域等例外。個人 Gmail 方案必須實證可信操作者，空白身分應拒絕。不得把執行者身分用作操作者。[Apps Script Session](https://developers.google.com/apps-script/reference/base/session) · [Web Apps](https://developers.google.com/apps-script/guides/web)
- **以登入者執行。** 執行者受自己的 OAuth 授權與 Drive 權限限制。即使可辨識操作者，若應用讀寫後端儲存需要將原始檔直接分享給一般成員，該配置視為不符合隔離門檻。須驗證身分與私有後端操作都成立。[Web Apps](https://developers.google.com/apps-script/guides/web)
- **Drive 撤權。** 文件說明父層權限通常向下繼承，不能靠移除子檔案的直接權限縮減繼承權限。撤權需由舊帳號重開應用與 Drive 舊連結實測；具較窄受眾的檔使用獨立私有儲存位置。[Drive 權限管理](https://developers.google.com/workspace/drive/api/guides/manage-sharing)
- **配額與選型。** 截至查核時，官方個人帳號表列每次執行 6 分鐘、每使用者同時 30 次、每指令碼同時 1,000 次。這些為平台表列額度，實際並行與輸出仍需測量。本次待選執行身分、OAuth、儲存分割與工具，未採購服務。[Apps Script 配額](https://developers.google.com/apps-script/guides/services/quotas)

## 第一關續測方式

1. 以一名部署者、兩名授權成員及一名非成員的獨立 Gmail 測試身分建立隔離環境。建立兩套安裝及私有合成檔，分別涵蓋一般共享、機密限制及後端私有儲存。使用限制為需登入的測試部署，比較以部署者與以登入者執行，分開記錄兩者結果。
2. 沙盒可使用 [最小探針](m0-b/probe/Code.gs) 與 [測試範圍設定](m0-b/probe/appsscript.json)。只在測試專案的 Script Properties 登錄 `M0B_ACTORS`，值為含 `email`（小寫）、`alias`（A1 至 A9）、`active`、`fixtures` 的 JSON 陣列。`fixtures` 按實際角色給定 `ordinary`、`restricted`、`privateStorage`。`M0B_ordinary_FILE_ID`、`M0B_restricted_FILE_ID`、`M0B_privateStorage_FILE_ID` 分別指向純文字合成檔，文字為 `M0B_ORDINARY_FIXTURE`、`M0B_RESTRICTED_FIXTURE`、`M0B_PRIVATE_STORAGE_FIXTURE`。在沙盒 Web App 以 `fixture` 選擇測試類型，探針僅回傳角色代號、執行身分相對結果及狀態，帳號、檔案 ID 與檔案內容不進證據。`drive.readonly` 僅供無正式資料的沙盒量測，正式 OAuth 範圍待選型驗證。
3. 由角色各自開啟應用與合成檔連結。記錄驗證時間、執行模式、角色代號、當下 ACL 類型、預期與實際。對一般成員，獲准的應用操作應成立，後端儲存檔直接開啟應被拒絕。跨空間、跨安裝、非成員與機密範圍的拒絕均需另測。先確認撤權前可讀，接著停用成員、移除測試檔直接與繼承授權，再用原帳號重開原連結。探針只驗有限的讀取路徑，寫入與實體撤權仍以實際沙盒檢查採證。
4. 第一關證據達標後，才驗零來源、零 AI 主管會議。保留最初會前內容與兩張表格、確認名單與同版結果，核對 DOCX／PDF 的逐格值、版次、跨頁、舊追蹤 ID，並記錄來源與 AI 呼叫數均為 0。結束時撤銷測試分享和測試部署、保留去識別化證據。若違反任何安全門檻，停止受影響配置並記錄重測條件。

本次成果僅包含 M0-B 探針、模擬檢查及受阻紀錄。現階段停止於 M0-B，執行身分與架構決策留待取得真實證據後判定。
