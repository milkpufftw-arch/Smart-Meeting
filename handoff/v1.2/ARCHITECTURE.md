# 技術候選與驗證重點

智慧會議系統 · 文件包 v1.2 審閱稿 · 2026-12-13 · M0-A

## 先驗個人 Gmail

首批使用者以個人 Gmail 為主，由發起人現有帳號持有主要資源。優先驗證以下 C 情境下的部署者與登入者兩種執行配置。禁止用前端自報身分或群體共用後端表。寄件者若無法符合實際操作人，降級為複製。排程備份另驗觸發器持有人、撤權與額度。日曆採人工加入，通知人工發送。

## 1. 目標及非目標

Google Apps Script（GAS）Web App＋Sheets＋Drive＋Docs 為首版優先候選。每個安裝環境獨立，安裝者是組織信任的管理者，不是外部開發者。無中央資料庫、無外部開發者主機、無 Vercel、無自動部署。GitHub 只保留程式及無機密開發文件、合成測試。前端以輕量 HTML/CSS/TypeScript 或 JavaScript 為候選，框架與工具版本由 M0 評估；不預先引入大型依賴。

```mermaid
flowchart TD
  U[授權 Google 帳號] --> W[組織自己的 GAS Web App]
  W --> A[身分與每次操作權限檢查]
  A --> S[會議與資料服務]
  S --> DB[組織私有 Sheets 結構資料]
  S --> F[組織私有 Drive 文件及索引]
  S --> D[Docs 正式文件生成]
  S --> N[半自動 Email 通知]
  R[選用的原始授權試算表] -.->|核准後唯讀| S
  U -->|直接上傳／授權開啟| F
  U -.->|核准的非機密素材及人工匯回| AI[組織核准的外部 AI]
```

圖為邏輯架構。GAS 不處理錄音二進位內容；上圖 U→F 是使用者透過 Google Drive 自己的介面。後續直接上傳可另行評估 Drive API，不屬於首版。

## 2. 部署身分決策（D01–D03，M0 核心）

| 候選 | 優點 | 風險／必要驗證 |
|---|---|---|
| A. 同 Workspace 網域、網域限定、以組織部署者身分執行 | 普通成員不必直接持有後端資料表編輯權，可集中控制工作流 | 真實 active user email 在不同情境可能空白；effective user 不等於操作者；部署者有高權限與配額集中風險，須信任、最小檔案範圍及隔離 |
| B. 以登入使用者執行 | Google 自身檔案權限較直接、各使用者授權 | 需逐人 OAuth；授權可能不完整；直接 Sheets/Drive 權限可能讓人繞過審閱或資料範圍；須證明資料分割及修改權符合需求，不可把全部後端表分享給成員 |
| C. 混合 Gmail／外部帳號 | 滿足跨組織或個人需求 | 網域限定及 active user 可用性不可假定；評估經 Google 驗證的身分與授權，若安全／費用／驗證政策不滿足則延後跨網域，勿改為匿名 |

同網域 A 僅供未來具該環境的組織評估。個人模式先限定本人。各配置尚無通過證據，不承諾直接適用。若無法可靠證明真實登入者、直接檔案隔離、維運者能力可接受、最小授權及撤權，M0-B 結論應為 NO-GO，停止 M1，重新評估其他後端（例如組織自持的資料庫）及費用，須重新批准。

官方說明：Web App 可選執行身分；`Session.getActiveUser().getEmail()` 依環境可能空白，尤其以部署者執行時，不能假設任何帳號都能辨識。OAuth token 不可傳給客戶端。不得把 `Session.getEffectiveUser()`、temporary user key 或前端輸入 email 當成當前使用者身分。跨網域若要另採驗證 ID token，必須完整驗證簽章、issuer、audience、expiry、可信帳號識別與當下成員資格；不在首版自行發明認證協定。明確拒絕匿名部署。

M0-B 證據：實際候選模式／網域／OAuth scope 表、至少兩個授權帳號及一個未授權帳號的測試、跨空間/直接連結/撤權測試、可信管理者及實體 ACL 對照，及書面 ADR（記錄選擇與理由，更新本檔）。

## 3. 模組及服務邊界（契約，非程式）

| 模組 | 職責 | 禁止 |
|---|---|---|
| UI | 路由、文件式區塊、待辦、確認狀態、錯誤訊息 | 把權限或定稿判斷只放前端 |
| Identity / Access | 取得經驗證身分、成員及操作授權 | 從使用者提交角色信任身分；拒絕前載入機密內容 |
| Meeting / Template | 會議空間、模板版本、參與者、單一有序工作文件及文字／表格區塊 | 每種會議寫一套邏輯 |
| Source / Snapshot | 選用核准來源、決定性統計、快照及資料缺漏；無來源不呼叫 | 任意 file ID 讀取、原始表回寫、AI 計算 |
| Materials | 附件索引、受控文件讀取／解析、來源 | 大型音訊中轉；公開連結 |
| AI Collaboration | 允許素材選擇、提示詞、匯回未信任草稿 | 自動外送、擅用 API、執行輸入的指令 |
| Review / Finalization | 凍結版、名單、審閱、最終版本、發布 | 期限前推定同意、將逾期記為主動確認、原版覆寫 |
| Tracking | 建立經核准事項、歷次回覆、結案 | 重複複製任務、直接修改歷史正式紀錄 |
| Search | 授權後查正式版本及索引 | 先搜尋所有機密內容再遮蔽 |
| Export / Notify | 組織內文件產生、預覽人工通知、配額處理 | 自動開放 ACL；通知內帶個案內容 |
| Storage / Audit | Sheets、Drive 的介面封裝、版本與操作索引、備份 | 紀錄機密原文或憑證到技術 log |

