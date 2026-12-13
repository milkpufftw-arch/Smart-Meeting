# 資料關聯與版本契約

智慧會議系統 · 文件包 v1.2 審閱稿 · 2026-12-13 · M0-A

## 1. 共通規格

- 一個安裝對應一個個人或組織的資料控制邊界；`installation_id` 為識別碼，不是授權憑證。每場會議只有一個可編輯工作文件（以 meeting_id 識別），版本快照不是另一份可編輯文件。所有空間資料具 `space_id`，單次會議資料具 `meeting_id`，伺服器驗證父子關聯。不得只依列號或試算表位置辨識記錄。
- 主鍵由伺服器生成不重複 ID（UUID 或等效）；外鍵需驗證同安裝及範圍。所有可變資料具 `revision`、`created_at/by`、`updated_at/by`（下列欄位未重複列出）。刪除採停用／受控刪除與稽核，不因軟刪除而永遠保留已到期個資。
- 時間儲存 ISO 8601 UTC；介面 Asia/Taipei；只有日期的期限 `YYYY-MM-DD` 視為當地日期，不做 UTC 轉換。民國年僅顯示；統計期間採開始日（含）與結束日（不含）明確規則。區別 null、空字串、0、未提交、讀取失敗。
- 文字、數字、布林、日期、列舉、有限大小 JSON 等欄位需驗證；使用者文字以安全純文字寫入，避免 Sheets 公式注入；匯出時轉義。禁止原始錄音、整段超長逐字稿、OAuth token 存儲存格。大文字、凍結版本與附件使用私有 Drive 檔案及引用；大小上限於 M0 實測。
- 先前討論的 12 張主邏輯表保留，為滿足名單、版本、歷次回覆及通知防重複，細分 4 張子表，共 16 張。這些是邏輯實體，不等於 16 個對普通成員共享的分頁。v1.2 沿用 16 張，不另建表格資料庫；文字與表格的最小內容契約由 MeetingSections 承載，詳細見 §4。

## 2. 控制區與關聯欄位

| 表名／主鍵 | 核心欄位（型別） | 約束與說明 |
|---|---|---|
| Users / user_id | installation_id; auth_subject(string, 選用；如使用經驗證的穩定識別); verified_email(string); display_name(string); status(active/disabled); admin_flags(json) | Email 僅來自可靠驗證，正規化且唯一；不信任 UI。帳號變更依管理流程重綁，禁用立即失效。 |
| MeetingSpaces / space_id | installation_id; title; kind(enum: supervisor/region/program_group/program/dorm/custom); template_id; classification; storage_ref(private); status; default_reviewer_rule; default_link; ai_policy | 控制區索引只供受信後端；空間名稱及存在性對無權者不洩漏。 |
| Memberships / membership_id | space_id; user_id; role(space_manager/member/reader/announcer); active; valid_from; valid_until(nullable) | space_id＋user_id＋role 唯一；跨部門布達角色預設只可提交指定區塊，不得因此閱覽全部內容。 |
| Templates / template_version_id | template_id; space_id(nullable for built-in); name; version(int); section_defs(json/ref); ai_rules(json/ref); active; created_at/by | template_id＋version 唯一。區塊定義見 §4；版本不可覆寫，既有會議固定版本。 |

安裝層設定（不是使用者可直接讀取的資料表）：schema_version、installation_id、timezone、可信資料分區目錄、允許來源與核定政策、部署設定、維運責任人、機密及 AI 政策。組織控制的 Script Properties 或受限設定檔只存必要設定，不用來存大量資料／秘密；憑證管理依 SECURITY.md。

## 3. 空間資料：會議、審閱、附件、追蹤

