/**
 * ============================================================================
 * The Morning Dispatch — Daily English News Digest (Google Apps Script Edition)
 * ============================================================================
 * Features:
 *   - 12 curated English news categories (30+ verified RSS/RDF/Atom feeds)
 *   - Built-in interactive Settings Web App (Manage Preferences link inside Gmail)
 *   - Parallel feed fetching via UrlFetchApp.fetchAll()
 *   - Cross-category deduplication, Watchlist highlighting, Mute keyword filtering
 *   - Dynamic schedule (Daily / Weekdays / Custom days / Timezone / Vacation Pause / Weekend Deep-Dive)
 *   - Optional free Gemini AI enhancement (Executive Brief, length rewriting, vocab, bilingual, daily expression)
 *     with automatic zero-config fallback to pure RSS mode.
 *
 * First-time setup:
 *   1. Deploy as Web App (Execute as: Me, Who has access: Only myself).
 *   2. Open the Web App URL once (it saves your personal Settings link and starts the schedule),
 *      or run `setupAndSendTestEmail()` from the Apps Script editor.
 */

var PROP_CONFIG = "MORNING_DISPATCH_CONFIG_V1";
var PROP_GEMINI_KEY = "MORNING_DISPATCH_GEMINI_KEY";
var PROP_WEBAPP_URL = "MORNING_DISPATCH_WEBAPP_URL";
var PROP_LAST_SENT_DATE = "MORNING_DISPATCH_LAST_SENT_DATE";
var PROP_LAST_SENT_AT = "MORNING_DISPATCH_LAST_SENT_AT";

var USER_AGENT = "TheMorningDispatch/1.0 (GoogleAppsScript)";

var BUILTIN_EXCLUDED_PATTERNS = [
  /\bblack friday\b/i,
  /\bcyber monday\b/i,
  /\bprime day\b/i,
  /\bdeals?\b/i,
  /\bdiscounted\b/i,
  /\bgift guide\b/i,
  /\bholiday gifts?\b/i,
  /\bon sale\b/i,
  /\bpromo code\b/i,
  /\bcoupon\b/i
];