服務入口需統一做輸入大小與型別驗證、驗證登入者、查目前 ACL、檢查父子資源範圍、資料最小化與錯誤處理。建議回傳明確狀態：OK、AUTH_REQUIRED、FORBIDDEN（對外不暴露存在性）、INVALID_INPUT、CONFLICT、SOURCE_UNAVAILABLE、QUOTA_LIMIT、RETRYABLE、PARTIAL_FAILURE。UI 不輸出 stack trace、原始 file ID 或機密欄位到錯誤。ID 由伺服器生成，僅是資源索引非授權憑據。

### 單一工作文件與輕量編輯器（v1.2）

- 會議文件是應用層唯一工作視圖，meeting_id 對應有序議程／內容樹；底層可以分區存 Sheets metadata 與私有 Drive 結構檔，並非要求以同一實體 DOCX 或 Google Doc 作可編輯資料庫。不要建立各階段獨立編輯路由與同步作業。確認頁讀凍結版；回編輯仍是同一 meeting_id 的工作文件。原始資料與版本分存不等於使用者要管理多份文件。
- 核心文件引擎在 M2 優先做不含任何來源的文字／基本表格操作；M4 完成會中編輯、貼上、匯入、版本與衝突整合。M3 是可選資料來源 adapter，無設定時不讀來源、不建立假快照、不阻擋會議。內部 Sheets 儲存仍可使用。
- M0-B 以最小原型驗證候選編輯器（原生可控輸入或經核准的小型套件）、Word/Excel/Sheets 常見矩形表格貼上、繁中及換行、前導 0、增刪列欄、臨時議程排序、表格與文字匯出。優先本機打包、無外部 CDN／追蹤；不為仿 Word 追求完整排版或引進重型依賴。圖片先附件引用。詳細取捨記 ADR。
- 文字格式與表格 payload 採有限 schema，不直接信任 contenteditable HTML、clipboard HTML 或 DOCX 轉換輸出；以白名單解析／轉義、安全預覽及人工採用。來源表格以不可變快照呈現；AI 只回傳待採用候選，不對文件作任意 patch。

## 4. 實體資料分割

以邏輯表（DATA_MODEL.md）為基礎，而非一個所有成員共用的 Sheets：

- 控制區：安裝設定、使用者、成員關係、空間目錄、模板等；僅受信維運者管理，普通成員不直接存取。
- 會議空間資料：按最小共同授權群組建立私有資料表及附件資料夾；資料範圍不同則分檔／分獨立部署。單次會議或附件需更窄權限時不可放入較廣泛共享的檔案。
- 來源檔案：優先讀取不含個人識別資訊的統計表，以唯讀用途授權給經核准的執行身分；若底層 scope 不能限定單檔，應用層核准清單與受限帳號是必要防線。來源所有者需批准資料可帶入的目的地與欄位；可讀來源不代表可分享到會議。
- 正式文件：保留私有結構化凍結版（含完整內容樹），可由 Docs 生成可讀文件；DOCX、PDF 及歷史版放同等或更窄 ACL。正式文件可授權查閱者直接開啟，後端表與草稿不可因此分享。
- 機密空間：與一般行政資料物理分離；父資料夾不得繼承更廣成員。若部署者權限過廣且無法治理，機密資料須採獨立部署／另設可信維運者或延後真實使用。
- 備份與索引：同等或更嚴權限。復原不得把機密資料還原到公開位置。

此架構不主張 Google 帳號擁有者、部署者、Script 編輯者、Workspace 管理員絕對不可存取底層資料。必須明確組織信任範圍，避免把 UI 角色當成底層權限控制。外部程式碼維護者無常態存取權，但組織仍需審查更新，避免惡意供應鏈。

## 5. 寫入、併發與一致性