| 表名／主鍵 | 核心欄位 | 約束與說明 |
|---|---|---|
| Meetings / meeting_id | space_id; template_version_id; title; starts_at; ends_at; preparation_due; review_due; period_start/end(nullable as a pair); document_structure_revision(int); mode(online/in_person/hybrid); meeting_link; classification; state; current_draft_revision; review_version_id; final_version_id; prior_meeting_id; finalization_status | 會議狀態見 §5，開始／結束與期限校驗；無來源可無統計期間，選用來源按其規則驗證期間；document_structure_revision 為順序及結構的併發版本；不複製上次實際內容，只複製設定與未結案引用。 |
| MeetingParticipants / participant_id | space_id; meeting_id; user_id; roles(json: host/recorder/attendee/reader/announcer); attendance_status; required_review(bool); prep_status; active | meeting_id＋user_id 唯一；空間資格與單次角色都需核對；送審時名單凍結。 |
| MeetingSections / section_id | space_id; meeting_id; section_key; parent_id(nullable); node_kind(agenda/block); section_type; classification; content_kind(nullable for agenda; heading/paragraph/list/manual_table/snapshot_table/attachment_ref/tracking_ref); title(nullable); sort_order; created_stage; last_edited_stage; content_payload(ref/json, nullable for agenda); assigned_user_id(nullable); author_id; source_refs(json/ref); snapshot_refs(optional); submission_status; revision | 唯一工作文件中的議程容器與有序內容節點；section_id 為穩定 ID。會前原始內容與重要修訂歷程另存私有快照，不建平行可編輯 stage 副本；同區塊版本檢查，結構變更檢查 document_structure_revision；父子 ACL 與分類不得放寬。 |
| DataSources / source_version_id | space_id; source_id; version; file_id(private); sheet_id; sheet_name_hint; range_spec; header_signature; method; mapping; filters; metric_id; definition; unit; aggregation; source_owner_approval; target_audience; classification; enabled; verified_at/by | 來源設定版本化，唯讀；白名單限定檔案、範圍、可讀欄位及目的地，非任意讀檔服務。 |
| DataSnapshots / snapshot_id | space_id; meeting_id; source_version_id; metric_id; period_start/end; fetched_at; status; result_json/ref; source_coordinates; definition; unit; quality_flags; request_id; confirmed_at/by; supersedes_id | 新讀取建立新快照，不修改已採版；失敗結果不得填 0。跨來源合計附子快照 ID。 |
| Attachments / attachment_id | space_id; meeting_id; section_id(nullable); kind(recording/transcript/notes/reference/export); file_id(private); filename; mime; byte_size; classification; source_label; status; original_id(nullable); retention_until(nullable until policy approved); added_by/at | 錄音為受控 Drive 索引；解析產物與原件分開；權限、檔案類型、大小及保存期限受控；連結不是權限。 |
| MeetingVersions / version_id | space_id; meeting_id; version_no; kind(preparation_checkpoint/meeting_end/before_ai/before_restore/review/final); immutable_content_ref; content_hash; snapshot_ids; roster_snapshot(ref/json, nullable for checkpoints); source_refs; parent_version_id; source_review_version_id(nullable except final); created_at/by; review_policy; release_status; exported_file_refs; request_id | meeting_id＋version_no 唯一；會前 checkpoint 不計為審閱或正式版；凍結內容不可覆寫；狀態／輸出索引可追加；新送審版必須重新確認；最終版記錄所採 review_version_id。 |
| Reviews / review_id | space_id; meeting_id; version_id; user_id; status(confirmed/correction_requested/pending/withdrawn); comment; section_id(nullable); submitted_at; request_id; supersedes_id | append-only 事件。每版每人以最新有效回覆計算，不跨版繼承；修正建議可指定段落；未回覆由凍結名單差集求得，非已確認。 |
| TrackingItems / tracking_id | space_id; origin_meeting_id; origin_final_version_id; origin_section_id; kind(decision/task/followup/professional_support); title; description; owner_user_ids(ref/json); collaborators(ref/json); due_date(nullable); reply_meeting_id/date(nullable); state; closed_at/by; request_id; classification | 同空間唯一事項；AI 草稿不直接建正式項；原始來源鍵＋序號唯一防重複。沒有負責人／期限則標待確認（可無期限）；逾期為衍生警示。 |
| TrackingUpdates / update_id | space_id; tracking_id; related_meeting_id(nullable); response; old/new_state; revised_due_date(nullable); owner_change(nullable); change_reason; update_at/by; result_ref | 逐筆追加，禁止改寫歷次會議；如調整負責人／期限需授權並記原因。 |
| AuditLogs / audit_id | space_id(nullable for installation events); meeting_id(nullable); actor_id; action; resource_type/id; result; at; request_id; old/new_revision; reason_code | 只存必要操作 metadata，無原文、個案姓名、憑證或完整請求；機密事件索引也需隔離。 |
| NotificationBatches / batch_id | space_id; meeting_id; purpose; recipient_ids(ref/json); template_version; request_id; status; sent_at; per_recipient_result(ref/json); actor_id | 預覽及人工送出，記錄成功／失敗／UNKNOWN；同 request_id 不盲重寄。郵件內容限必要連結及非敏感說明。 |

