# The Morning Dispatch — GitHub Actions + GitHub Pages 版

每天自動抓取精選 **12 大類英文媒體**最新新聞，整理成純英文晨報 Email 寄送到你的 Gmail，並附帶專屬互動設定網頁：
- **設定網頁**：<https://lin922830.github.io/daily-english-news/>
- **新聞標題不加超連結**，可自由選取查單字，點擊標題旁的 🔗 圖示或文末 `Read full story →` 即可閱讀原文。
- **後續改版免複製貼上**：只要更新 Repo 內的程式，下次排程就會自動用最新版執行。

---

## 一次性啟用設定（只需做這兩步）

### 步驟 1：填入 Gmail 寄信金鑰（Repo Secrets）
1. 取得 Google 16 位「應用程式密碼」：<https://myaccount.google.com/apppasswords>（需先開啟 Google 兩步驟驗證）。
2. 前往本 Repo 的 **Settings → Secrets and variables → Actions → New repository secret**，新增：
   - `GMAIL_ADDRESS`（必填）：你的 Gmail 地址
   - `GMAIL_APP_PASSWORD`（必填）：剛剛產生的 16 位應用程式密碼
   - `EMAIL_TO`（選填）：收件人信箱（不填則預設寄給 `GMAIL_ADDRESS`）
   - `GEMINI_API_KEY`（選填）：免費 Gemini API Key（填入後自動解鎖 Executive Brief、Why it matters、單字解析、英中對照與每日片語）

### 步驟 2：連線設定網頁（每台裝置貼一次 Token）
1. 前往 <https://github.com/settings/personal-access-tokens/new> 建立一組 Fine-grained Token：
   - **Repository access**：Only select repositories → 選 `daily-english-news`
   - **Permissions → Repository permissions**：
     - `Contents`：`Read and write`
     - `Actions`：`Read and write`
2. 打開你的設定網頁 <https://lin922830.github.io/daily-english-news/>，貼入 Token 按「連線」。
3. 按右下角 **「📨 儲存並立即寄送測試信」**，約 15–25 秒後即可在 Gmail 收到第一封晨報！