var BOILERPLATE_PATTERNS = [
  /This story originally appeared in .*?(?:sign up here\.|newsletter\.)\s*/i,
  /MIT Technology Review Explains:.*?(?:understand what[’']s coming next\.)\s*/i,
  /Tell us:\s*have you been affected.*$/i,
  /Sign up for .*?newsletter.*$/i,
  /Continue reading\.\.\.$/i,
  /Read more\.{0,3}$/i
];

var CATEGORIES = [
  {
    key: "taiwan",
    label: "Taiwan Headlines",
    zhLabel: "台灣英文頭條",
    tagline: "Top English coverage from Taiwan",
    accent: "#0f766e",
    badgeBg: "#ccfbf1",
    badgeText: "#115e59",
    feeds: [
      { name: "Focus Taiwan", url: "https://feeds.feedburner.com/rsscna/engnews", maxPick: 3 },
      { name: "Taipei Times", url: "https://www.taipeitimes.com/xml/index.rss", maxPick: 3, fetchMetaIfEmpty: true }
    ]
  },
  {
    key: "world",
    label: "World News",
    zhLabel: "國際綜合",
    tagline: "Global politics, society, and major developments",
    accent: "#1d4ed8",
    badgeBg: "#dbeafe",
    badgeText: "#1e40af",
    feeds: [
      { name: "BBC World", url: "https://feeds.bbci.co.uk/news/world/rss.xml", maxPick: 2 },
      { name: "New York Times", url: "https://rss.nytimes.com/services/xml/rss/nyt/World.xml", maxPick: 2 },
      { name: "The Guardian", url: "https://www.theguardian.com/world/rss", maxPick: 2 }
    ]
  },
  {
    key: "asia",
    label: "Asia-Pacific",
    zhLabel: "亞太與東亞",
    tagline: "Regional diplomacy, economy, and security across Asia",
    accent: "#0369a1",
    badgeBg: "#e0f2fe",
    badgeText: "#075985",
    feeds: [
      { name: "BBC Asia", url: "https://feeds.bbci.co.uk/news/world/asia/rss.xml", maxPick: 2 },
      { name: "The Guardian Asia", url: "https://www.theguardian.com/world/asia/rss", maxPick: 2 },
      { name: "New York Times Asia", url: "https://rss.nytimes.com/services/xml/rss/nyt/AsiaPacific.xml", maxPick: 2 }
    ]
  },
  {
    key: "tech",
    label: "Tech & AI",
    zhLabel: "科技與 AI",
    tagline: "Artificial intelligence, computing, and digital policy",
    accent: "#6d28d9",
    badgeBg: "#ede9fe",
    badgeText: "#5b21b6",
    feeds: [
      { name: "BBC Tech", url: "https://feeds.bbci.co.uk/news/technology/rss.xml", maxPick: 2 },
      { name: "The Guardian Tech", url: "https://www.theguardian.com/uk/technology/rss", maxPick: 2 },
      { name: "MIT Tech Review", url: "https://www.technologyreview.com/feed/", maxPick: 2 },
      { name: "Ars Technica", url: "https://feeds.arstechnica.com/arstechnica/index", maxPick: 2 }
    ]
  },
  {
    key: "business",
    label: "Business & Finance",
    zhLabel: "財經與商業",
    tagline: "Macroeconomics, corporate strategy, and global trade",
    accent: "#b45309",
    badgeBg: "#fef3c7",
    badgeText: "#92400e",
    feeds: [
      { name: "Financial Times", url: "https://www.ft.com/rss/home", maxPick: 2 },
      { name: "CNBC Finance", url: "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=10000664", maxPick: 2 },
      { name: "BBC Business", url: "https://feeds.bbci.co.uk/news/business/rss.xml", maxPick: 2 },
      { name: "New York Times Business", url: "https://rss.nytimes.com/services/xml/rss/nyt/Business.xml", maxPick: 2 }
    ]
  },
  {
    key: "markets",
    label: "Markets & Investing",
    zhLabel: "股市與投資",
    tagline: "Equities, central banks, M&A, and global capital flows",
    accent: "#c2410c",
    badgeBg: "#ffedd5",
    badgeText: "#9a3412",
    feeds: [
      { name: "CNBC Markets", url: "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=20910258", maxPick: 3 },
      { name: "CNBC Investing", url: "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=15839069", maxPick: 3 }
    ]
  },
  {
    key: "startups",
    label: "Startups & Digital",
    zhLabel: "新創與開發者",
    tagline: "Silicon Valley, open-source engineering, and tech culture",
    accent: "#4338ca",
    badgeBg: "#e0e7ff",
    badgeText: "#3730a3",
    feeds: [
      { name: "Wired Business", url: "https://www.wired.com/feed/category/business/latest/rss", maxPick: 3 },
      { name: "Hacker News", url: "https://hnrss.org/frontpage", maxPick: 3 }
    ]
  },
  {
    key: "science",
    label: "Science & Space",
    zhLabel: "科學與太空",
    tagline: "Breakthrough research, materials science, and spaceflight",
    accent: "#047857",
    badgeBg: "#d1fae5",
    badgeText: "#065f46",
    feeds: [
      { name: "ScienceDaily", url: "https://www.sciencedaily.com/rss/top/science.xml", maxPick: 2 },
      { name: "BBC Science", url: "https://feeds.bbci.co.uk/news/science_and_environment/rss.xml", maxPick: 2 },
      { name: "NASA", url: "https://www.nasa.gov/rss/dyn/breaking_news.rss", maxPick: 2 }
    ]
  },
  {
    key: "health",
    label: "Health & Longevity",
    zhLabel: "健康與醫學",
    tagline: "Medicine, neuroscience, mental health, and public wellbeing",
    accent: "#be123c",
    badgeBg: "#ffe4e6",
    badgeText: "#9f1239",
    feeds: [
      { name: "BBC Health", url: "https://feeds.bbci.co.uk/news/health/rss.xml", maxPick: 2 },
      { name: "New York Times Health", url: "https://rss.nytimes.com/services/xml/rss/nyt/Health.xml", maxPick: 2 },
      { name: "ScienceDaily Health", url: "https://www.sciencedaily.com/rss/top/health.xml", maxPick: 2 }
    ]
  },
  {
    key: "climate",
    label: "Climate & Energy",
    zhLabel: "氣候與能源",
    tagline: "Extreme weather, ecosystems, and the clean-energy transition",
    accent: "#15803d",
    badgeBg: "#dcfce7",
    badgeText: "#166534",
    feeds: [
      { name: "The Guardian Environment", url: "https://www.theguardian.com/uk/environment/rss", maxPick: 3 },
      { name: "New York Times Climate", url: "https://rss.nytimes.com/services/xml/rss/nyt/Climate.xml", maxPick: 3 }
    ]
  },
  {
    key: "culture",
    label: "Culture & Travel",
    zhLabel: "文化、藝文與旅遊",
    tagline: "Language, entertainment, media, and global travel",
    accent: "#a21caf",
    badgeBg: "#fae8ff",
    badgeText: "#86198f",
    feeds: [
      { name: "BBC Entertainment", url: "https://feeds.bbci.co.uk/news/entertainment_and_arts/rss.xml", maxPick: 2 },
      { name: "The Guardian Culture", url: "https://www.theguardian.com/uk/culture/rss", maxPick: 2 },
      { name: "New York Times Travel", url: "https://rss.nytimes.com/services/xml/rss/nyt/Travel.xml", maxPick: 2 }
    ]
  },
  {
    key: "sports",
    label: "Sports",
    zhLabel: "國際體育",
    tagline: "Premier League, international tournaments, and major athletics",
    accent: "#dc2626",
    badgeBg: "#fee2e2",
    badgeText: "#991b1b",
    feeds: [
      { name: "BBC Sport", url: "https://feeds.bbci.co.uk/sport/rss.xml", maxPick: 3 },
      { name: "The Guardian Sport", url: "https://www.theguardian.com/uk/sport/rss", maxPick: 3 }
    ]
  }
];

var THEMES = {
  classic_slate: {
    name: "Classic Slate",
    desc: "典雅深藍報紙風",
    outerBg: "#f3f4f6",
    cardBg: "#ffffff",
    mastheadBg: "#0f172a",
    mastheadSub: "#94a3b8",
    glanceBg: "#f8fafc",
    border: "#e5e7eb",
    titleText: "#111827",
    bodyText: "#374151",
    swatch: ["#0f172a", "#f8fafc", "#1d4ed8"]
  },
  warm_paper: {
    name: "Warm FT Paper",
    desc: "金融時報暖紙風",
    outerBg: "#f3e9dc",
    cardBg: "#fffaf3",
    mastheadBg: "#4a1d1f",
    mastheadSub: "#e7c9b9",
    glanceBg: "#f9efe3",
    border: "#e6d5c3",
    titleText: "#231917",
    bodyText: "#473732",
    swatch: ["#4a1d1f", "#fffaf3", "#b45309"]
  },
  minimalist: {
    name: "Minimalist Ink",
    desc: "極簡純白黑白風",
    outerBg: "#f4f4f5",
    cardBg: "#ffffff",
    mastheadBg: "#18181b",
    mastheadSub: "#a1a1aa",
    glanceBg: "#fafafa",
    border: "#e4e4e7",
    titleText: "#09090b",
    bodyText: "#3f3f46",
    swatch: ["#18181b", "#ffffff", "#52525b"]
  },
  forest_ink: {
    name: "Forest Editorial",
    desc: "沉穩墨綠知性風",
    outerBg: "#ecf3ef",
    cardBg: "#ffffff",
    mastheadBg: "#11352b",
    mastheadSub: "#a7c9be",
    glanceBg: "#f4f9f6",
    border: "#d7e6de",
    titleText: "#0f241d",
    bodyText: "#314940",
    swatch: ["#11352b", "#f4f9f6", "#0f766e"]
  }
};

// ============================================================================
// DEFAULT CONFIG & PERSISTENCE
// ============================================================================

function getDefaultConfig() {
  var order = [];
  var enabledCategories = {};
  var enabledSources = {};
  var defaultOn = { taiwan: true, world: true, tech: true, business: true };

  for (var i = 0; i < CATEGORIES.length; i++) {
    var cat = CATEGORIES[i];
    order.push(cat.key);
    enabledCategories[cat.key] = !!defaultOn[cat.key];
    for (var j = 0; j < cat.feeds.length; j++) {
      enabledSources[cat.feeds[j].name] = true;
    }
  }

  return {
    recipient_email: getOwnerEmail(),
    schedule: {
      frequency: "daily",
      days: [0, 1, 2, 3, 4, 5, 6],
      send_time: "07:30",
      timezone: "Asia/Taipei",
      paused: false,
      pause_until: "",
      weekend_deep_dive: false
    },
    content: {
      category_order: order,
      enabled_categories: enabledCategories,
      enabled_sources: enabledSources,
      custom_feeds: [],
      articles_per_category: 3,
      summary_length: "standard",
      show_top_brief: true
    },
    learning: {
      language_mode: "pure_english",
      english_level: "original",
      show_daily_expression: true
    },
    filters: {
      watchlist: ["AI", "Taiwan", "Nvidia"],
      mute_keywords: ["Cyber Monday", "Black Friday"]
    },
    appearance: {
      theme: "classic_slate",
      font_size: "14"
    },
    ai: {
      enabled: true,
      model: "gemini-2.5-flash",
      fallback_to_rss: true
    }
  };
}

function getOwnerEmail() {
  try {
    return Session.getActiveUser().getEmail() || Session.getEffectiveUser().getEmail() || "";
  } catch (e) {
    return "";
  }
}

function deepMerge(target, src) {
  if (!src || typeof src !== "object") return target;
  var keys = Object.keys(src);
  for (var i = 0; i < keys.length; i++) {
    var k = keys[i];
    var v = src[k];
    if (v && typeof v === "object" && !Array.isArray(v) && target[k] && typeof target[k] === "object" && !Array.isArray(target[k])) {
      deepMerge(target[k], v);
    } else if (v !== undefined) {
      target[k] = v;
    }
  }
  return target;
}

function loadConfig() {
  var defaults = getDefaultConfig();
  var props = PropertiesService.getUserProperties();
  var raw = props.getProperty(PROP_CONFIG);
  if (!raw) return defaults;
  try {
    var parsed = JSON.parse(raw);
    var merged = deepMerge(defaults, parsed);
    // Ensure any newly added categories exist in category_order
    for (var i = 0; i < CATEGORIES.length; i++) {
      if (merged.content.category_order.indexOf(CATEGORIES[i].key) === -1) {
        merged.content.category_order.push(CATEGORIES[i].key);
      }
    }
    return merged;
  } catch (e) {
    return defaults;
  }
}

function saveConfigInternal(config, newGeminiKey, clearGeminiKey) {
  var props = PropertiesService.getUserProperties();
  var clean = deepMerge(getDefaultConfig(), config || {});
  props.setProperty(PROP_CONFIG, JSON.stringify(clean));

  if (clearGeminiKey) {
    props.deleteProperty(PROP_GEMINI_KEY);
  } else if (newGeminiKey && String(newGeminiKey).trim().length > 0) {
    props.setProperty(PROP_GEMINI_KEY, String(newGeminiKey).trim());
  }

  ensureScheduleTrigger();
  return clean;
}

function getSettingsUrl() {
  var props = PropertiesService.getUserProperties();
  var saved = props.getProperty(PROP_WEBAPP_URL);
  if (saved && saved.indexOf("https://script.google.com/") === 0) {
    return saved;
  }
  try {
    var liveUrl = ScriptApp.getService().getUrl();
    if (liveUrl) {
      props.setProperty(PROP_WEBAPP_URL, liveUrl);
      return liveUrl;
    }
  } catch (e) {}
  return "";
}

// ============================================================================
// WEB APP ENTRYPOINT & CLIENT RPC METHODS
// ============================================================================

function doGet() {
  // Capture and cache the live Web App URL whenever opened (prefer production /exec URL)
  try {
    var url = ScriptApp.getService().getUrl();
    if (url) {
      var props = PropertiesService.getUserProperties();
      var existing = props.getProperty(PROP_WEBAPP_URL) || "";
      if (url.indexOf("/exec") !== -1 || !existing) {
        props.setProperty(PROP_WEBAPP_URL, url);
      }
    }
  } catch (e) {}

  ensureScheduleTrigger();

  return HtmlService.createHtmlOutputFromFile("Settings")
    .setTitle("The Morning Dispatch — Manage Preferences")
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
    .addMetaTag("viewport", "width=device-width, initial-scale=1");
}

function getInitialPayload() {
  var props = PropertiesService.getUserProperties();
  var config = loadConfig();
  var geminiKey = props.getProperty(PROP_GEMINI_KEY) || "";
  var categoriesMeta = CATEGORIES.map(function (c) {
    return {
      key: c.key,
      label: c.label,
      zhLabel: c.zhLabel,
      tagline: c.tagline,
      accent: c.accent,
      badgeBg: c.badgeBg,
      badgeText: c.badgeText,
      sources: c.feeds.map(function (f) { return f.name; })
    };
  });

  return {
    config: config,
    categoriesMeta: categoriesMeta,
    themes: THEMES,
    ownerEmail: getOwnerEmail(),
    geminiKeySet: geminiKey.length > 0,
    webAppUrl: getSettingsUrl(),
    lastSentAt: props.getProperty(PROP_LAST_SENT_AT) || "",
    triggerActive: hasScheduleTrigger()
  };
}

function saveUserConfig(config, newGeminiKey, clearGeminiKey) {
  var saved = saveConfigInternal(config, newGeminiKey, clearGeminiKey);
  var props = PropertiesService.getUserProperties();
  return {
    ok: true,
    config: saved,
    geminiKeySet: !!(props.getProperty(PROP_GEMINI_KEY) || ""),
    triggerActive: hasScheduleTrigger()
  };
}

function resetUserConfig() {
  var props = PropertiesService.getUserProperties();
  props.deleteProperty(PROP_CONFIG);
  ensureScheduleTrigger();
  return getInitialPayload();
}

function sendTestDigestNow(config, newGeminiKey, clearGeminiKey) {
  var saved = saveConfigInternal(config, newGeminiKey, clearGeminiKey);
  var result = generateAndSendDigest(saved, true);
  return result;
}

// ============================================================================
// ONE-CLICK EDITOR HELPER & SCHEDULER
// ============================================================================

/**
 * Run this function once from the Apps Script editor if you want to
 * activate the automatic scheduler and immediately send yourself a test email.
 */
function setupAndSendTestEmail() {
  ensureScheduleTrigger();
  var cfg = loadConfig();
  var res = generateAndSendDigest(cfg, true);
  Logger.log(JSON.stringify(res));
  return res;
}

function hasScheduleTrigger() {
  var triggers = ScriptApp.getProjectTriggers();
  for (var i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === "scheduledDispatcher") {
      return true;
    }
  }
  return false;
}

function ensureScheduleTrigger() {
  if (hasScheduleTrigger()) return;
  ScriptApp.newTrigger("scheduledDispatcher")
    .timeBased()
    .everyMinutes(30)
    .create();
}

/**
 * Triggered automatically every 30 minutes.
 * Checks your saved timezone, frequency, send_time, and pause status.
 */
function scheduledDispatcher() {
  var config = loadConfig();
  var props = PropertiesService.getUserProperties();
  var tz = (config.schedule && config.schedule.timezone) || "Asia/Taipei";
  var now = new Date();
  var todayStr = Utilities.formatDate(now, tz, "yyyy-MM-dd");

  // 1. Check vacation pause (with automatic resume on pause_until date)
  if (config.schedule.paused) {
    var pauseUntil = (config.schedule.pause_until || "").trim();
    if (!pauseUntil || todayStr < pauseUntil) {
      return;
    }
    config.schedule.paused = false;
    config.schedule.pause_until = "";
    props.setProperty(PROP_CONFIG, JSON.stringify(config));
  }

  // 2. Skip if already sent today
  var lastSentDate = props.getProperty(PROP_LAST_SENT_DATE) || "";
  if (lastSentDate === todayStr) {
    return;
  }

  // 3. Check day of week (0=Sun..6=Sat) in user's timezone
  var isoDay = parseInt(Utilities.formatDate(now, tz, "u"), 10); // 1=Mon..7=Sun
  var dayOfWeek = isoDay === 7 ? 0 : isoDay;
  var allowedDays = config.schedule.days || [0, 1, 2, 3, 4, 5, 6];
  if (allowedDays.indexOf(dayOfWeek) === -1) {
    return;
  }

  // 4. Check send time window (send once current time >= target time and within 3 hours)
  var parts = String(config.schedule.send_time || "07:30").split(":");
  var targetMin = (parseInt(parts[0], 10) || 7) * 60 + (parseInt(parts[1], 10) || 0);
  var nowHour = parseInt(Utilities.formatDate(now, tz, "H"), 10);
  var nowMinute = parseInt(Utilities.formatDate(now, tz, "m"), 10);
  var nowMin = nowHour * 60 + nowMinute;

  if (nowMin < targetMin || nowMin >= targetMin + 180) {
    return;
  }

  // 5. Weekend deep-dive override if enabled
  var effectiveConfig = JSON.parse(JSON.stringify(config));
  if (effectiveConfig.schedule.weekend_deep_dive && (dayOfWeek === 0 || dayOfWeek === 6)) {
    effectiveConfig.content.summary_length = "indepth";
  }

  var res = generateAndSendDigest(effectiveConfig, false);
  if (res && res.ok) {
    props.setProperty(PROP_LAST_SENT_DATE, todayStr);
  }
}

// ============================================================================
// NEWS FETCHING & RSS / RDF / ATOM PARSING
// ============================================================================

function getCategoryByKey(key) {
  for (var i = 0; i < CATEGORIES.length; i++) {
    if (CATEGORIES[i].key === key) return CATEGORIES[i];
  }
  return null;
}

function collectDigest(config) {
  var order = config.content.category_order || [];
  var enabledCats = config.content.enabled_categories || {};
  var enabledSources = config.content.enabled_sources || {};
  var customFeeds = config.content.custom_feeds || [];
  var articlesLimit = Math.max(1, Math.min(6, parseInt(config.content.articles_per_category, 10) || 3));
  var muteKeywords = (config.filters && config.filters.mute_keywords) || [];
  var watchlist = (config.filters && config.filters.watchlist) || [];

  // Build list of all active feed fetch requests to fetch in parallel
  var fetchJobs = [];
  var activeCategories = [];

  for (var i = 0; i < order.length; i++) {
    var key = order[i];
    if (!enabledCats[key]) continue;
    var cat = getCategoryByKey(key);
    if (!cat) continue;

    var catFeeds = [];
    for (var j = 0; j < cat.feeds.length; j++) {
      var f = cat.feeds[j];
      if (enabledSources[f.name] === false) continue;
      catFeeds.push(f);
    }
    for (var c = 0; c < customFeeds.length; c++) {
      var cf = customFeeds[c];
      if (cf && cf.category === key && cf.url) {
        catFeeds.push({ name: cf.name || "Custom RSS", url: cf.url, maxPick: 2, fetchMetaIfEmpty: true });
      }
    }
    if (catFeeds.length === 0) continue;

    activeCategories.push({ cat: cat, feeds: catFeeds });
    for (var k = 0; k < catFeeds.length; k++) {
      fetchJobs.push({
        catKey: key,
        feed: catFeeds[k],
        request: {
          url: catFeeds[k].url,
          method: "get",
          muteHttpExceptions: true,
          followRedirects: true,
          headers: { "User-Agent": USER_AGENT }
        }
      });
    }
  }

  if (fetchJobs.length === 0) {
    return [];
  }

  // Parallel fetch all RSS feeds at once
  var requests = fetchJobs.map(function (job) { return job.request; });
  var responses = [];
  try {
    responses = UrlFetchApp.fetchAll(requests);
  } catch (e) {
    // Fallback to individual fetch if one URL is malformed
    for (var r = 0; r < requests.length; r++) {
      try {
        responses.push(UrlFetchApp.fetch(requests[r].url, requests[r]));
      } catch (err) {
        responses.push(null);
      }
    }
  }

  // Parse each response
  var parsedByFeedKey = {};
  for (var idx = 0; idx < fetchJobs.length; idx++) {
    var job = fetchJobs[idx];
    var resp = responses[idx];
    var feedId = job.catKey + "::" + job.feed.name + "::" + job.feed.url;
    if (!resp || resp.getResponseCode() >= 400) {
      parsedByFeedKey[feedId] = [];
      continue;
    }
    try {
      parsedByFeedKey[feedId] = parseFeedXml(resp.getContentText("UTF-8"), job.feed.name, job.catKey);
    } catch (parseErr) {
      parsedByFeedKey[feedId] = [];
    }
  }

  // Select, deduplicate, filter, and apply Watchlist boost
  var seenLinks = {};
  var seenTokenSets = [];
  var sections = [];

  for (var a = 0; a < activeCategories.length; a++) {
    var catObj = activeCategories[a].cat;
    var catFeedsList = activeCategories[a].feeds;
    var pools = [];

    for (var fIdx = 0; fIdx < catFeedsList.length; fIdx++) {
      var fd = catFeedsList[fIdx];
      var fid = catObj.key + "::" + fd.name + "::" + fd.url;
      var items = (parsedByFeedKey[fid] || []).slice();
      // Prioritize watchlist hits within each feed pool
      items.sort(function (x, y) {
        var xHit = findWatchlistHits(x.title + " " + x.summary, watchlist).length > 0 ? 1 : 0;
        var yHit = findWatchlistHits(y.title + " " + y.summary, watchlist).length > 0 ? 1 : 0;
        return yHit - xHit;
      });
      pools.push({ feed: fd, items: items, picked: 0 });
    }

    var picked = [];
    var madeProgress = true;
    while (picked.length < articlesLimit && madeProgress) {
      madeProgress = false;
      for (var p = 0; p < pools.length; p++) {
        if (picked.length >= articlesLimit) break;
        var pool = pools[p];
        var maxPerSource = Math.max(pool.feed.maxPick || 2, Math.ceil(articlesLimit / pools.length));
        if (pool.picked >= maxPerSource) continue;

        while (pool.items.length > 0) {
          var cand = pool.items.shift();
          if (isMuted(cand.title + " " + cand.summary, muteKeywords)) continue;
          if (isDuplicateItem(cand, seenLinks, seenTokenSets)) continue;

          if ((!cand.summary || cand.summary.length < 40) && pool.feed.fetchMetaIfEmpty) {
            var metaDesc = fetchMetaDescription(cand.link);
            if (metaDesc) cand.summary = trimToSentences(metaDesc, 310);
          }

          if (!cand.summary || cand.summary.length < 45) {
            // Allow Hacker News links with concise titles even if RSS description is just metadata
            if (pool.feed.name === "Hacker News") {
              cand.summary = "Trending discussion on Hacker News. Open the article to read the full technical write-up.";
            } else {
              continue;
            }
          }

          cand.watchlistHits = findWatchlistHits(cand.title + " " + cand.summary, watchlist);
          seenLinks[normalizeLink(cand.link)] = true;
          seenTokenSets.push(extractTitleTokens(cand.title));
          picked.push(cand);
          pool.picked += 1;
          madeProgress = true;
          break;
        }
      }
    }

    // Float watchlist hits to top of section
    picked.sort(function (x, y) {
      return (y.watchlistHits.length > 0 ? 1 : 0) - (x.watchlistHits.length > 0 ? 1 : 0);
    });

    if (picked.length > 0) {
      sections.push({ cat: catObj, items: picked });
    }
  }

  return sections;
}

function parseFeedXml(xmlText, sourceName, catKey) {
  if (!xmlText) return [];
  var cleaned = xmlText.replace(/^\uFEFF/, "").trim();
  // Strip invalid XML control chars
  cleaned = cleaned.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, "");
  var doc = XmlService.parse(cleaned);
  var root = doc.getRootElement();
  var entries = [];
  collectEntryElements(root, entries);

  var results = [];
  for (var i = 0; i < entries.length; i++) {
    var entry = entries[i];
    var children = entry.getChildren();
    var title = "";
    var link = "";
    var desc = "";
    var dateStr = "";

    for (var j = 0; j < children.length; j++) {
      var ch = children[j];
      var name = ch.getName().toLowerCase();
      var text = (ch.getText() || "").trim();

      if (name === "title" && !title) {
        title = cleanHtmlText(text);
      } else if (name === "link") {
        if (!link && text && text.indexOf("http") === 0) {
          link = text;
        } else if (!link) {
          var hrefAttr = ch.getAttribute("href");
          var relAttr = ch.getAttribute("rel");
          var rel = relAttr ? relAttr.getValue() : "";
          if (hrefAttr && (!rel || rel === "alternate")) {
            link = hrefAttr.getValue().trim();
          }
        }
      } else if ((name === "description" || name === "summary") && !desc) {
        desc = cleanHtmlText(text);
      } else if (name === "content" && !desc) {
        desc = cleanHtmlText(text);
      } else if ((name === "pubdate" || name === "published" || name === "updated" || name === "date") && !dateStr) {
        dateStr = text;
      }
    }

    if (!title || !link) continue;
    if (isExcludedByDefault(title)) continue;

    // Hacker News RSS puts "Article URL: ... Comments URL: ..." inside description
    if (sourceName === "Hacker News" && desc.indexOf("Article URL:") === 0) {
      desc = "";
    }

    results.push({
      categoryKey: catKey,
      source: sourceName,
      title: title,
      link: link,
      summary: trimToSentences(desc, 310),
      briefSummary: trimToSentences(desc, 165),
      publishedMs: parseDateToMs(dateStr),
      whyItMatters: "",
      zhSummary: "",
      vocab: [],
      watchlistHits: []
    });
  }
  return results;
}