## 4. 區塊、統計及 AI 資料契約

### 模板區塊定義

每個 `section_def`：section_key（穩定鍵）、title、type（text/table/report/announcement/proposal/decision/task/observation/assessment/supervision/reflection，僅議程用途，不限制可插入的內容類型）、order、allowed_contributors、required、default_classification、source_bindings（選用，可為空）、ai_rule（verbatim/polish/summary/context/structured/education/none）。模板不自行新增機密讀取權。觀察需保留作者及日期；同一少年用受控識別碼，非一般可搜尋姓名。

### 單一文件與內容區塊契約（R25–R27，設計規格，非程式）

- `Meetings.meeting_id` 同時代表唯一邏輯工作文件。文件最上層為有序 agenda 列表（parent_id 為 null）；agenda 底下可排列 block 或次級 agenda（首版深度上限建議 2 層，M0 驗證）。同一父節點按 sort_order 與穩定 ID 排序；新增臨時議程由伺服器建立唯一 ID，移動不改 ID；避免循環、跨會議 parent 或重複引用。模板的 section_key 可重用作分類但不是唯一實例識別；同一模板區可有多個表格。人工內容不需任何 source_version_id 或 snapshot_id。
- `created_stage` 與 `last_edited_stage` 只記錄時間脈絡；切換三階段不複製內容、不切換 document ID。會議開始時保存不可變 preparation_checkpoint（含當時完整有序內容及已採快照，無來源為空集合）；若直接建立會中／事後會議，明示沒有原始會前資料，不補造。後續重要修訂以受限 Drive 歷程檔／AuditLogs 的版本索引追溯，稽核表不保存原文。送審及正式版保存完整內容而不只保存會變動的指標或表格引用；正式版更正時不重設原會前 checkpoint。
- `content_payload` 依 content_kind 驗證；短內容可安全序列化，長文字或表格存私有 Drive 資料檔，後端表只保存受控引用與版本。M0 決定大小限制、實體存放方式、必要的分批儲存及復原。不得直接把不可信 HTML／公式寫入 Sheets 或在瀏覽器執行。

| content_kind | 最小資料契約 | 行為 |
|---|---|---|
| heading / paragraph / list | text 或有限格式 runs（text、bold、italic）；heading level 或 list kind | 白名單格式、換行與純文字；標題和列表可直接編輯 |
| manual_table | row_ids[]、column_ids[]、cells 二維矩形純文字矩陣、header_rows(0/1)、caption(選用) | 文字／可見數值、空格、換行；保持前導 0；以穩定 row/column ID 增刪指定列欄；至少 1×1，不做公式與合併格 |
| snapshot_table | snapshot_id、選用顯示設定 | 指向已採不可變快照；只讀數據；另加手動說明或複製為標示來源的 manual_table |
| attachment_ref / tracking_ref | 已授權 attachment_id 或 tracking_id | 每次驗權及分類；版本保存當時可見摘要，連結不授權 |

矩形表格範例（虛構）：表頭「區域｜培訓主題｜場次」，內容「北區｜創傷知情｜3」「中區｜家庭處遇｜2」。另一表格可插入同議案之後，不能把兩張表誤合併。匯入 Word／Excel／Sheets 的表格以受控純文字或白名單表格資料轉換；先預覽支援範圍，合併格、巢狀表格、公式語意或圖片有損時明示且可取消。不得以空字串掩蓋匯入失敗。

結構操作（新增、刪除、移動、排序）需帶 expected document_structure_revision；更新單一 block 需帶 expected block revision 且確認仍存在於當前文件。表格列欄修改以整表 block revision 做原子邏輯更新，不做同表逐格並行合併。競爭時保留未儲存的本機當前畫面內容供授權者比對；刪除與編輯競爭不得復活已刪區塊。保存及送審時檢查完整樹、順序、尺寸、ACL、版本及快照引用。凍結版的 canonical 內容需包含有序樹、表格值／表頭、文字格式、附件索引、快照值及名單（如適用），hash 涵蓋所有採用內容；搜尋與輸出依該凍結版，不能從可變工作文件重建。

