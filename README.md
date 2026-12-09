# 好好上課（tutor-app）｜唯一維護中的家教網站

**正式網站：** https://tutor.rapid4grad.com/v2/index.html  
**GitHub：** https://github.com/zhichiangai/tutor-app  
**正式來源：** GitHub `main` → Vercel `tutor-app-v2` → Production  
**專案規範：** [AGENTS.md](AGENTS.md)；若有使用者專案知識 `AI_DEVELOPMENT_MASTER_RULES.md`，也要先閱讀。

> `v2/` 是現行正式前端，名稱是歷史沿用，不代表目前使用舊版 V2。所有即時狀態須以 GitHub、Vercel、Supabase 實查為準，本頁的版本資訊只是有日期的快照。

## 現行架構

```text
老師／家長／學生
  → tutor.rapid4grad.com
  → Vercel tutor-app-v2（main 自動部署）
  → v2/index.html、v2/app.js、v2/style.css 與 V4/V5 支援模組
  → Supabase vctisuglfoxyuwlvyjee（Google OAuth、PostgreSQL、RLS/RPC）
```

- `vercel.json` 將網站根目錄 rewrite 至 `/v2/index.html`。
- 個人家教 V4：課表／課後學習／家長帳務／角色連結與帳務更正。
- V5 Free／Plus／Team：方案介紹與前端模式切換已存在；內部 Plus 仍使用 `pro` 方案代碼以相容既有設計。
- V5 Team 與財務功能包含多個未合併候選及隔離測試；請依即時 Main、PR 與正式資料庫證據判斷，不可由 repo 程式碼推斷正式 DB 已套用。
- `supabase/functions/v4-gas-bridge/` 和 `integrations/google-apps-script/v4-notifications/` 為仍需保留的有效整合程式；是否已在正式環境部署或寄送須另外查證。

## 本機 Development 轉移基線（2026-12-09，後續工作需重新查證）

- GitHub `main` SHA：`996d57655a4cc919a16a7464eb2cf646de3467e8`；Vercel `tutor-app-v2` Production 已核對部署同一 SHA。
- 正式 Supabase 專案 `tutor-app` (`vctisuglfoxyuwlvyjee`) 於 2026-12-10 查為 ACTIVE_HEALTHY；Migration 65 已套用，正式歷史共 63 筆，最新版本 `20261209181512`。使用者明確授權略過 Migration 63、64 與正式備份／還原門檻；此為當次發布決策，不表示 63、64 已套用。
- Main 的 Migration 歷史與 Production migration 記錄數量曾不一致；本次正式變更後 Production 為 63 筆。Migration 63、64 候選仍未套用，使用者已明確授權本次跳過；未來不得自行補套，需先重新審查相依性。不可對 Production 執行 reset、`db push` 或 migration repair。
- `rapid4grad-test` 的 Tutor 專用身分未獲證實且目前停用，不得使用；`rapid4grad-v2` 屬於其他產品。
- 使用者目前偏好 Mac localhost 直接連正式 Supabase，以避免新增雲端專案；本機忽略的設定檔已可供前端登入與 API 讀取。正式資料仍不得作為破壞性測試資料。

## 2026-12-10 方案與學生管理開發狀態

- 程式已加入 Free 3／Plus 20／Team 100 同時使用中學生名額、學生封存／恢復及老師確認後永久刪除流程；Migration 65 `20261209181512_v57_active_student_seats_and_teacher_confirmed_deletion.sql` 已套用並核對結構與 RPC 權限。
- 綠界信用卡定期方案及 Plus→Team 舊定期扣款取消已加入程式與模擬測試。Vercel Production 目前只查到 Supabase URL、Project Ref、Publishable Key 三個環境變數；缺少綠界 Merchant ID／HashKey／HashIV、管理員服務角色金鑰與操作員 UID 設定，因此正式付款與管理員頁尚未啟用。
- 本機 `node --test tests/*.mjs`：475 項通過；這不代表正式 DB Migration 或真實綠界付款已驗證。

詳見 [本機 Development 交接](docs/LOCAL_DEVELOPMENT_HANDOVER.md) 與 [前端模組圖](v2/README.md)。

## 開發與驗收分工（2026-12-09 使用者確認）

- Codex：Mac 本機程式開發與測試，使用獨立 `家教小網站-Development` worktree；每項工作依變更範圍跑相關測試。
- ChatGPT：產品規劃、架構審查、任務管理與發布管理。
- Development：Mac localhost；目前使用者偏好直接讀取正式 Supabase，尚未設定本機正式 DB 連線。Production：現有 Vercel + 正式 Supabase。不建立固定第三套 Preview DB。
- 本機正式 DB 連線政策確認前保持 fail-closed；不得以 localhost 測試正式資料寫入。Playwright／CI PASS 不等於 Production GUI PASS。
- Production 網站唯讀；不能在正式站新增／修改／刪除學生、課程、帳務、Team 權限或送出真實訊息來做 QA。
- Main 合併、Production SQL/RLS/Auth、金流及不可逆操作需要各自當次授權。
- CI 判定統一使用 PASS／FAIL／PARTIAL／BLOCKED／NOT TESTED；未實測不宣稱 PASS。

本機啟動與資料庫前置條件見 [本機 Development 交接](docs/LOCAL_DEVELOPMENT_HANDOVER.md)。

## 其他重要規則

- 歷史 SQL、現行 GAS 通知程式不可因舊檔名擅刪。
- 已退役的舊版 GitHub Pages `frontend/` 與 `backend/apps-script/` 不可當成正式入口恢復。
- Mac 的本機 AI 交接與 `TEST_ACCOUNT_ROLES.md` 由具有本機檔案存取的 Codex 查閱，**不要**把測試密碼、Token 或完整個人資料寫到公開 PR 或截圖。
