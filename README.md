# 智慧會議系統｜Smart Meeting Workspace

## 新帳號接續與復原

智慧會議系統協助社福機構準備、共同紀錄、定稿與追蹤會議。現階段可從 `demo/` 執行合成資料版。

使用有儲存庫權限的新帳號，在新目錄執行以下指令。

    git clone --branch codex/ai-handoff https://github.com/milkpufftw-arch/Smart-Meeting.git
    cd Smart-Meeting
    git status -sb
    git rev-parse HEAD
    git ls-remote origin refs/heads/codex/ai-handoff

核對最後兩個指令的 SHA 與交接回報。分支若已前進，先用 git log 確認歷程。若只有 ZIP，解壓至空目錄閱讀，恢復 GitHub 存取後再與新 clone 比對。寫入權限由新帳號另行取得。

依序閱讀 [AGENTS](AGENTS.md)、本頁、[專案狀態](PROJECT_STATUS.md) 和 [更新紀錄](CHANGELOG.md)。根目錄保留 v1.1 基線。後續成果見 [M0-A 報告](handoff/M0-A.md)、[v1.2 導覽](handoff/v1.2/README.md) 及 [39 項決策](handoff/v1.2/PRODUCT_REQUIREMENTS.md)。

完成上述 Git 核對後，請查閱 [專案接手確認報告](handoff/TAKEOVER.md) 與 [M0-B 技術驗證紀錄](handoff/M0-B.md)。Google 沙盒的部署者端點仍待 Google 驗證與授權。

## 執行合成資料版

使用 Node.js 22 以上版本，無須安裝套件。在專案根目錄執行 `node demo/server.mjs`，用同一台電腦的瀏覽器開啟 `http://127.0.0.1:3000`。

1. 在「會議空間」開啟「十二月主管會議」，編輯、排序議程與文字區塊，插入或貼上矩形表格。點「開始會議」會保留會前快照，並延續同一份工作文件。
2. 用預設的模擬紀錄者身分送審。從右上角切換模擬身分，可依名單確認本版或提出修正。修訂與重新送審使用新版本，逾期未回覆與主動確認分列。由主持人或紀錄者手動定稿。
3. 從「歷史紀錄」開啟已定稿的會議，按「下載 Word」取得 `.docx`，或開啟「列印／存成 PDF」版面。按版面上方的列印按鈕，再於瀏覽器選擇「另存為 PDF」。兩種格式都使用同一份凍結版本，包含議程、表格、確認結果及定稿時列出的追蹤事項。
4. 到「追蹤事項」更新進度。建立下一場會議時勾選帶入未結案事項，即可沿用原編號。
5. 「系統設定」目前可試填 `demo-` 開頭的資料夾代號、`.test` 等保留網域的模擬帳號，以及預設確認期限。正式 Google 資料夾、成員帳號和存取授權待串接驗證後使用。

資料存在 `demo/.data/`，該目錄排除於 Git。使用 `DEMO_DATA_DIR` 指向另一個空目錄可載入乾淨的合成資料；同一資料目錄由單一伺服器程序使用。`PORT` 可選擇本機埠號。模擬身分只用於試走角色操作，部署或處理真實資料前仍須完成 Google 身分與 Drive 權限驗證。

執行驗證 `node --test demo/workspace.test.mjs handoff/m0-b/probe/check.mjs`。

新對話可貼入以下指示。

> 從 Smart-Meeting 的 codex/ai-handoff 分支接續，先讀根目錄三份管理文件、核對遠端 SHA 及未提交變更，依 PROJECT_STATUS.md 回報進度與待辦，等待我指定下一階段。

---

> 下方保留 v1.1 交付時的歷史內容。現況以本頁上方及根目錄 PROJECT_STATUS.md 為準。

> 開發文件包 v1.1 · 2026-12-12（民國 115 年）  
> 狀態：產品規格基線，僅文件交付；尚未實作、測試、建立 Repository 或部署。

## 1. 產品目的

以社福機構、非營利組織的實際會議為出發點，將會前準備表和會議紀錄整合為同一份持續編輯的智慧會議文件，讓文字、臨時表格、選用服務量資料、會議素材、確認與下次追蹤自然延續。不是視訊平台、一般專案管理平台，也不是第一版就建置完整 AI 知識庫。

核心價值：資料一次登錄、多次使用；沿用 Cisco／Webex、Word 和 Google 雲端工具；AI 是輔助而非專業判斷者；資料由使用者／組織持有；零新增固定費用為目標，而非保證所有服務永遠免費。

## 2. 目前決策

- 五種主要會議使用共用引擎與不同模板；先用一個非機密主管會議的虛構資料做端到端驗證。
- 第一版只有五個主入口（我的首頁、會議空間、追蹤事項、歷史紀錄、系統設定），每場會議三個工作階段（會前準備、會議紀錄、確認定稿）。
- v1.1 已確認：單一會議文件；任一議程可臨時插入／修改表格及文字；來源試算表完全選用。無來源也能完成全流程。已設定來源才採既有結果讀取＋簡單統計，唯讀、可核對並保存快照。
- Google Apps Script＋Sheets＋Drive＋Docs 為優先候選，自主部署，需通過 M0 身分、權限、文件匯出與並行驗證。不要先行定案執行身分或 OAuth 方案。
- 個人與組織以獨立安裝區分，非集中式 SaaS；第一版先在本組織驗證。涉及兒少個資的宿舍模板可先以假資料測試，通過額外門檻才允許真實資料。
- 錄音直接上傳到組織自己的 Drive，系統只管理受控連結／索引；不經開發者主機或 Apps Script 中轉大型音訊。
- AI 首版採組織核准的外部工具協作（素材包＋提示詞＋人工匯回），可完全手動；機密資料預設不得匯出給外部 AI。不是內建轉錄／API。
- 半自動通知、區塊協作、基本搜尋及同一會議空間追蹤；跨層級工作流、語意搜尋等延後。