### 來源設定及決定性統計

| 讀取方式 | 設定 | 核對／失敗處理 |
|---|---|---|
| FIXED_CELL / RANGE | 試算表 ID、分頁 ID、指定 A1 範圍、預期資料型別及表頭錨點 | 數字、文字或表格可預覽；表頭／格式漂移暫停 |
| MONTH_COLUMN | 固定列鍵／指標鍵、表頭列、月份格式、年份及期間 | 不猜相似欄；找不到或重複月份則失敗待確認 |
| FILTER_AGG | 明確表頭、日期欄、條件列、聚合欄、方法 COUNT_ROWS/SUM、單位 | 先驗證日期與數值；空值及無效列列警示；不任意忽略或填 0 |
| MULTI_SOURCE | 已確認子指標 ID、期間、定義、單位、可加性 | 口徑不一致、重疊母體、任何必要來源缺漏時不產生正式合計 |

首版不自行跨表去重個案；若業務需要唯一人數，優先讀原有已核對統計。若穩定授權去重鍵與計算規則尚未證實，僅呈現各區數字並警示，不合計。不得為了統計複製完整個案資料庫。

示例（完全虛構）：來源 A 的統計表指定 `B3=185`（本月服務人次）；來源 B 的明細表以日期範圍＋服務類型 SUM 得 `142`；相同統計期間、服務人次口徑、可加性已確認後合計 `327`。若 B 權限失效，A 仍可顯示 `185`，合計標「未完成」，不是 `185` 或 `0`。若兩者為服務人數，則不直接加總。

無來源會議可有零筆 DataSources / DataSnapshots；不建立空假來源。快照記錄：數值、單位、期間、來源 ID／座標（內部可追溯，依權限顯示）、來源版本、抓取時間、確認者、警示；會前可重抓，送審固定所採快照。正式版只讀自己的快照，原表改變不影響歷史。

### AI 外部匯入的資料契約（僅規格）

素材包：meeting_id 的本次受控標識、模板版本、允許的有序區塊內容及 ID、允許的手動表格、已採數據（不可改，可為空）、來源標籤（如「筆記 A 第 3 段」）、AI 整理指令、禁止事項。外部不必要的 Google file ID、帳號及可識別資訊不要包含。機密政策禁止時無素材包。

匯回結果允許純文字逐段貼回，或經 M5 驗證的有限結構（section_id、draft_text、source_labels、uncertainties、proposed_decisions、proposed_tasks、table_change_suggestions〔文字建議，非執行操作〕）。任何 JSON、文字、連結均是不可信資料；未知或越權 section_id、來源標籤不存在、超長、格式錯誤或數據矛盾提示人工檢查。不執行模型提供的命令、URL 或 HTML；不得將匯入自動視為決議。匯回不得自動覆寫表格、刪除區塊或改動順序；套用文字候選時核對目標 section_id、權限與 revision。

## 5. 狀態機及正式版本

會議狀態：DRAFT → PREPARING → IN_PROGRESS → EDITING → REVIEWING → FINALIZED。允許經授權把 REVIEWING 退回 EDITING（舊審閱版保留）；重新送審產生新 review 版及新名單；首版採最簡單安全規則：任何送審內容變更都須整版重新確認。正式更正採新草稿／審閱／正式版本；舊版在歷史中仍可查（依法或政策刪除除外），指定目前有效版本。

送審時由紀錄者核對原定名單、增減理由、閱讀資格及截止時間。凍結版本、名單、時區與截止時刻。每人每版取最新有效事件，重試依 request_id 去重。主動回覆與期限衍生結果分開顯示，逾期視為同意不代填本人回覆或簽名。修正意見未處理、名單成員失去資格或資料品質阻擋時禁止定稿。內容、名單變動退回編輯，重送新版、重算期限並保留舊證據。全員提前確認或其餘無回覆者已屆期，須由主持人或紀錄者手動定稿。個人安裝由本人核定。追蹤尚未完成不阻擋存檔。

