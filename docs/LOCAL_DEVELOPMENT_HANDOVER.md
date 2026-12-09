# 好好上課｜本機 Development 交接

更新：2026-12-09（Asia/Taipei）。詳見 [專案開發文件](PROJECT_DEVELOPMENT_GUIDE.md)。

- 本機開發目錄：`/Users/fengfeng/家教小網站-Development`；分支 `codex/development-20261209`；起始 HEAD `996d57655a4cc919a16a7464eb2cf646de3467e8`。當日 GitHub Main 與 Vercel Production 查證同版，日後須重新確認。
- 原目錄 `/Users/fengfeng/家教小網站` 含未提交成果；備份位於 `/Users/fengfeng/家教小網站-Transfer-Backup-20261209/`，包含工作樹、bundle 與差異，勿覆蓋或刪除。
- localhost 直接連正式 Supabase `vctisuglfoxyuwlvyjee`；2026-12-10 查為 ACTIVE_HEALTHY，Production Migration 65 已記錄為第 63 筆、版本 `20261209181512`。這是時間快照。`rapid4grad-test` 用途未確認，不使用其他產品資料庫。
- 在開發目錄執行 `python3 -m http.server 3000 --bind 127.0.0.1`，瀏覽 `http://127.0.0.1:3000/v2/index.html`。忽略檔 `v2/v4-local-config.json` 使用 publishable key；不得輸出或提交密碼、session、service role 或其他秘密。
- 本機 Google 老師登入和 QA A/B Email 登入曾成功；A/B Team 專案、課表及帳務 GUI 與模擬身分的唯讀 RLS/RPC 有部分證據。家長、學生、其他角色與真實 JWT API 尚未完整驗證。
- Team 課表載入時可能短暫顯示無專案；一般老師 Team 帳務頁缺少明確無權限提示。先重現並核對正式站再修復。
- 2026-12-09 設定測試 10/10、相關 Team/OAuth/家長模擬測試 27/27；不代表正式資料寫入或全部角色驗收。
- PR #83、#96、#97 均未合併。使用者於 2026-12-10 明確授權略過 Migration 63、64 及正式備份／還原門檻，直接套用 Migration 65；Production 現有 63 筆，最新 `20261209181512`。Migration 63、64 候選仍未套用。
- Linear 暫停更動。測試憑證文件只在原目錄本機保存，不提交或公開。

## 2026-12-10 學生與方案決策

- 使用者決定提供封存（保留紀錄）與永久刪除；老師確認後，永久刪除該學生及相關課程、付款紀錄。確認畫面須清楚列出影響與不可復原，使用老師易懂文字。
- 名額改算使用中學生：Free 3、Plus 20（NT$99/月）、Team 100（NT$399/月、10 位老師）。本分支已完成綠界升級流程與受限平台管理入口的程式實作；尚未配置正式金流／管理員環境變數，不能宣稱正式付款或後台已啟用。
- Migration 65 已在正式資料庫套用：學生封存及永久刪除 RPC 依登入老師與學生關係限制，永久刪除包含該學生關聯課程、付款、更正及邀請資料；跨 Team／其他管理者關聯會拒絕刪除。
- 方案／封存／永久刪除程式已完成，Node 測試 475/475 通過；Migration 65 已套用。PR #98 尚未合併，因此 Vercel Production 前端仍未發布。
- 綠界定期付款流程有模擬簽章與升級取消測試；Vercel 缺少 ECPay 商店憑證。正式付款尚不可用。管理員頁同樣缺少 Production 服務角色金鑰及操作員 UID allowlist，因此尚未啟用。