## 3. 文件導覽

本次 v1.1 為文件規格修訂，取代 v1.0 文件包；產品目標版本仍稱 V1.0，沒有可執行版本或資料遷移。需求 R01–R24 保留編號並更新，新增 R25–R27；測試 T01–T32 保留編號，新增 T33–T39。詳細變更見 [CHANGELOG.md](CHANGELOG.md)。

| 文件 | 使用時機 |
|---|---|
| [AGENTS.md](AGENTS.md) | Codex 每次任務首先閱讀：範圍、禁止事項、交付紀律 |
| [PRODUCT_REQUIREMENTS.md](PRODUCT_REQUIREMENTS.md) | 需求基線、五種會議、功能及驗收 ID |
| [CODEX_DEVELOPMENT_PLAN.md](CODEX_DEVELOPMENT_PLAN.md) | M0-A 文件審閱、M0-B 可行性、M1–M8 里程碑、開發提示詞 |
| [ARCHITECTURE.md](ARCHITECTURE.md) | 技術候選、執行身分、儲存與服務邊界、併發與失敗復原 |
| [DATA_MODEL.md](DATA_MODEL.md) | 邏輯資料表、欄位、版本、權限分割與統計規則 |
| [SECURITY.md](SECURITY.md) | 威脅模型、權限矩陣、機密與 AI、事故與上線門檻 |
| [UI_UX_GUIDELINES.md](UI_UX_GUIDELINES.md) | 五入口、三階段、手機及桌面互動 |
| [TEST_PLAN.md](TEST_PLAN.md) | 可重複的測試案例、測試資料、通過門檻 |
| [DEPLOYMENT.md](DEPLOYMENT.md) | 未來自主安裝、隔離、更新、備份與回復規劃 |
| [ROADMAP.md](ROADMAP.md) | 第一版邊界、V1.5／V2／V3 延後功能 |
| [PROJECT_STATUS.md](PROJECT_STATUS.md) | 目前狀態、尚待決定事項、交接模板 |
| [CHANGELOG.md](CHANGELOG.md) | 文件及未來產品版本變更 |

## 4. 如何交給 Codex（目前僅規劃）

1. 解壓縮，把 13 份 Markdown 保留原檔名，日後放在你選定的本機專案根目錄。`AGENTS.md` 應位於根目錄；尚未建立 Repository。
2. 先閱讀 `AGENTS.md`、`PROJECT_STATUS.md` 及 `CODEX_DEVELOPMENT_PLAN.md`。執行 M0-A 的文件審閱提示詞。
3. 核對尚未確認的完整會議文件、臨時表格樣本、Workspace 帳號型態、安全規範及有需要才提供的資料來源；不必把會前與會後拆成兩檔。
4. 待你另行批准 M0-B，才可在隔離測試環境做虛構資料技術驗證；不得自動進入 M1 或正式部署。
5. 每次只處理一個獲准里程碑，保存測試證據與決策，再由你確認是否前進。

### 第一個提示詞（可複製）

> 先閱讀根目錄 AGENTS.md、PRODUCT_REQUIREMENTS.md、CODEX_DEVELOPMENT_PLAN.md、ARCHITECTURE.md、DATA_MODEL.md、SECURITY.md、TEST_PLAN.md、PROJECT_STATUS.md 及其餘文件。僅執行 M0-A：檢查文件一致性、列出待確認問題、提出 Google Apps Script 身分與權限驗證方案，以及最小非機密主管會議端到端測試方案（先無來源，測單一文件、臨時表格、貼上、匯出及衝突，再測選用來源）。請區分已確認需求、暫定設計、待驗證假設。不要寫系統程式、建立或修改 GitHub Repository、呼叫正式服務、使用真實兒少資料、建立雲端資源或部署。先提交審閱結果，等待我的下一階段指示。

### 開發參考樣本（分階段提供，不是啟動 M0-A 的前提）

先提供一份非機密或合成主管會議完整文件，最好含提案中的臨時表格；若要自動讀取，再提供代表性合成試算表及統計定義。其餘四類會議各一份完整文件，按開發需要提供。宿舍樣本優先完全虛構。無需另做會議準備表、會後紀錄兩份，也無需為每類會議製造試算表。樣本不進 Git；原檔留在組織自持空間，檢查隱藏欄頁、公式連結、文件中繼資料、留言與修訂紀錄。

## 5. 文件維護

PRD 為產品範圍基線，SECURITY 為安全硬門檻，CODEX_DEVELOPMENT_PLAN 為階段性授權邊界。若互相衝突，停止受影響工作、記錄差異並提請使用者決定，不以自動擴充方式解決。名稱 `npo-smart-meeting` 僅為建議，未建立任何遠端資源。授權條款尚未選定，不宣稱已採任何開源授權。