建議以伺服器時間判定屆期，畫面採臺北時間。寄送失敗、結果不明、撤回、截止後新意見及送審後改期的例外政策待核定。驗證時先將送達異常列人工核對，避免誤判同意。

提交順序（概念）：準備凍結內容與 ID → 權限及狀態重查 → 提交唯一正式版本指標 → 同步經人工核定的追蹤項 → 匯出 Word/PDF → 對外明示成功／部分待完成。已正式提交的版本不因匯出失敗回滾內容；追蹤／匯出可按原 ID 重試。

追蹤狀態：UNASSIGNED、OPEN、IN_PROGRESS、BLOCKED、WAITING_REPLY、PAUSED、DONE_PENDING、CLOSED、CANCELLED；可在首版 UI 合併顯示。逾期＝有截止日且未結案且當地日期逾期，不另設互斥狀態。專業支持項目使用「待了解／持續觀察／共同討論／階段評估／調整或結束追蹤」文字，不做個案完成率或排名。

## 6. 分檔、索引、資料生命週期

| 資料區 | 建議物理位置 | 存取 |
|---|---|---|
| 安裝控制區 | 獨立私有 Sheets/設定 | 可信維運及後端 |
| 會議空間 | 按共同 ACL 分割的 Sheets | 後端代理；普通成員不共享原始表編輯權 |
| 原始／正式文件 | 組織 Drive 私有資料夾、必要時獨立安全區 | 按會議或附件權限，禁止公開 |
| 機密服務 | 獨立 ACL 及必要時獨立部署 | 受信機密管理者及明確授權服務人員 |
| 搜尋與備份 | 同等／更嚴權限，分區索引 | 先驗權再讀取；撤權與到期刪除同步 |

保留資料最小化，保存期限由組織核定；附件／逐字稿／備份／AI 匯入資料各自設定，未制定政策不得導入真實機密。備份及匯出須包含 schema_version、版本與外鍵關聯，能在新隔離環境復原；不可在 Git 或公開目錄存資料。


## 7. 既有 16 實體的擴充設計提案

下列邏輯集合可用受控引用分存。物理分表、容量及併發策略待驗。

| 歸屬 | 新增資料及關聯 |
|---|---|
| Users、Memberships | 申請狀態、審核人與時間、空間建立者、成員有效期。申請待審獨立於有效成員。 |
| MeetingSpaces、Templates | 預設期限、錄音持有模式、類別保存政策、備份排程、輸出模板版本及各層提示詞。 |
| Meetings、MeetingParticipants | 本次期限與提示詞覆寫、原定名單、會前回覆、實到、列席／代理關係分列。 |
| MeetingSections、MeetingVersions | 原作者、原文、逐次修訂與還原來源、跨場引用、歷史統計期間、轉發來源／目標與核准內容。補充會後、AI 採用前及還原前快照類別。 |
| Reviews、NotificationBatches | 連結同一 review_version_id。記錄截止時間、主動事件、逾期衍生結果與判定時間、各收件人通知狀態及實際寄件者。 |
| TrackingItems、TrackingUpdates | 多人 ID、來源正式版＋區塊＋事項序號唯一，回覆追加。介面映射待追蹤、追蹤中、已結案。 |
| DataSources、DataSnapshots | 來源可空，保存採用方式、子快照 ID、規則版本、輸入摘要、調整理由及核對人。 |
| 宿舍空間私有名單 | 空間＋少年識別碼連結議程，分別保存入住區間、暫離區間／原因、續追狀態。顯示只取必要代號或核准姓名。 |
| Attachments、AuditLogs | 檔案持有人、ACL 核對時間、保留期限、備份清冊、到期處理及還原事件。索引區分已備份原件與僅有連結。 |

依空間保存規則版本。統計以臺北當地日曆日取入住區間與統計期間交集。預設入住、離宿當天均計，離宿後次日起停止。持續入住計至核算截止日。依規則篩選應扣暫離區間，先裁切於有效入住日，再取日期聯集。原始人日減扣除日數再加有理由的人工調整，超出合理範圍須核對。例 12/10～25 共 16 日，扣 12/12～14 與 12/14～15 共 4 日，結果 12 日。離宿續追與人日計算分開。
