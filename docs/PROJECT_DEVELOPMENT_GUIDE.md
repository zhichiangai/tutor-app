# 好好上課｜專案開發文件

更新：2026-12-09。開始新任務先讀根目錄 AGENTS.md、本文件與 LOCAL_DEVELOPMENT_HANDOVER.md；使用者最新明確指示優先於歷史敘述。

## 分工與架構

Codex 負責 Mac 本機開發與測試；ChatGPT 協助產品規劃、架構審查、任務及發布管理。Linear 暫不更動，除非使用者另有要求。

本機 Development：`/Users/fengfeng/家教小網站-Development`，直接連正式 Supabase `vctisuglfoxyuwlvyjee`。Production：Vercel `tutor-app-v2`、https://tutor.rapid4grad.com/ 與同一 Supabase。兩個前端執行位置共用資料庫，並非資料隔離的兩套資料環境。無固定第三套 Preview DB；不另建專案。日常不依賴 Docker。

## 程式與啟動

唯一維護前端是 `v2/`；GitHub 為 `zhichiangai/tutor-app`。在 Development 目錄執行 `python3 -m http.server 3000 --bind 127.0.0.1`，瀏覽 `http://127.0.0.1:3000/v2/index.html`。本機設定 `v2/v4-local-config.json` 已忽略，只用公開 publishable key；不可寫入 service role、密碼或私人 Token。

本機基準與 Production 於 2026-12-09 均為 `996d57655a4cc919a16a7464eb2cf646de3467e8`。開始工作前核對當下版本與工作樹，保留未提交成果；不可覆蓋原目錄或硬重置。正式站不會因本機修改自動更新。

## 登入、資料與發布

正式使用者以 Google OAuth 為方向，Email／密碼保留供既有 QA。私人測試角色文件只供本機參考，不複製密碼、Token 或真實個資至 Git 或報告。權限由後端 RLS/RPC 決定，切換介面不等於權限驗證。

本機指向正式資料庫。辨識 QA 測試帳號與資料，平常查看使用唯讀方式；真實學生、課程、付款、通知、Auth、RLS 或 Migration 操作須依使用者明確授權。合併 Main、正式部署與正式 SQL 分別需要授權。不要混用其他產品資料庫。

## 測試與交接

先檢查現有實作及 PR，避免重做。回報測試版本、環境、角色及實際範圍；模擬角色 SQL、GUI 及真實登入 JWT API 分別標示。按改動執行相關測試，完成後更新本機交接；不要自動修改 Linear。

2026-12-10 使用者明確授權略過 Migration 63、64 與正式備份／還原門檻，Production 已套用方案與學生管理 Migration 65，記錄版本 `20261209181512`；63、64 仍未套用。程式在 PR #98，尚未合併／部署。Vercel 缺少 ECPay 與管理員正式環境變數。詳細結果見 LOCAL_DEVELOPMENT_HANDOVER.md。