- 使用伺服器端 revision／expectedRevision 檢查。更新單一區塊需在短鎖內重新讀取版本、重新驗證操作者、檢查狀態並寫入；成功才回傳新版本。不同區塊可獨立更新；同一手動表格以整表區塊為衝突單位（包含列欄改動）。新增／刪除／移動／排序需檢查 document_structure_revision，在短鎖中驗證父子關聯、區塊存在性及權限；不可用舊編輯請求復活刪除區塊。送審前須一致取得有序內容及各區塊版本，凍結版保存實際值與順序。同區塊兩筆基於同版本寫入只能一筆成功，另一筆回 CONFLICT，保留未儲存文字供人工比對。
- GAS standalone Web App 可評估 `LockService.getScriptLock()`；`getDocumentLock()` 在非文件情境可能為 null。鎖只保護同 script 的協作程式段，不保護外部直接編輯或其他部署；因此後端資料表不開放成員直接編輯。不要在呼叫外部 API、匯出大型文件或等待使用者時持鎖。
- Sheets/Drive 非跨服務交易型資料庫。重要操作採唯一 request ID、階段狀態及可復原紀錄；如凍結版本檔建立、資料表提交、追蹤同步、文件匯出分階段完成。未成功提交不得顯示正式定稿。若定稿已提交但匯出失敗，狀態明示「已定稿／文件待重試」，不可重建決議。清除孤兒檔案須受控、不可誤刪已提交版本。
- 對重試檢查唯一鍵（會議＋版本、來源＋讀取請求、決議＋追蹤序號）；郵件送出與狀態記錄可能非原子，未知結果標 UNKNOWN，禁止盲目自動重寄，交紀錄者核對。
- 批次讀取範圍、以記憶體運算後批次寫入，避免逐格服務呼叫。非機密快取仍以 installation/space/user ACL 版本為範圍，撤權失效；不快取授權結果以取代當次檢查。不在 localStorage、URL query、瀏覽器分析服務保留機密內容。

## 6. 配額、效能與免費策略

截至本文件查核日 2026-12-12，Google 官方一般 GAS runtime 限制為每次執行 6 分鐘；同時執行限制每使用者 30、每 script 1000；UrlFetch 單次回應大小 50 MB。這些不是會議時長，也不是實際吞吐量保證。配額依執行身分及帳號而異，可能變動，M0 需重新查核。

- 首版每次操作以秒級完成為目標，避免高頻輪詢。自動儲存採 debounce（建議 2–5 秒、只有內容變更才儲存），失敗明確可重試；不承諾逐字同步。
- 長任務以時間預算（例如 4 分鐘預警、最遲 5 分鐘保存可續進度）與分批工作拆分；首版以人工續跑，不需長時間背景排程。不要假定觸發器不受日額度限制。
- 不搬移原始錄音；Word/PDF 及大型文字設定合適大小界線。Drive `files.export` 回傳大小上限為 10 MB（若採該 API），需明確失敗與拆分／人工匯出方案；禁止把部分輸出視為完整。
- 避免付費 AI API、專用伺服器或自訂網域；既有 Google 儲存、Workspace 授權、網路及既有 AI 訂閱仍可能有成本。配額不足以手動連結或分批替代，不自動升級。

## 7. 文件產出與 AI 外部協作

保留原始 DOCX；候選解析方式為經授權 Google Docs 轉換或經審查的本地解析，須測試表格、繁中、清單及格式損失。輸出使用單一凍結內容樹，按原順序呈現手動表格與選用來源表格；支援的矩形表格須保留列欄、文字／數字及表頭，不支援格式警示可取消。較寬／跨頁表格須有明確排版及可讀性驗收，不可默默裁切。拒絕含巨集或不支援內容，不執行檔案指令。凍結版以組織內檔案及內容 hash 保存，輸出 DOCX/PDF 均來自同版；不是數位簽章或不可竄改證明。

AI 不由 GAS 呼叫。素材包只在授權者主動選擇、分類政策允許時產生；內容與來源標籤同列。匯回純文字／經驗證的結構化資料，當作指定區塊草稿，保留人工編輯、表格、順序及已採數據；表格修改僅建議，需人工確認。外部 AI 不得自行取得 Drive 權限；敏感會議阻止素材包匯出。

## 8. 官方參考（查核日 2026-12-12；實作前重查）

- Google Apps Script [Web Apps](https://developers.google.com/apps-script/guides/web)、[Session](https://developers.google.com/apps-script/reference/base/session)、[Web app manifest](https://developers.google.com/apps-script/manifest/web-app-api-executable)：執行身分及存取設定。
- [Quotas for Google Services](https://developers.google.com/apps-script/guides/services/quotas)、[LockService](https://developers.google.com/apps-script/reference/lock/lock-service)、[Best Practices](https://developers.google.com/apps-script/guides/support/best-practices)：配額、鎖與批次。
- Google Drive [sharing and permissions](https://developers.google.com/workspace/drive/api/guides/manage-sharing)、[files.export](https://developers.google.com/workspace/drive/api/reference/rest/v3/files/export)、[upload guide](https://developers.google.com/workspace/drive/api/guides/manage-uploads)：檔案 ACL 及輸出限制。
- Google Sheets [Protect, hide & edit sheets](https://support.google.com/docs/answer/1218656)：保護及隱藏非保密機制。

來源僅支持平台特性，不能證明此專案通過安全或效能測試。


## 9. 文件審閱限制

M0-A 直接核對 Google API Discovery。官方指南頁遭 HTTP 403，前節查核日為原包記載，配額及帳號政策須於沙盒前重查。編輯器優先比較 Tiptap 開源核心與 ProseMirror，Lexical 作獨立對照，均待驗。