function collectEntryElements(el, out) {
  var name = el.getName().toLowerCase();
  if (name === "item" || name === "entry") {
    out.push(el);
    return;
  }
  var children = el.getChildren();
  for (var i = 0; i < children.length; i++) {
    collectEntryElements(children[i], out);
  }
}

function fetchMetaDescription(url) {
  try {
    var resp = UrlFetchApp.fetch(url, {
      muteHttpExceptions: true,
      followRedirects: true,
      headers: { "User-Agent": USER_AGENT }
    });
    if (resp.getResponseCode() >= 400) return "";
    var htmlText = resp.getContentText("UTF-8");
    var patterns = [
      /<meta\s+name=["']description["']\s+content=["']([^"']+)["']/i,
      /<meta\s+content=["']([^"']+)["']\s+name=["']description["']/i,
      /<meta\s+property=["']og:description["']\s+content=["']([^"']+)["']/i
    ];
    for (var i = 0; i < patterns.length; i++) {
      var m = htmlText.match(patterns[i]);
      if (m && m[1]) {
        var cleaned = cleanHtmlText(m[1]);
        if (cleaned) return cleaned;
      }
    }
  } catch (e) {}
  return "";
}

function decodeHtmlEntities(str) {
  if (!str) return "";
  return str
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;|&#x27;/gi, "'")
    .replace(/&#8216;|&lsquo;/gi, "‘")
    .replace(/&#8217;|&rsquo;/gi, "’")
    .replace(/&#8220;|&ldquo;/gi, "“")
    .replace(/&#8221;|&rdquo;/gi, "”")
    .replace(/&#8211;|&ndash;/gi, "–")
    .replace(/&#8212;|&mdash;/gi, "—")
    .replace(/&#(\d+);/g, function (_, dec) { return String.fromCharCode(parseInt(dec, 10)); });
}

function cleanHtmlText(raw) {
  if (!raw) return "";
  var text = decodeHtmlEntities(raw);
  text = text.replace(/<script[^>]*>[\s\S]*?<\/script>/gi, " ");
  text = text.replace(/<style[^>]*>[\s\S]*?<\/style>/gi, " ");
  text = text.replace(/([^.!?:;"'”’\s])\s*<\/(?:p|div|li|h[1-6])>/gi, "$1. ");
  text = text.replace(/<[^>]+>/g, " ");
  text = decodeHtmlEntities(text);
  text = text.replace(/\s+/g, " ").trim();
  for (var i = 0; i < BOILERPLATE_PATTERNS.length; i++) {
    text = text.replace(BOILERPLATE_PATTERNS[i], "").trim();
  }
  text = text.replace(/\.([A-Z])/g, ". $1");
  return text;
}

function trimToSentences(text, maxChars) {
  text = (text || "").trim();
  if (!text) return "";
  if (text.length <= maxChars) {
    if (!/[.!?\"'”’]$/.test(text)) {
      var lastDot = Math.max(text.lastIndexOf(". "), text.lastIndexOf("! "), text.lastIndexOf("? "));
      if (lastDot >= 75) return text.slice(0, lastDot + 1).trim();
    }
    return text;
  }
  var windowText = text.slice(0, maxChars + 1);
  var matches = [];
  var re = /[.!?](?:\s|$)/g;
  var m;
  while ((m = re.exec(windowText)) !== null) {
    matches.push(m.index + 1);
  }
  for (var i = matches.length - 1; i >= 0; i--) {
    if (matches[i] >= 85) {
      return windowText.slice(0, matches[i]).trim();
    }
  }
  var lastSpace = windowText.lastIndexOf(" ");
  var cut = (lastSpace > 50 ? windowText.slice(0, lastSpace) : windowText).replace(/[,;:\-—\s]+$/, "");
  return cut + "…";
}

function isExcludedByDefault(title) {
  for (var i = 0; i < BUILTIN_EXCLUDED_PATTERNS.length; i++) {
    if (BUILTIN_EXCLUDED_PATTERNS[i].test(title)) return true;
  }
  return false;
}

function isMuted(text, muteKeywords) {
  var lower = (text || "").toLowerCase();
  for (var i = 0; i < muteKeywords.length; i++) {
    var kw = String(muteKeywords[i] || "").trim().toLowerCase();
    if (kw && lower.indexOf(kw) !== -1) return true;
  }
  return false;
}

function findWatchlistHits(text, watchlist) {
  var lower = (text || "").toLowerCase();
  var hits = [];
  for (var i = 0; i < watchlist.length; i++) {
    var kw = String(watchlist[i] || "").trim();
    if (kw && lower.indexOf(kw.toLowerCase()) !== -1) {
      hits.push(kw);
    }
  }
  return hits;
}

function normalizeLink(link) {
  return String(link || "").trim().toLowerCase().replace(/[?#].*$/, "").replace(/\/+$/, "");
}

function extractTitleTokens(title) {
  var stop = { the: 1, and: 1, for: 1, with: 1, that: 1, this: 1, from: 1, into: 1, over: 1, after: 1, amid: 1, says: 1, will: 1 };
  var words = String(title || "").toLowerCase().match(/[a-z0-9]{3,}/g) || [];
  var set = {};
  for (var i = 0; i < words.length; i++) {
    if (!stop[words[i]]) set[words[i]] = true;
  }
  return set;
}

function isDuplicateItem(item, seenLinks, seenTokenSets) {
  if (seenLinks[normalizeLink(item.link)]) return true;
  var tokens = extractTitleTokens(item.title);
  var keys = Object.keys(tokens);
  if (keys.length >= 3) {
    for (var i = 0; i < seenTokenSets.length; i++) {
      var prev = seenTokenSets[i];
      var prevKeys = Object.keys(prev);
      if (prevKeys.length === 0) continue;
      var overlapCount = 0;
      for (var k = 0; k < keys.length; k++) {
        if (prev[keys[k]]) overlapCount++;
      }
      var ratio = overlapCount / Math.min(keys.length, prevKeys.length);
      if (ratio >= 0.6) return true;
    }
  }
  return false;
}

function parseDateToMs(raw) {
  if (!raw) return 0;
  var parsed = Date.parse(raw);
  return isNaN(parsed) ? 0 : parsed;
}

function formatTimeAgo(publishedMs, nowMs) {
  if (!publishedMs) return "Today";
  var diffMin = Math.floor((nowMs - publishedMs) / 60000);
  if (diffMin < 0) return "Just now";
  if (diffMin < 60) return Math.max(1, diffMin) + "m ago";
  var hrs = Math.floor(diffMin / 60);
  if (hrs < 24) return hrs + "h ago";
  return Math.floor(hrs / 24) + "d ago";
}

// ============================================================================
// OPTIONAL FREE GEMINI AI ENHANCEMENT (WITH AUTOMATIC PURE-RSS FALLBACK)
// ============================================================================

function maybeEnhanceWithGemini(sections, config) {
  var result = { executiveBrief: [], dailyExpression: null, usedAi: false };
  if (!config.ai || !config.ai.enabled) return result;

  var apiKey = (PropertiesService.getUserProperties().getProperty(PROP_GEMINI_KEY) || "").trim();
  if (!apiKey) return result;

  var flatItems = [];
  for (var s = 0; s < sections.length; s++) {
    for (var i = 0; i < sections[s].items.length; i++) {
      var it = sections[s].items[i];
      flatItems.push({
        id: flatItems.length,
        category: sections[s].cat.label,
        source: it.source,
        title: it.title,
        summary: it.summary,
        ref: it
      });
    }
  }
  if (flatItems.length === 0) return result;

  var lenInstr = {
    brief: "Rewrite each story summary into 1 crisp, punchy English sentence (under 24 words).",
    standard: "Polish each story summary into 2 clear, engaging English sentences.",
    indepth: "Polish each story summary into 2-3 clear English sentences AND write a 1-sentence 'why_it_matters' takeaway."
  }[config.content.summary_length] || "Polish each story summary into 2 clear English sentences.";

  var levelInstr = {
    original: "Keep an authentic international newsroom English tone.",
    b1_b2: "Use clear, accessible B1-B2 English vocabulary and straightforward sentence structure.",
    c1_exec: "Use crisp, executive C1 business English."
  }[config.learning.english_level] || "Keep an authentic newsroom English tone.";

  var wantVocab = config.learning.language_mode === "english_vocab";
  var wantZh = config.learning.language_mode === "bilingual";
  var wantWhy = config.content.summary_length === "indepth";
  var wantExpr = !!config.learning.show_daily_expression;

  var inputList = flatItems.map(function (f) {
    return "#" + f.id + " [" + f.category + " / " + f.source + "] " + f.title + " — " + f.summary;
  }).join("\n");

  var prompt = [
    "You are the editor of 'The Morning Dispatch', a daily English news briefing.",
    "Strictly base all facts ONLY on the input headlines and summaries below (never invent facts).",
    lenInstr,
    levelInstr,
    "Return ONLY valid JSON with this exact schema:",
    "{",
    '  "executive_brief": ["4 single-sentence English takeaways covering the top stories"],',
    wantExpr ? '  "daily_expression": {"phrase": "an authentic English idiom/collocation from today\'s stories", "meaning": "concise English definition", "example": "1 natural sentence referencing today\'s news"},' : '  "daily_expression": null,',
    '  "stories": [',
    '    {',
    '      "id": 0,',
    '      "summary": "rewritten English summary",',
    wantWhy ? '      "why_it_matters": "1-sentence English strategic takeaway",' : '      "why_it_matters": "",',
    wantZh ? '      "zh_summary": "concise Traditional Chinese (繁體中文) summary",' : '      "zh_summary": "",',
    wantVocab ? '      "vocab": [{"word": "word from story", "pos": "n./v./adj.", "def": "short English definition"}] (2 items)' : '      "vocab": []',
    '    }',
    '  ]',
    "}",
    "",
    "INPUT STORIES:",
    inputList
  ].join("\n");

  try {
    var model = (config.ai && config.ai.model) || "gemini-2.5-flash";
    var endpoint = "https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model) + ":generateContent?key=" + encodeURIComponent(apiKey);
    var resp = UrlFetchApp.fetch(endpoint, {
      method: "post",
      contentType: "application/json",
      muteHttpExceptions: true,
      payload: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          responseMimeType: "application/json",
          temperature: 0.3
        }
      })
    });

    if (resp.getResponseCode() >= 400) {
      Logger.log("Gemini API HTTP " + resp.getResponseCode() + ": " + resp.getContentText());
      return result;
    }

    var body = JSON.parse(resp.getContentText("UTF-8"));
    var text = body.candidates[0].content.parts[0].text;
    var parsed = JSON.parse(text);

    if (Array.isArray(parsed.executive_brief)) {
      result.executiveBrief = parsed.executive_brief.filter(function (b) { return typeof b === "string" && b.trim(); }).slice(0, 4);
    }
    if (parsed.daily_expression && parsed.daily_expression.phrase) {
      result.dailyExpression = parsed.daily_expression;
    }
    if (Array.isArray(parsed.stories)) {
      for (var k = 0; k < parsed.stories.length; k++) {
        var st = parsed.stories[k];
        var target = flatItems[st.id];
        if (!target) continue;
        if (st.summary) target.ref.summary = String(st.summary).trim();
        if (st.why_it_matters) target.ref.whyItMatters = String(st.why_it_matters).trim();
        if (st.zh_summary) target.ref.zhSummary = String(st.zh_summary).trim();
        if (Array.isArray(st.vocab)) target.ref.vocab = st.vocab.slice(0, 2);
      }
    }
    result.usedAi = true;
  } catch (err) {
    Logger.log("Gemini enhancement skipped (fallback to pure RSS): " + err);
  }
  return result;
}

// ============================================================================
// EMAIL RENDERER & SENDER
// ============================================================================

function escHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function describeSchedule(schedule) {
  var tzMap = {
    "Asia/Taipei": "台灣時間",
    "Asia/Tokyo": "東京時間",
    "America/Los_Angeles": "美西時間",
    "America/New_York": "美東時間",
    "Europe/London": "倫敦時間"
  };
  var tzLabel = tzMap[schedule.timezone] || schedule.timezone || "Asia/Taipei";
  if (schedule.paused) {
    return "Paused" + (schedule.pause_until ? " until " + schedule.pause_until : "");
  }
  var days = schedule.days || [0, 1, 2, 3, 4, 5, 6];
  var freqLabel = "Custom days";
  if (days.length === 7) freqLabel = "Daily";
  else if (days.length === 5 && days.indexOf(0) === -1 && days.indexOf(6) === -1) freqLabel = "Weekdays (Mon–Fri)";
  return freqLabel + " at " + (schedule.send_time || "07:30") + " (" + tzLabel + ")";
}

function buildEmailHtml(sections, config, aiData, now) {
  var tz = (config.schedule && config.schedule.timezone) || "Asia/Taipei";
  var dateDisplay = Utilities.formatDate(now, tz, "EEEE, MMMM d, yyyy");
  var timeDisplay = Utilities.formatDate(now, tz, "HH:mm z");
  var theme = THEMES[config.appearance.theme] || THEMES.classic_slate;
  var bodyPx = parseInt(config.appearance.font_size, 10) || 14;
  var titlePx = bodyPx + 2;
  var settingsUrl = getSettingsUrl();

  var totalStories = 0;
  for (var i = 0; i < sections.length; i++) totalStories += sections[i].items.length;
  var estMins = Math.max(2, Math.round(totalStories * (config.content.summary_length === "brief" ? 0.18 : config.content.summary_length === "indepth" ? 0.4 : 0.25)));

  // Top manage button in masthead
  var topPrefsBtn = settingsUrl
    ? '<a href="' + escHtml(settingsUrl) + '" target="_blank" style="display:inline-block;font-size:12px;font-weight:600;color:#ffffff;background-color:rgba(255,255,255,0.14);padding:5px 11px;border-radius:999px;text-decoration:none;border:1px solid rgba(255,255,255,0.24);">&#9881; Manage Preferences</a>'
    : "";

  // Top Brief / At a Glance block
  var topBriefHtml = "";
  if (config.content.show_top_brief && sections.length > 0) {
    if (aiData.executiveBrief && aiData.executiveBrief.length > 0) {
      var bullets = aiData.executiveBrief.map(function (b) {
        return '<tr><td style="padding:4px 0;vertical-align:top;width:16px;color:#0f766e;font-weight:700;font-size:' + bodyPx + 'px;">&bull;</td>' +
          '<td style="padding:4px 0;color:' + theme.bodyText + ';font-size:' + Math.max(13, bodyPx - 1) + 'px;line-height:1.55;">' + escHtml(b) + '</td></tr>';
      }).join("");
      topBriefHtml =
        '<tr><td style="padding:20px 24px 16px 24px;background-color:' + theme.glanceBg + ';border-bottom:1px solid ' + theme.border + ';">' +
        '<div style="font-size:12px;font-weight:800;letter-spacing:0.08em;text-transform:uppercase;color:#475569;margin-bottom:10px;">MORNING EXECUTIVE BRIEF</div>' +
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">' + bullets + '</table></td></tr>';
    } else {
      var glanceRows = sections.map(function (sec) {
        var top = sec.items[0];
        return '<tr><td style="padding:5px 0;vertical-align:top;font-size:13px;line-height:1.5;color:' + theme.bodyText + ';">' +
          '<span style="display:inline-block;font-size:11px;font-weight:700;color:' + sec.cat.badgeText + ';background-color:' + sec.cat.badgeBg + ';padding:2px 7px;border-radius:4px;margin-right:6px;">' + escHtml(sec.cat.label.split(" ")[0]) + '</span>' +
          '<span style="color:' + theme.titleText + ';font-weight:600;">' + escHtml(top.title) + '</span>' +
          ' <a href="' + escHtml(top.link) + '" target="_blank" title="Open article" style="display:inline-block;margin-left:4px;color:' + sec.cat.accent + ';font-size:12px;text-decoration:none;">&#128279;</a>' +
          '</td></tr>';
      }).join("");
      topBriefHtml =
        '<tr><td style="padding:20px 24px 16px 24px;background-color:' + theme.glanceBg + ';border-bottom:1px solid ' + theme.border + ';">' +
        '<div style="font-size:12px;font-weight:800;letter-spacing:0.08em;text-transform:uppercase;color:#475569;margin-bottom:10px;">TODAY AT A GLANCE</div>' +
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">' + glanceRows + '</table></td></tr>';
    }
  }

  // Category sections
  var nowMs = now.getTime();
  var sectionsHtml = sections.map(function (sec) {
    var cards = sec.items.map(function (item, idx) {
      var borderTop = idx > 0 ? "border-top:1px solid " + theme.border + ";" : "";
      var summaryText = (!aiData.usedAi && config.content.summary_length === "brief") ? item.briefSummary : item.summary;
      var watchBadge = (item.watchlistHits && item.watchlistHits.length > 0)
        ? ' <span style="display:inline-block;margin-left:5px;padding:1px 6px;border-radius:4px;background-color:#fef3c7;color:#92400e;font-size:11px;font-weight:700;">&#9733; ' + escHtml(item.watchlistHits[0]) + '</span>'
        : "";

      var whyBlock = item.whyItMatters
        ? '<div style="margin:8px 0;padding:8px 12px;border-left:3px solid ' + sec.cat.accent + ';background-color:' + theme.glanceBg + ';font-size:' + Math.max(12, bodyPx - 1) + 'px;color:' + theme.bodyText + ';line-height:1.55;"><strong style="color:' + theme.titleText + ';">Why it matters:</strong> ' + escHtml(item.whyItMatters) + '</div>'
        : "";

      var zhBlock = item.zhSummary
        ? '<div style="margin:6px 0 8px 0;padding:7px 10px;border-radius:6px;background-color:' + theme.glanceBg + ';font-size:' + Math.max(12, bodyPx - 1) + 'px;color:#475569;line-height:1.55;"><strong style="color:' + sec.cat.accent + ';margin-right:4px;">中文重點</strong>' + escHtml(item.zhSummary) + '</div>'
        : "";

      var vocabBlock = (item.vocab && item.vocab.length > 0)
        ? '<div style="margin:8px 0;padding:8px 12px;border-radius:6px;background-color:' + theme.glanceBg + ';border:1px solid ' + theme.border + ';font-size:12px;color:' + theme.bodyText + ';line-height:1.55;">' +
          '<div style="font-weight:700;color:' + sec.cat.accent + ';text-transform:uppercase;letter-spacing:0.04em;margin-bottom:4px;">Key Vocabulary</div>' +
          item.vocab.map(function (v) {
            return '<div><strong style="color:' + theme.titleText + ';">' + escHtml(v.word) + '</strong> <em style="color:#64748b;">(' + escHtml(v.pos || "") + ')</em> — ' + escHtml(v.def || "") + '</div>';
          }).join("") + '</div>'
        : "";

      return '<tr><td style="padding:16px 0;' + borderTop + '">' +
        '<div style="font-size:12px;font-weight:600;color:#6b7280;text-transform:uppercase;margin-bottom:4px;">' +
        '<span style="color:' + sec.cat.accent + ';">' + escHtml(item.source) + '</span> &middot; ' + escHtml(formatTimeAgo(item.publishedMs, nowMs)) + watchBadge +
        '</div>' +
        '<div style="margin:0 0 6px 0;">' +
        '<span style="font-size:' + titlePx + 'px;font-weight:700;color:' + theme.titleText + ';line-height:1.38;">' + escHtml(item.title) + '</span>' +
        ' <a href="' + escHtml(item.link) + '" target="_blank" title="Open article" style="display:inline-block;vertical-align:middle;margin-left:4px;padding:1px 6px;border-radius:5px;background-color:' + theme.glanceBg + ';border:1px solid ' + theme.border + ';color:' + sec.cat.accent + ';font-size:12px;font-weight:700;text-decoration:none;line-height:1.3;">&#128279;</a>' +
        '</div>' +
        '<div style="font-size:' + bodyPx + 'px;color:' + theme.bodyText + ';line-height:1.62;margin:0 0 8px 0;">' + escHtml(summaryText) + '</div>' +
        whyBlock + zhBlock + vocabBlock +
        '<a href="' + escHtml(item.link) + '" target="_blank" style="font-size:12px;font-weight:600;color:' + sec.cat.accent + ';text-decoration:none;">Read full story &rarr;</a>' +
        '</td></tr>';
    }).join("");

    return '<tr><td style="padding:24px 24px 6px 24px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">' +
      '<tr><td style="border-bottom:2px solid ' + sec.cat.accent + ';padding-bottom:8px;">' +
      '<span style="font-size:17px;font-weight:800;color:' + theme.titleText + ';">' + escHtml(sec.cat.label) + '</span>' +
      '<span style="display:block;font-size:12px;color:#6b7280;margin-top:2px;">' + escHtml(sec.cat.tagline) + '</span>' +
      '</td></tr>' + cards + '</table></td></tr>';
  }).join("");

  // Daily Expression card (shown when AI extracted one)
  var exprHtml = "";
  if (config.learning.show_daily_expression && aiData.dailyExpression) {
    exprHtml =
      '<tr><td style="padding:18px 24px 22px 24px;">' +
      '<div style="background-color:' + theme.glanceBg + ';border:1px solid ' + theme.border + ';border-radius:10px;padding:14px 16px;">' +
      '<div style="font-size:12px;font-weight:800;letter-spacing:0.08em;text-transform:uppercase;color:#0f766e;margin-bottom:6px;">DAILY NEWSROOM EXPRESSION</div>' +
      '<div style="font-size:15px;font-weight:700;color:' + theme.titleText + ';margin-bottom:4px;">&ldquo;' + escHtml(aiData.dailyExpression.phrase) + '&rdquo;</div>' +
      '<div style="font-size:13px;color:' + theme.bodyText + ';line-height:1.55;"><strong>Meaning:</strong> ' + escHtml(aiData.dailyExpression.meaning) +
      (aiData.dailyExpression.example ? '<br/><strong>Example:</strong> <em>' + escHtml(aiData.dailyExpression.example) + '</em>' : '') +
      '</div></div></td></tr>';
  }

  // Footer Manage Preferences CTA
  var footerCta = settingsUrl
    ? '<div style="margin-bottom:14px;"><a href="' + escHtml(settingsUrl) + '" target="_blank" style="display:inline-block;padding:10px 20px;border-radius:8px;background-color:' + theme.mastheadBg + ';color:#ffffff;font-size:13px;font-weight:700;text-decoration:none;">&#9881; Customize Topics, Length &amp; Schedule &rarr;</a></div>'
    : '<div style="margin-bottom:10px;font-size:12px;color:#64748b;">Tip: Deploy this Apps Script as a Web App and open it once to activate the Manage Preferences button here.</div>';

  return '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1.0"/></head>' +
    '<body style="margin:0;padding:0;background-color:' + theme.outerBg + ';font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,Helvetica,Arial,sans-serif;color:' + theme.titleText + ';">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:' + theme.outerBg + ';padding:20px 12px;">' +
    '<tr><td align="center">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:640px;background-color:' + theme.cardBg + ';border-radius:12px;overflow:hidden;border:1px solid ' + theme.border + ';">' +
    '<tr><td style="background-color:' + theme.mastheadBg + ';padding:24px 24px 22px 24px;color:#ffffff;">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>' +
    '<td style="font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:' + theme.mastheadSub + ';">DAILY ENGLISH BRIEFING</td>' +
    '<td align="right">' + topPrefsBtn + '</td>' +
    '</tr></table>' +
    '<div style="font-family:Georgia,\'Times New Roman\',serif;font-size:26px;font-weight:700;line-height:1.2;color:#ffffff;margin:10px 0 8px 0;">The Morning Dispatch</div>' +
    '<div style="font-size:13px;color:' + theme.mastheadSub + ';">' + escHtml(dateDisplay) + ' &nbsp;&middot;&nbsp; ' + totalStories + ' curated stories &nbsp;&middot;&nbsp; ~' + estMins + ' min read</div>' +
    '</td></tr>' +
    topBriefHtml +
    sectionsHtml +
    exprHtml +
    '<tr><td style="padding:22px 24px 26px 24px;background-color:' + theme.glanceBg + ';border-top:1px solid ' + theme.border + ';text-align:center;">' +
    footerCta +
    '<div style="font-size:12px;color:#64748b;line-height:1.6;">Schedule: ' + escHtml(describeSchedule(config.schedule)) + ' &middot; Generated at ' + escHtml(timeDisplay) + (aiData.usedAi ? ' &middot; Gemini AI Enhanced' : ' &middot; Pure RSS Mode') + '</div>' +
    '</td></tr>' +
    '</table></td></tr></table></body></html>';
}

function buildEmailPlainText(sections, config, aiData, now) {
  var tz = (config.schedule && config.schedule.timezone) || "Asia/Taipei";
  var lines = [
    "THE MORNING DISPATCH — " + Utilities.formatDate(now, tz, "EEEE, MMMM d, yyyy"),
    "============================================================",
    ""
  ];
  if (aiData.executiveBrief && aiData.executiveBrief.length > 0) {
    lines.push("MORNING EXECUTIVE BRIEF");
    for (var b = 0; b < aiData.executiveBrief.length; b++) {
      lines.push("* " + aiData.executiveBrief[b]);
    }
    lines.push("");
  }
  for (var s = 0; s < sections.length; s++) {
    var sec = sections[s];
    lines.push(sec.cat.label.toUpperCase());
    lines.push("----------------------------");
    for (var i = 0; i < sec.items.length; i++) {
      var it = sec.items[i];
      lines.push(it.title + " [" + it.source + "]");
      lines.push(it.summary);
      if (it.whyItMatters) lines.push("Why it matters: " + it.whyItMatters);
      if (it.zhSummary) lines.push("中文重點: " + it.zhSummary);
      lines.push(it.link);
      lines.push("");
    }
  }
  var settingsUrl = getSettingsUrl();
  if (settingsUrl) {
    lines.push("Manage Preferences: " + settingsUrl);
  }
  return lines.join("\n");
}

function generateAndSendDigest(config, isTest) {
  var recipient = (config.recipient_email || "").trim() || getOwnerEmail();
  if (!recipient) {
    return { ok: false, error: "找不到收件人 Gmail 地址，請在設定頁填入收件信箱。" };
  }

  var sections = collectDigest(config);
  var totalStories = 0;
  for (var i = 0; i < sections.length; i++) totalStories += sections[i].items.length;

  if (totalStories === 0) {
    return { ok: false, error: "目前沒有抓到符合條件的新聞（請確認至少啟用 1 個主題且未全部被屏蔽關鍵字過濾）。" };
  }

  var aiData = maybeEnhanceWithGemini(sections, config);
  var now = new Date();
  var tz = (config.schedule && config.schedule.timezone) || "Asia/Taipei";
  var shortDate = Utilities.formatDate(now, tz, "MMM d, yyyy");
  var subject = (isTest ? "[Test] " : "") + "The Morning Dispatch — " + shortDate + " (" + totalStories + " English Headlines)";

  var htmlBody = buildEmailHtml(sections, config, aiData, now);
  var textBody = buildEmailPlainText(sections, config, aiData, now);

  MailApp.sendEmail({
    to: recipient,
    subject: subject,
    body: textBody,
    htmlBody: htmlBody,
    name: "The Morning Dispatch"
  });

  var sentAt = Utilities.formatDate(now, tz, "yyyy-MM-dd HH:mm z");
  PropertiesService.getUserProperties().setProperty(PROP_LAST_SENT_AT, sentAt);

  return {
    ok: true,
    recipient: recipient,
    totalStories: totalStories,
    usedAi: aiData.usedAi,
    sentAt: sentAt
  };
}
