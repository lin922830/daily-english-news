# The Morning Dispatch — Google Apps Script 2 分鐘上線指南

這套方案 **100% 免費**，直接跑在你自己的 Google 帳號裡：
- 不需要申請 Gmail 應用程式密碼
- 不需要任何外部伺服器或 GitHub Token
- 每天自動抓取 **12 大預設主題（30+ 國際與台灣英文媒體）** 並寄送到你的 Gmail
- 每封信右上角與底部都附有專屬 **「⚙️ Manage Preferences」** 按鈕，點進去就能隨時調整主題、來源、摘要長度、頻率、時間、休假暫停、關鍵字與主題風格

---

## 需要複製的 2 個檔案
1. [Code.gs](file:///home/antigravity/daily-english-news/google-apps-script/Code.gs)（後端抓新聞、排程與寄信核心）
2. [Settings.html](file:///home/antigravity/daily-english-news/google-apps-script/Settings.html)（專屬互動偏好設定網頁）

---

## 5 步驟完成上線（約 2 分鐘）

### 步驟 1：建立新的 Google Apps Script 專案
1. 用想收信的 Google 帳號開啟：<https://script.google.com/home/start>
2. 點左上角 **「＋ 新專案」**。
3. 點上方標題「未命名專案」，改名為 **`The Morning Dispatch`**。

### 步驟 2：貼上 `Code.gs`
1. 編輯器預設會打開 `Code.gs`（裡面有幾行 `function myFunction()`）。
2. 把原本內容 **全選刪除**。
3. 打開 [Code.gs](file:///home/antigravity/daily-english-news/google-apps-script/Code.gs)，全選複製並貼到編輯器。
4. 按 `Ctrl + S`（Mac 為 `Cmd + S`）儲存。

### 步驟 3：新增並貼上 `Settings.html`
1. 在左側「**檔案**」欄旁邊，點 **`＋`** → 選擇 **「HTML」**。
2. 檔名輸入 **`Settings`** 後按 Enter（系統會自動加上 `.html` 變成 `Settings.html`，**注意首字 `S` 必須大寫**）。
3. 把新檔案裡的預設 HTML 內容 **全選刪除**。
4. 打開 [Settings.html](file:///home/antigravity/daily-english-news/google-apps-script/Settings.html)，全選複製並貼上，按 `Ctrl + S`（或 `Cmd + S`）儲存。

### 步驟 4：部署為個人專屬設定網頁
1. 點右上角藍色按鈕 **「部署」→「新增部署作業」**。
2. 點「選取類型」旁的齒輪圖示 ⚙️ → 選擇 **「網頁應用程式」**。
3. 確認以下兩項設定：
   - **執行身分**：`我`（你的 Gmail 帳號）
   - **誰可以存取**：**`只有我自己`**（最安全，只有你登入自己帳號才能打開設定頁！）
4. 點右下角 **「部署」**。
5. 第一次部署會跳出 **「授權存取權」**：
   - 選擇你的 Google 帳號。
   - 若看到「Google 尚未驗證這個應用程式」畫面（這是因為這是你自己建立的私人腳本），點左下角 **「進階」→「前往 The Morning Dispatch（不安全）」→「允許」**。

### 步驟 5：打開設定頁並寄出第一封真實晨報！
1. 部署完成後，畫面上會出現一個 **「網頁應用程式」網址**（`https://script.google.com/macros/s/.../exec`），**直接點開它**！
   - 打開的瞬間，系統會自動記住這個設定頁網址，並自動啟動**每 30 分鐘檢查一次的雲端排程**。
2. 在頁面挑選你喜歡的 12 大主題、寄送時間（預設台灣時間每天 `07:30`）、摘要長度與外觀主題。
3. 按右下角 **「📨 儲存並立即寄送測試信」**。
4. 約 5–15 秒後打開你的 Gmail 收件匣，就能收到第一封 **The Morning Dispatch**，而且信中的 **「⚙️ Manage Preferences」** 按鈕就能直接打開你的專屬設定頁！

---

## 選填加分：開啟免費 Gemini AI 智慧摘要
不填任何 API Key 就能透過純 RSS 正常寄信；如果你想解鎖：
- 頂部 4 點 **Morning Executive Brief**
- 真正依長度改寫（一句快讀 / 深度 + **Why it matters**）
- **English + Vocabulary**（每篇自動挑 2 個新聞高頻單字與英文解釋）
- **Bilingual**（英文原文＋繁體中文對照）
- 信尾 **Daily Newsroom Expression**（每日道地英文片語）

只要 30 秒：
1. 前往 [Google AI Studio](https://aistudio.google.com/apikey) 建立一把免費 API Key（以 `AIza...` 開頭）。
2. 打開你的設定頁 → 第 2 區 **「免費 Gemini AI 增強」** → 貼上 Key 並按 **「💾 儲存設定」** 即可（金鑰加密儲存在你自己的 Google 帳號內）。

---

## 常見問題
- **以後修改設定要重新部署嗎？**
  **完全不用！** 直接點 Gmail 信件裡的「⚙️ Manage Preferences」修改並按儲存，下一封信（包含改時間、改星期、休假暫停、新增 RSS）就會立刻套用。
- **想完全停用怎麼辦？**
  可在設定頁開啟「⏸️ 休假暫停寄送」，或是回到 `script.google.com` 左側「觸發條件（鬧鐘圖示）」刪除 `scheduledDispatcher` 即可。
