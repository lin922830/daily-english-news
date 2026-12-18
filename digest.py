#!/usr/bin/env python3
"""The Morning Dispatch — Daily English News Digest (GitHub Actions Edition).

Reads user preferences from config.json, fetches 12 curated English news categories
(30+ verified RSS/RDF/Atom feeds), optionally enhances with Gemini AI, and sends a
responsive HTML email to Gmail.

Zero external dependencies (Python 3.12 standard library only).
"""

from __future__ import annotations

import argparse
import dataclasses
import datetime as dt
import email.utils
import html
import json
import os
import re
import smtplib
import ssl
import sys
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor, as_completed
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from pathlib import Path
from zoneinfo import ZoneInfo

USER_AGENT = "TheMorningDispatch/1.0 (+https://github.com)"
REPO_DIR = Path(__file__).resolve().parent
CONFIG_PATH = REPO_DIR / "config.json"

EXCLUDED_TITLE_PATTERNS = (
    r"\bblack friday\b",
    r"\bcyber monday\b",
    r"\bprime day\b",
    r"\bdeals?\b",
    r"\bdiscounted\b",
    r"\bgift guide\b",
    r"\bholiday gifts?\b",
    r"\bon sale\b",
    r"\bpromo code\b",
    r"\bcoupon\b",
    r"\bbuy now\b",
)

BOILERPLATE_PATTERNS = (
    r"This story originally appeared in .*?(?:sign up here\.|newsletter\.)\s*",
    r"MIT Technology Review Explains:.*?(?:understand what[’']s coming next\.)\s*",
    r"Tell us:\s*have you been affected.*$",
    r"Sign up for .*?newsletter.*$",
    r"Continue reading\.\.\.$",
    r"Read more\.{0,3}$",
)


@dataclasses.dataclass
class FeedSource:
    name: str
    url: str
    max_pick: int = 2
    fetch_meta_if_empty: bool = False


@dataclasses.dataclass
class CategoryConfig:
    key: str
    label: str
    tagline: str
    accent_color: str
    badge_bg: str
    badge_text: str
    feeds: list[FeedSource]


@dataclasses.dataclass
class NewsItem:
    category_key: str
    source: str
    title: str
    link: str
    summary: str
    brief_summary: str
    published: dt.datetime | None
    why_it_matters: str = ""
    zh_summary: str = ""
    vocab: list[dict] = dataclasses.field(default_factory=list)
    watchlist_hits: list[str] = dataclasses.field(default_factory=list)


CATEGORIES: list[CategoryConfig] = [
    CategoryConfig(
        key="taiwan",
        label="Taiwan Headlines",
        tagline="Top English coverage from Taiwan",
        accent_color="#0f766e",
        badge_bg="#ccfbf1",
        badge_text="#115e59",
        feeds=[
            FeedSource("Focus Taiwan", "https://feeds.feedburner.com/rsscna/engnews", max_pick=3),
            FeedSource("Taipei Times", "https://www.taipeitimes.com/xml/index.rss", max_pick=3, fetch_meta_if_empty=True),
        ],
    ),
    CategoryConfig(
        key="world",
        label="World News",
        tagline="Global politics, society, and major developments",
        accent_color="#1d4ed8",
        badge_bg="#dbeafe",
        badge_text="#1e40af",
        feeds=[
            FeedSource("BBC World", "https://feeds.bbci.co.uk/news/world/rss.xml", max_pick=2),
            FeedSource("New York Times", "https://rss.nytimes.com/services/xml/rss/nyt/World.xml", max_pick=2),
            FeedSource("The Guardian", "https://www.theguardian.com/world/rss", max_pick=2),
        ],
    ),
    CategoryConfig(
        key="asia",
        label="Asia-Pacific",
        tagline="Regional diplomacy, economy, and security across Asia",
        accent_color="#0369a1",
        badge_bg="#e0f2fe",
        badge_text="#075985",
        feeds=[
            FeedSource("BBC Asia", "https://feeds.bbci.co.uk/news/world/asia/rss.xml", max_pick=2),
            FeedSource("The Guardian Asia", "https://www.theguardian.com/world/asia/rss", max_pick=2),
            FeedSource("New York Times Asia", "https://rss.nytimes.com/services/xml/rss/nyt/AsiaPacific.xml", max_pick=2),
        ],
    ),
    CategoryConfig(
        key="tech",
        label="Tech & AI",
        tagline="Artificial intelligence, computing, and digital policy",
        accent_color="#6d28d9",
        badge_bg="#ede9fe",
        badge_text="#5b21b6",
        feeds=[
            FeedSource("BBC Tech", "https://feeds.bbci.co.uk/news/technology/rss.xml", max_pick=2),
            FeedSource("The Guardian Tech", "https://www.theguardian.com/uk/technology/rss", max_pick=2),
            FeedSource("MIT Tech Review", "https://www.technologyreview.com/feed/", max_pick=2),
            FeedSource("Ars Technica", "https://feeds.arstechnica.com/arstechnica/index", max_pick=2),
        ],
    ),
    CategoryConfig(
        key="business",
        label="Business & Finance",
        tagline="Macroeconomics, corporate strategy, and global trade",
        accent_color="#b45309",
        badge_bg="#fef3c7",
        badge_text="#92400e",
        feeds=[
            FeedSource("Financial Times", "https://www.ft.com/rss/home", max_pick=2),
            FeedSource("CNBC Finance", "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=10000664", max_pick=2),
            FeedSource("BBC Business", "https://feeds.bbci.co.uk/news/business/rss.xml", max_pick=2),
            FeedSource("New York Times Business", "https://rss.nytimes.com/services/xml/rss/nyt/Business.xml", max_pick=2),
        ],
    ),
    CategoryConfig(
        key="markets",
        label="Markets & Investing",
        tagline="Equities, central banks, M&A, and global capital flows",
        accent_color="#c2410c",
        badge_bg="#ffedd5",
        badge_text="#9a3412",
        feeds=[
            FeedSource("CNBC Markets", "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=20910258", max_pick=3),
            FeedSource("CNBC Investing", "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=15839069", max_pick=3),
        ],
    ),
    CategoryConfig(
        key="startups",
        label="Startups & Digital",
        tagline="Silicon Valley, open-source engineering, and tech culture",
        accent_color="#4338ca",
        badge_bg="#e0e7ff",
        badge_text="#3730a3",
        feeds=[
            FeedSource("Wired Business", "https://www.wired.com/feed/category/business/latest/rss", max_pick=3),
            FeedSource("Hacker News", "https://hnrss.org/frontpage", max_pick=3),
        ],
    ),
    CategoryConfig(
        key="science",
        label="Science & Space",
        tagline="Breakthrough research, materials science, and spaceflight",
        accent_color="#047857",
        badge_bg="#d1fae5",
        badge_text="#065f46",
        feeds=[
            FeedSource("ScienceDaily", "https://www.sciencedaily.com/rss/top/science.xml", max_pick=2),
            FeedSource("BBC Science", "https://feeds.bbci.co.uk/news/science_and_environment/rss.xml", max_pick=2),
            FeedSource("NASA", "https://www.nasa.gov/rss/dyn/breaking_news.rss", max_pick=2),
        ],
    ),
    CategoryConfig(
        key="health",
        label="Health & Longevity",
        tagline="Medicine, neuroscience, mental health, and public wellbeing",
        accent_color="#be123c",
        badge_bg="#ffe4e6",
        badge_text="#9f1239",
        feeds=[
            FeedSource("BBC Health", "https://feeds.bbci.co.uk/news/health/rss.xml", max_pick=2),
            FeedSource("New York Times Health", "https://rss.nytimes.com/services/xml/rss/nyt/Health.xml", max_pick=2),
            FeedSource("ScienceDaily Health", "https://www.sciencedaily.com/rss/top/health.xml", max_pick=2),
        ],
    ),
    CategoryConfig(
        key="climate",
        label="Climate & Energy",
        tagline="Extreme weather, ecosystems, and the clean-energy transition",
        accent_color="#15803d",
        badge_bg="#dcfce7",
        badge_text="#166534",
        feeds=[
            FeedSource("The Guardian Environment", "https://www.theguardian.com/uk/environment/rss", max_pick=3),
            FeedSource("New York Times Climate", "https://rss.nytimes.com/services/xml/rss/nyt/Climate.xml", max_pick=3),
        ],
    ),
    CategoryConfig(
        key="culture",
        label="Culture & Travel",
        tagline="Language, entertainment, media, and global travel",
        accent_color="#a21caf",
        badge_bg="#fae8ff",
        badge_text="#86198f",
        feeds=[
            FeedSource("BBC Entertainment", "https://feeds.bbci.co.uk/news/entertainment_and_arts/rss.xml", max_pick=2),
            FeedSource("The Guardian Culture", "https://www.theguardian.com/uk/culture/rss", max_pick=2),
            FeedSource("New York Times Travel", "https://rss.nytimes.com/services/xml/rss/nyt/Travel.xml", max_pick=2),
        ],
    ),
    CategoryConfig(
        key="sports",
        label="Sports",
        tagline="Premier League, international tournaments, and major athletics",
        accent_color="#dc2626",
        badge_bg="#fee2e2",
        badge_text="#991b1b",
        feeds=[
            FeedSource("BBC Sport", "https://feeds.bbci.co.uk/sport/rss.xml", max_pick=3),
            FeedSource("The Guardian Sport", "https://www.theguardian.com/uk/sport/rss", max_pick=3),
        ],
    ),
]

CATEGORY_MAP = {c.key: c for c in CATEGORIES}

THEMES = {
    "classic_slate": {
        "outer_bg": "#f3f4f6",
        "card_bg": "#ffffff",
        "masthead_bg": "#0f172a",
        "masthead_sub": "#94a3b8",
        "glance_bg": "#f8fafc",
        "border": "#e5e7eb",
        "title_text": "#111827",
        "body_text": "#374151",
    },
    "warm_paper": {
        "outer_bg": "#f3e9dc",
        "card_bg": "#fffaf3",
        "masthead_bg": "#4a1d1f",
        "masthead_sub": "#e7c9b9",
        "glance_bg": "#f9efe3",
        "border": "#e6d5c3",
        "title_text": "#231917",
        "body_text": "#473732",
    },
    "minimalist": {
        "outer_bg": "#f4f4f5",
        "card_bg": "#ffffff",
        "masthead_bg": "#18181b",
        "masthead_sub": "#a1a1aa",
        "glance_bg": "#fafafa",
        "border": "#e4e4e7",
        "title_text": "#09090b",
        "body_text": "#3f3f46",
    },
    "forest_ink": {
        "outer_bg": "#ecf3ef",
        "card_bg": "#ffffff",
        "masthead_bg": "#11352b",
        "masthead_sub": "#a7c9be",
        "glance_bg": "#f4f9f6",
        "border": "#d7e6de",
        "title_text": "#0f241d",
        "body_text": "#314940",
    },
}


def load_config() -> dict:
    if CONFIG_PATH.exists():
        try:
            return json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
        except Exception as exc:
            print(f"[warn] Failed to parse {CONFIG_PATH}: {exc}", file=sys.stderr)
    return {
        "schedule": {
            "frequency": "daily",
            "days": [0, 1, 2, 3, 4, 5, 6],
            "send_time": "07:30",
            "timezone": "Asia/Taipei",
            "paused": False,
            "pause_until": "",
            "weekend_deep_dive": False,
        },
        "content": {
            "category_order": [c.key for c in CATEGORIES],
            "enabled_categories": {c.key: c.key in ("taiwan", "world", "tech", "business") for c in CATEGORIES},
            "enabled_sources": {},
            "custom_feeds": [],
            "articles_per_category": 3,
            "summary_length": "standard",
            "show_top_brief": True,
        },
        "learning": {
            "language_mode": "pure_english",
            "english_level": "original",
            "show_daily_expression": True,
        },
        "filters": {
            "watchlist": ["AI", "Taiwan", "Nvidia"],
            "mute_keywords": ["Cyber Monday", "Black Friday"],
        },
        "appearance": {
            "theme": "classic_slate",
            "font_size": "14",
        },
        "ai": {
            "enabled": True,
            "provider": "gemini",
            "fallback_to_rss": True,
        },
    }


def should_send_now(config: dict) -> tuple[bool, str, dict]:
    """Evaluate schedule rules in config.json with a 4-hour catch-up window and daily sent marker."""
    sched = config.get("schedule", {})
    tz_name = sched.get("timezone", "Asia/Taipei") or "Asia/Taipei"
    tz = ZoneInfo(tz_name)
    now_local = dt.datetime.now(tz)
    today_str = now_local.strftime("%Y-%m-%d")

    marker_file = REPO_DIR / ".sent_marker" / "sent.txt"
    if marker_file.exists():
        return False, f"Already sent today ({today_str})", config

    if sched.get("paused"):
        pause_until = (sched.get("pause_until") or "").strip()
        if not pause_until or today_str < pause_until:
            return False, f"Paused (until {pause_until or 'manual resume'})", config

    # Convert Python weekday (0=Mon..6=Sun) -> JS weekday (0=Sun..6=Sat)
    js_day = (now_local.weekday() + 1) % 7
    allowed_days = sched.get("days", [0, 1, 2, 3, 4, 5, 6])
    if js_day not in allowed_days:
        return False, f"Day {js_day} not in allowed days {allowed_days}", config

    send_time = str(sched.get("send_time", "07:30") or "07:30")
    try:
        target_h, target_m = [int(x) for x in send_time.split(":", 1)]
    except Exception:
        target_h, target_m = 7, 30

    target_min = target_h * 60 + target_m
    now_min = now_local.hour * 60 + now_local.minute

    # Allow a 4-hour catch-up window in case GitHub Actions cron is delayed
    if not (target_min <= now_min < target_min + 240):
        return False, f"Current local time {now_local.strftime('%H:%M')} outside window [{send_time}, +4h)", config

    effective = json.loads(json.dumps(config))
    if sched.get("weekend_deep_dive") and js_day in (0, 6):
        effective.setdefault("content", {})["summary_length"] = "indepth"

    return True, f"Matched schedule {send_time} ({tz_name})", effective


def http_get(url: str, timeout: int = 12) -> bytes:
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": USER_AGENT,
            "Accept": "application/rss+xml, application/atom+xml, application/xml, text/xml, text/html;q=0.8",
        },
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def clean_html_text(raw: str) -> str:
    if not raw:
        return ""
    text = html.unescape(raw)
    text = re.sub(r"<script[^>]*>.*?</script>", " ", text, flags=re.I | re.S)
    text = re.sub(r"<style[^>]*>.*?</style>", " ", text, flags=re.I | re.S)
    text = re.sub(r"([^.!?:;\"'”’\s])\s*</(?:p|div|li|h[1-6])>", r"\1. ", text, flags=re.I)
    text = re.sub(r"<[^>]+>", " ", text)
    text = html.unescape(text)
    text = re.sub(r"\s+", " ", text).strip()
    for pat in BOILERPLATE_PATTERNS:
        text = re.sub(pat, "", text, flags=re.I).strip()
    text = re.sub(r"\.([A-Z])", r". \1", text)
    return text


def trim_to_sentences(text: str, max_chars: int = 310) -> str:
    text = text.strip()
    if not text:
        return ""
    if len(text) <= max_chars:
        if text[-1] not in ".!?\"'”’":
            last_end = max(text.rfind(". "), text.rfind("! "), text.rfind("? "))
            if last_end >= 75:
                return text[: last_end + 1].strip()
        return text

    window = text[: max_chars + 1]
    matches = list(re.finditer(r"[.!?](?:\s|$)", window))
    for m in reversed(matches):
        if m.end() >= 85:
            return window[: m.end()].strip()

    cut = window.rsplit(" ", 1)[0].rstrip(",;:-— ")
    return f"{cut}…"


def fetch_meta_description(url: str) -> str:
    try:
        raw = http_get(url, timeout=8).decode("utf-8", errors="ignore")
    except Exception:
        return ""
    patterns = (
        r'<meta\s+name=["\']description["\']\s+content=["\']([^"\']+)["\']',
        r'<meta\s+content=["\']([^"\']+)["\']\s+name=["\']description["\']',
        r'<meta\s+property=["\']og:description["\']\s+content=["\']([^"\']+)["\']',
    )
    for pat in patterns:
        m = re.search(pat, raw, flags=re.I)
        if m:
            cleaned = clean_html_text(m.group(1))
            if cleaned:
                return cleaned
    return ""


def parse_date(raw: str | None) -> dt.datetime | None:
    if not raw:
        return None
    raw = raw.strip()
    try:
        parsed = email.utils.parsedate_to_datetime(raw)
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=dt.timezone.utc)
        return parsed.astimezone(dt.timezone.utc)
    except Exception:
        pass
    try:
        iso = raw.replace("Z", "+00:00")
        parsed = dt.datetime.fromisoformat(iso)
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=dt.timezone.utc)
        return parsed.astimezone(dt.timezone.utc)
    except Exception:
        return None


def local_tag(tag: str) -> str:
    return tag.split("}", 1)[-1].lower()


def is_excluded_title(title: str) -> bool:
    return any(re.search(pat, title, flags=re.I) for pat in EXCLUDED_TITLE_PATTERNS)


def is_muted(text: str, mute_keywords: list[str]) -> bool:
    lower = text.lower()
    return any(kw.strip().lower() in lower for kw in mute_keywords if kw and kw.strip())


def find_watchlist_hits(text: str, watchlist: list[str]) -> list[str]:
    lower = text.lower()
    return [kw.strip() for kw in watchlist if kw and kw.strip() and kw.strip().lower() in lower]


def title_tokens(title: str) -> set[str]:
    words = re.findall(r"[a-z0-9]{3,}", title.lower())
    stop = {"the", "and", "for", "with", "that", "this", "from", "into", "over", "after", "amid", "says", "will"}
    return {w for w in words if w not in stop}


def is_duplicate(item: NewsItem, seen_links: set[str], seen_token_sets: list[set[str]]) -> bool:
    norm_link = re.sub(r"[?#].*$", "", item.link.strip().lower()).rstrip("/")
    if norm_link in seen_links:
        return True
    tokens = title_tokens(item.title)
    if len(tokens) >= 3:
        for prev in seen_token_sets:
            if not prev:
                continue
            overlap = len(tokens & prev) / min(len(tokens), len(prev))
            if overlap >= 0.6:
                return True
    return False


def parse_feed(source: FeedSource, category_key: str) -> list[NewsItem]:
    try:
        raw = http_get(source.url, timeout=12)
        root = ET.fromstring(raw)
    except Exception as exc:
        print(f"[warn] Failed to fetch {source.name} ({source.url}): {exc}", file=sys.stderr)
        return []

    entries = [el for el in root.iter() if local_tag(el.tag) in ("item", "entry")]
    items: list[NewsItem] = []

    for entry in entries:
        title = ""
        link = ""
        desc = ""
        date_str = ""

        for child in entry:
            tag = local_tag(child.tag)
            text = (child.text or "").strip()
            if tag == "title" and not title:
                title = clean_html_text(text)
            elif tag == "link" and not link:
                href = child.attrib.get("href", "").strip()
                link = href or text
            elif tag in ("description", "summary") and not desc:
                desc = clean_html_text(text)
            elif tag == "content" and not desc:
                desc = clean_html_text(text)
            elif tag in ("pubdate", "published", "updated", "date") and not date_str:
                date_str = text

        if not title or not link or is_excluded_title(title):
            continue
        if source.name == "Hacker News" and desc.startswith("Article URL:"):
            desc = ""

        items.append(
            NewsItem(
                category_key=category_key,
                source=source.name,
                title=title,
                link=link,
                summary=trim_to_sentences(desc, max_chars=310),
                brief_summary=trim_to_sentences(desc, max_chars=165),
                published=parse_date(date_str),
            )
        )

    return items


def collect_digest(config: dict) -> list[tuple[CategoryConfig, list[NewsItem]]]:
    content_cfg = config.get("content", {})
    order = content_cfg.get("category_order") or [c.key for c in CATEGORIES]
    enabled_cats = content_cfg.get("enabled_categories", {})
    enabled_sources = content_cfg.get("enabled_sources", {})
    custom_feeds = content_cfg.get("custom_feeds", [])
    articles_limit = max(1, min(6, int(content_cfg.get("articles_per_category", 3))))

    filters_cfg = config.get("filters", {})
    watchlist = filters_cfg.get("watchlist", [])
    mute_keywords = filters_cfg.get("mute_keywords", [])

    active_specs: list[tuple[CategoryConfig, list[FeedSource]]] = []
    all_feeds: list[tuple[str, FeedSource]] = []

    for key in order:
        if not enabled_cats.get(key):
            continue
        cat = CATEGORY_MAP.get(key)
        if not cat:
            continue
        cat_feeds = [f for f in cat.feeds if enabled_sources.get(f.name, True) is not False]
        for cf in custom_feeds:
            if isinstance(cf, dict) and cf.get("category") == key and cf.get("url"):
                cat_feeds.append(
                    FeedSource(
                        name=cf.get("name") or "Custom RSS",
                        url=cf["url"],
                        max_pick=2,
                        fetch_meta_if_empty=True,
                    )
                )
        if not cat_feeds:
            continue
        active_specs.append((cat, cat_feeds))
        for f in cat_feeds:
            all_feeds.append((key, f))

    # Fetch all active RSS feeds in parallel
    fetched_map: dict[tuple[str, str, str], list[NewsItem]] = {}
    with ThreadPoolExecutor(max_workers=10) as pool:
        future_to_key = {
            pool.submit(parse_feed, src, cat_key): (cat_key, src.name, src.url)
            for cat_key, src in all_feeds
        }
        for fut in as_completed(future_to_key):
            k = future_to_key[fut]
            try:
                fetched_map[k] = fut.result()
            except Exception:
                fetched_map[k] = []

    seen_links: set[str] = set()
    seen_token_sets: list[set[str]] = []
    sections: list[tuple[CategoryConfig, list[NewsItem]]] = []

    for cat, cat_feeds in active_specs:
        pools: list[tuple[FeedSource, list[NewsItem]]] = []
        for src in cat_feeds:
            items = list(fetched_map.get((cat.key, src.name, src.url), []))
            items.sort(
                key=lambda x: 1 if find_watchlist_hits(f"{x.title} {x.summary}", watchlist) else 0,
                reverse=True,
            )
            pools.append((src, items))

        picked: list[NewsItem] = []
        picked_per_src = {src.name: 0 for src in cat_feeds}
        made_progress = True

        while len(picked) < articles_limit and made_progress:
            made_progress = False
            for src, feed_items in pools:
                if len(picked) >= articles_limit:
                    break
                max_for_src = max(src.max_pick, (articles_limit + len(cat_feeds) - 1) // len(cat_feeds))
                if picked_per_src[src.name] >= max_for_src:
                    continue
                while feed_items:
                    cand = feed_items.pop(0)
                    if is_muted(f"{cand.title} {cand.summary}", mute_keywords):
                        continue
                    if is_duplicate(cand, seen_links, seen_token_sets):
                        continue
                    if (not cand.summary or len(cand.summary) < 40) and src.fetch_meta_if_empty:
                        meta = fetch_meta_description(cand.link)
                        cand.summary = trim_to_sentences(meta, max_chars=310)
                        cand.brief_summary = trim_to_sentences(meta, max_chars=165)
                    if not cand.summary or len(cand.summary) < 45:
                        if src.name == "Hacker News":
                            cand.summary = "Trending discussion on Hacker News. Open the link to read the full technical write-up."
                            cand.brief_summary = cand.summary
                        else:
                            continue

                    cand.watchlist_hits = find_watchlist_hits(f"{cand.title} {cand.summary}", watchlist)
                    norm_link = re.sub(r"[?#].*$", "", cand.link.strip().lower()).rstrip("/")
                    seen_links.add(norm_link)
                    seen_token_sets.append(title_tokens(cand.title))
                    picked.append(cand)
                    picked_per_src[src.name] += 1
                    made_progress = True
                    break

        picked.sort(key=lambda x: 1 if x.watchlist_hits else 0, reverse=True)
        if picked:
            sections.append((cat, picked))

    return sections


def maybe_enhance_with_ai(
    sections: list[tuple[CategoryConfig, list[NewsItem]]],
    config: dict,
) -> tuple[list[str], dict | None, bool]:
    ai_cfg = config.get("ai", {})
    if not ai_cfg.get("enabled", True):
        return [], None, False

    gemini_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not gemini_key:
        return [], None, False

    flat: list[tuple[int, NewsItem, str]] = []
    for cat, items in sections:
        for it in items:
            flat.append((len(flat), it, cat.label))
    if not flat:
        return [], None, False

    content_cfg = config.get("content", {})
    learning_cfg = config.get("learning", {})
    summary_len = content_cfg.get("summary_length", "standard")
    lang_mode = learning_cfg.get("language_mode", "pure_english")
    eng_level = learning_cfg.get("english_level", "original")
    want_expr = bool(learning_cfg.get("show_daily_expression", True))

    len_instr = {
        "brief": "Rewrite each story summary into 1 crisp, punchy English sentence (under 24 words).",
        "standard": "Polish each story summary into 2 clear, engaging English sentences.",
        "indepth": "Polish each story summary into 2-3 clear English sentences AND write a 1-sentence 'why_it_matters' takeaway.",
    }.get(summary_len, "Polish each story summary into 2 clear English sentences.")

    level_instr = {
        "original": "Keep an authentic international newsroom English tone.",
        "b1_b2": "Use clear, accessible B1-B2 English vocabulary and straightforward sentence structure.",
        "c1_exec": "Use crisp, executive C1 business English.",
    }.get(eng_level, "Keep an authentic newsroom English tone.")

    want_vocab = lang_mode == "english_vocab"
    want_zh = lang_mode == "bilingual"
    want_why = summary_len == "indepth"

    input_lines = "\n".join(
        f"#{idx} [{cat_label} / {it.source}] {it.title} — {it.summary}"
        for idx, it, cat_label in flat
    )

    prompt = (
        "You are the editor of 'The Morning Dispatch', a daily English news briefing.\n"
        "Strictly base all facts ONLY on the input headlines and summaries below (never invent facts).\n"
        f"{len_instr}\n{level_instr}\n"
        "Return ONLY valid JSON with this exact schema:\n"
        "{\n"
        '  "executive_brief": ["4 single-sentence English takeaways covering the top stories"],\n'
        + (
            '  "daily_expression": {"phrase": "an authentic English idiom/collocation from today\'s stories", "meaning": "concise English definition", "example": "1 natural sentence referencing today\'s news"},\n'
            if want_expr
            else '  "daily_expression": null,\n'
        )
        + '  "stories": [\n'
        "    {\n"
        '      "id": 0,\n'
        '      "summary": "rewritten English summary",\n'
        + ('      "why_it_matters": "1-sentence English strategic takeaway",\n' if want_why else '      "why_it_matters": "",\n')
        + ('      "zh_summary": "concise Traditional Chinese (繁體中文) summary",\n' if want_zh else '      "zh_summary": "",\n')
        + ('      "vocab": [{"word": "word from story", "pos": "n./v./adj.", "def": "short English definition"}] (2 items)\n' if want_vocab else '      "vocab": []\n')
        + "    }\n  ]\n}\n\nINPUT STORIES:\n"
        + input_lines
    )

    try:
        model = os.getenv("GEMINI_MODEL", "gemini-2.5-flash")
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={gemini_key}"
        payload = json.dumps(
            {
                "contents": [{"parts": [{"text": prompt}]}],
                "generationConfig": {"responseMimeType": "application/json", "temperature": 0.3},
            }
        ).encode("utf-8")
        req = urllib.request.Request(url, data=payload, headers={"Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=30) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        text = data["candidates"][0]["content"]["parts"][0]["text"]
        parsed = json.loads(text)

        brief = [b.strip() for b in parsed.get("executive_brief", []) if isinstance(b, str) and b.strip()][:4]
        expr = parsed.get("daily_expression") if isinstance(parsed.get("daily_expression"), dict) else None
        for st in parsed.get("stories", []):
            idx = st.get("id")
            if isinstance(idx, int) and 0 <= idx < len(flat):
                target = flat[idx][1]
                if st.get("summary"):
                    target.summary = str(st["summary"]).strip()
                if st.get("why_it_matters"):
                    target.why_it_matters = str(st["why_it_matters"]).strip()
                if st.get("zh_summary"):
                    target.zh_summary = str(st["zh_summary"]).strip()
                if isinstance(st.get("vocab"), list):
                    target.vocab = st["vocab"][:2]
        return brief, expr, True
    except Exception as exc:
        print(f"[warn] Gemini enhancement skipped (fallback to RSS): {exc}", file=sys.stderr)
        return [], None, False


def format_time_ago(pub: dt.datetime | None, now_utc: dt.datetime) -> str:
    if not pub:
        return "Today"
    minutes = int((now_utc - pub).total_seconds() // 60)
    if minutes < 0:
        return "Just now"
    if minutes < 60:
        return f"{max(1, minutes)}m ago"
    hours = minutes // 60
    if hours < 24:
        return f"{hours}h ago"
    return f"{hours // 24}d ago"


def describe_schedule(sched: dict) -> str:
    tz_map = {
        "Asia/Taipei": "台灣時間",
        "Asia/Tokyo": "東京時間",
        "America/Los_Angeles": "美西時間",
        "America/New_York": "美東時間",
        "Europe/London": "倫敦時間",
    }
    tz_label = tz_map.get(sched.get("timezone", "Asia/Taipei"), sched.get("timezone", "Asia/Taipei"))
    if sched.get("paused"):
        pu = sched.get("pause_until") or ""
        return f"Paused{f' until {pu}' if pu else ''}"
    days = sched.get("days", [0, 1, 2, 3, 4, 5, 6])
    if len(days) == 7:
        freq = "Daily"
    elif days == [1, 2, 3, 4, 5]:
        freq = "Weekdays (Mon–Fri)"
    else:
        freq = "Custom days"
    return f"{freq} at {sched.get('send_time', '07:30')} ({tz_label})"


def build_email_html(
    sections: list[tuple[CategoryConfig, list[NewsItem]]],
    config: dict,
    now_local: dt.datetime,
    ai_brief: list[str],
    daily_expr: dict | None,
    used_ai: bool,
    settings_url: str,
) -> str:
    now_utc = now_local.astimezone(dt.timezone.utc)
    date_display = now_local.strftime("%A, %B %-d, %Y")
    total_stories = sum(len(items) for _, items in sections)

    appearance = config.get("appearance", {})
    theme = THEMES.get(appearance.get("theme", "classic_slate"), THEMES["classic_slate"])
    body_px = int(appearance.get("font_size", "14") or 14)
    title_px = body_px + 2

    summary_len = config.get("content", {}).get("summary_length", "standard")
    est_minutes = max(2, round(total_stories * (0.18 if summary_len == "brief" else 0.4 if summary_len == "indepth" else 0.25)))

    top_prefs_btn = (
        f'<a href="{html.escape(settings_url)}" target="_blank" style="display:inline-block;font-size:12px;font-weight:600;color:#ffffff;background-color:rgba(255,255,255,0.14);padding:5px 11px;border-radius:999px;text-decoration:none;border:1px solid rgba(255,255,255,0.24);">&#9881; Manage Preferences</a>'
        if settings_url
        else ""
    )

    top_brief_html = ""
    if config.get("content", {}).get("show_top_brief", True) and sections:
        if ai_brief:
            bullets_html = "".join(
                f'<tr><td style="padding:4px 0;vertical-align:top;width:16px;color:#0f766e;font-weight:700;font-size:{body_px}px;">&bull;</td>'
                f'<td style="padding:4px 0;color:{theme["body_text"]};font-size:{max(13, body_px - 1)}px;line-height:1.55;">{html.escape(b)}</td></tr>'
                for b in ai_brief
            )
            top_brief_html = (
                f'<tr><td style="padding:20px 24px 16px 24px;background-color:{theme["glance_bg"]};border-bottom:1px solid {theme["border"]};">'
                f'<div style="font-size:12px;font-weight:800;letter-spacing:0.08em;text-transform:uppercase;color:#475569;margin-bottom:10px;">MORNING EXECUTIVE BRIEF</div>'
                f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">{bullets_html}</table></td></tr>'
            )
        else:
            glance_rows = "".join(
                f'<tr><td style="padding:5px 0;vertical-align:top;font-size:13px;line-height:1.5;color:{theme["body_text"]};">'
                f'<span style="display:inline-block;font-size:11px;font-weight:700;color:{cat.badge_text};background-color:{cat.badge_bg};padding:2px 7px;border-radius:4px;margin-right:6px;">{html.escape(cat.label.split()[0])}</span>'
                f'<span style="color:{theme["title_text"]};font-weight:600;">{html.escape(items[0].title)}</span>'
                f' <a href="{html.escape(items[0].link)}" target="_blank" title="Open article" style="display:inline-block;margin-left:4px;color:{cat.accent_color};font-size:12px;text-decoration:none;">&#128279;</a>'
                f"</td></tr>"
                for cat, items in sections
            )
            top_brief_html = (
                f'<tr><td style="padding:20px 24px 16px 24px;background-color:{theme["glance_bg"]};border-bottom:1px solid {theme["border"]};">'
                f'<div style="font-size:12px;font-weight:800;letter-spacing:0.08em;text-transform:uppercase;color:#475569;margin-bottom:10px;">TODAY AT A GLANCE</div>'
                f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">{glance_rows}</table></td></tr>'
            )

    sections_html_parts: list[str] = []
    for cat, items in sections:
        cards_html: list[str] = []
        for idx, item in enumerate(items):
            border_top = f"border-top:1px solid {theme['border']};" if idx > 0 else ""
            summary_text = item.brief_summary if (not used_ai and summary_len == "brief") else item.summary
            watch_badge = (
                f' <span style="display:inline-block;margin-left:5px;padding:1px 6px;border-radius:4px;background-color:#fef3c7;color:#92400e;font-size:11px;font-weight:700;">&#9733; {html.escape(item.watchlist_hits[0])}</span>'
                if item.watchlist_hits
                else ""
            )
            why_block = (
                f'<div style="margin:8px 0;padding:8px 12px;border-left:3px solid {cat.accent_color};background-color:{theme["glance_bg"]};font-size:{max(12, body_px - 1)}px;color:{theme["body_text"]};line-height:1.55;"><strong style="color:{theme["title_text"]};">Why it matters:</strong> {html.escape(item.why_it_matters)}</div>'
                if item.why_it_matters
                else ""
            )
            zh_block = (
                f'<div style="margin:6px 0 8px 0;padding:7px 10px;border-radius:6px;background-color:{theme["glance_bg"]};font-size:{max(12, body_px - 1)}px;color:#475569;line-height:1.55;"><strong style="color:{cat.accent_color};margin-right:4px;">中文重點</strong>{html.escape(item.zh_summary)}</div>'
                if item.zh_summary
                else ""
            )
            vocab_block = ""
            if item.vocab:
                vocab_rows = "".join(
                    f'<div><strong style="color:{theme["title_text"]};">{html.escape(str(v.get("word", "")))}</strong> <em style="color:#64748b;">({html.escape(str(v.get("pos", "")))})</em> — {html.escape(str(v.get("def", "")))}</div>'
                    for v in item.vocab
                )
                vocab_block = (
                    f'<div style="margin:8px 0;padding:8px 12px;border-radius:6px;background-color:{theme["glance_bg"]};border:1px solid {theme["border"]};font-size:12px;color:{theme["body_text"]};line-height:1.55;">'
                    f'<div style="font-weight:700;color:{cat.accent_color};text-transform:uppercase;letter-spacing:0.04em;margin-bottom:4px;">Key Vocabulary</div>{vocab_rows}</div>'
                )

            cards_html.append(
                f'<tr><td style="padding:16px 0;{border_top}">'
                f'<div style="font-size:12px;font-weight:600;color:#6b7280;text-transform:uppercase;margin-bottom:4px;">'
                f'<span style="color:{cat.accent_color};">{html.escape(item.source)}</span> &middot; {html.escape(format_time_ago(item.published, now_utc))}{watch_badge}'
                f"</div>"
                f'<div style="margin:0 0 6px 0;">'
                f'<span style="font-size:{title_px}px;font-weight:700;color:{theme["title_text"]};line-height:1.38;">{html.escape(item.title)}</span>'
                f' <a href="{html.escape(item.link)}" target="_blank" title="Open article" style="display:inline-block;vertical-align:middle;margin-left:4px;padding:1px 6px;border-radius:5px;background-color:{theme["glance_bg"]};border:1px solid {theme["border"]};color:{cat.accent_color};font-size:12px;font-weight:700;text-decoration:none;line-height:1.3;">&#128279;</a>'
                f"</div>"
                f'<div style="font-size:{body_px}px;color:{theme["body_text"]};line-height:1.62;margin:0 0 8px 0;">{html.escape(summary_text)}</div>'
                f"{why_block}{zh_block}{vocab_block}"
                f'<a href="{html.escape(item.link)}" target="_blank" style="font-size:12px;font-weight:600;color:{cat.accent_color};text-decoration:none;">Read full story &rarr;</a>'
                f"</td></tr>"
            )

        sections_html_parts.append(
            f'<tr><td style="padding:24px 24px 6px 24px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">'
            f'<tr><td style="border-bottom:2px solid {cat.accent_color};padding-bottom:8px;">'
            f'<span style="font-size:17px;font-weight:800;color:{theme["title_text"]};">{html.escape(cat.label)}</span>'
            f'<span style="display:block;font-size:12px;color:#6b7280;margin-top:2px;">{html.escape(cat.tagline)}</span>'
            f'</td></tr>{"".join(cards_html)}</table></td></tr>'
        )

    expr_html = ""
    if config.get("learning", {}).get("show_daily_expression") and daily_expr and daily_expr.get("phrase"):
        example_line = f'<br/><strong>Example:</strong> <em>{html.escape(daily_expr["example"])}</em>' if daily_expr.get("example") else ""
        expr_html = (
            f'<tr><td style="padding:18px 24px 22px 24px;">'
            f'<div style="background-color:{theme["glance_bg"]};border:1px solid {theme["border"]};border-radius:10px;padding:14px 16px;">'
            f'<div style="font-size:12px;font-weight:800;letter-spacing:0.08em;text-transform:uppercase;color:#0f766e;margin-bottom:6px;">DAILY NEWSROOM EXPRESSION</div>'
            f'<div style="font-size:15px;font-weight:700;color:{theme["title_text"]};margin-bottom:4px;">&ldquo;{html.escape(daily_expr["phrase"])}&rdquo;</div>'
            f'<div style="font-size:13px;color:{theme["body_text"]};line-height:1.55;"><strong>Meaning:</strong> {html.escape(daily_expr.get("meaning", ""))}{example_line}</div>'
            f"</div></td></tr>"
        )

    footer_cta = (
        f'<div style="margin-bottom:14px;"><a href="{html.escape(settings_url)}" target="_blank" style="display:inline-block;padding:10px 20px;border-radius:8px;background-color:{theme["masthead_bg"]};color:#ffffff;font-size:13px;font-weight:700;text-decoration:none;">&#9881; Customize Topics, Length &amp; Schedule &rarr;</a></div>'
        if settings_url
        else ""
    )

    return f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>The Morning Dispatch — {html.escape(date_display)}</title>
</head>
<body style="margin:0;padding:0;background-color:{theme['outer_bg']};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:{theme['title_text']};">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:{theme['outer_bg']};padding:20px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:640px;background-color:{theme['card_bg']};border-radius:12px;overflow:hidden;border:1px solid {theme['border']};">
          <tr>
            <td style="background-color:{theme['masthead_bg']};padding:24px 24px 22px 24px;color:#ffffff;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td style="font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:{theme['masthead_sub']};">DAILY ENGLISH BRIEFING</td>
                  <td align="right">{top_prefs_btn}</td>
                </tr>
              </table>
              <div style="font-family:Georgia,'Times New Roman',serif;font-size:26px;font-weight:700;line-height:1.2;color:#ffffff;margin:10px 0 8px 0;">The Morning Dispatch</div>
              <div style="font-size:13px;color:{theme['masthead_sub']};">{html.escape(date_display)} &nbsp;&middot;&nbsp; {total_stories} curated stories &nbsp;&middot;&nbsp; ~{est_minutes} min read</div>
            </td>
          </tr>
          {top_brief_html}
          {''.join(sections_html_parts)}
          {expr_html}
          <tr>
            <td style="padding:22px 24px 26px 24px;background-color:{theme['glance_bg']};border-top:1px solid {theme['border']};text-align:center;">
              {footer_cta}
              <div style="font-size:12px;color:#64748b;line-height:1.6;">
                Schedule: {html.escape(describe_schedule(config.get('schedule', {})))} &middot; Generated at {html.escape(now_local.strftime('%H:%M %Z'))} &middot; {'Gemini AI Enhanced' if used_ai else 'Pure RSS Mode'}
              </div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
"""


def build_email_text(
    sections: list[tuple[CategoryConfig, list[NewsItem]]],
    now_local: dt.datetime,
    ai_brief: list[str],
    settings_url: str,
) -> str:
    lines = [
        f"THE MORNING DISPATCH — {now_local.strftime('%A, %B %-d, %Y')}",
        "=" * 60,
        "",
    ]
    if ai_brief:
        lines.append("MORNING EXECUTIVE BRIEF")
        lines.extend(f"* {b}" for b in ai_brief)
        lines.append("")

    for cat, items in sections:
        lines.append(cat.label.upper())
        lines.append("-" * len(cat.label))
        for it in items:
            lines.append(f"{it.title} [{it.source}]")
            lines.append(it.summary)
            if it.why_it_matters:
                lines.append(f"Why it matters: {it.why_it_matters}")
            if it.zh_summary:
                lines.append(f"中文重點: {it.zh_summary}")
            lines.append(it.link)
            lines.append("")

    if settings_url:
        lines.append(f"Manage Preferences: {settings_url}")
    return "\n".join(lines)


def send_email(subject: str, html_body: str, text_body: str) -> None:
    smtp_host = os.getenv("SMTP_HOST", "smtp.gmail.com").strip()
    smtp_port = int(os.getenv("SMTP_PORT", "465").strip())
    smtp_user = os.getenv("SMTP_USER", "").strip()
    smtp_password = os.getenv("SMTP_PASSWORD", "").strip()
    email_to = os.getenv("EMAIL_TO", smtp_user).strip()
    sender_name = os.getenv("SENDER_NAME", "The Morning Dispatch").strip()

    if not smtp_user or not smtp_password:
        raise RuntimeError("Missing SMTP_USER or SMTP_PASSWORD environment variables.")
    if not email_to:
        raise RuntimeError("Missing EMAIL_TO environment variable.")

    recipients = [addr.strip() for addr in email_to.split(",") if addr.strip()]
    msg = MIMEMultipart("alternative")
    msg["Subject"] = subject
    msg["From"] = f"{sender_name} <{smtp_user}>"
    msg["To"] = ", ".join(recipients)
    msg.attach(MIMEText(text_body, "plain", "utf-8"))
    msg.attach(MIMEText(html_body, "html", "utf-8"))

    context = ssl.create_default_context()
    if smtp_port == 465:
        with smtplib.SMTP_SSL(smtp_host, smtp_port, context=context, timeout=30) as server:
            server.login(smtp_user, smtp_password)
            server.sendmail(smtp_user, recipients, msg.as_string())
    else:
        with smtplib.SMTP(smtp_host, smtp_port, timeout=30) as server:
            server.ehlo()
            server.starttls(context=context)
            server.login(smtp_user, smtp_password)
            server.sendmail(smtp_user, recipients, msg.as_string())

    print(f"Sent daily English news digest to {', '.join(recipients)}.")


def main() -> int:
    parser = argparse.ArgumentParser(description="The Morning Dispatch")
    parser.add_argument("--preview", help="Write rendered HTML preview to file")
    parser.add_argument("--send", action="store_true", help="Send email via SMTP")
    parser.add_argument("--check-schedule", action="store_true", help="Only send if current time matches config.json schedule")
    parser.add_argument("--print-date-key", action="store_true", help="Print local YYYY-MM-DD date key and exit")
    args = parser.parse_args()

    config = load_config()
    tz_name = config.get("schedule", {}).get("timezone", "Asia/Taipei") or "Asia/Taipei"
    now_local = dt.datetime.now(ZoneInfo(tz_name))

    if args.print_date_key:
        print(now_local.strftime("%Y-%m-%d"))
        return 0

    if args.check_schedule:
        ok, reason, config = should_send_now(config)
        print(f"[schedule] {reason}")
        if not ok:
            return 0

    settings_url = os.getenv("SETTINGS_URL", "https://lin922830.github.io/daily-english-news/").strip()

    sections = collect_digest(config)
    total = sum(len(items) for _, items in sections)
    if total == 0:
        print("Error: No news items matched current filters/categories.", file=sys.stderr)
        return 1

    ai_brief, daily_expr, used_ai = maybe_enhance_with_ai(sections, config)
    html_body = build_email_html(sections, config, now_local, ai_brief, daily_expr, used_ai, settings_url)
    text_body = build_email_text(sections, now_local, ai_brief, settings_url)
    subject = f"The Morning Dispatch — {now_local.strftime('%b %-d, %Y')} ({total} English Headlines)"

    if args.preview:
        Path(args.preview).write_text(html_body, encoding="utf-8")
        print(f"Wrote HTML preview ({total} stories) to {args.preview}")

    if args.send:
        send_email(subject, html_body, text_body)
        marker_dir = REPO_DIR / ".sent_marker"
        marker_dir.mkdir(exist_ok=True)
        (marker_dir / "sent.txt").write_text(now_local.isoformat(), encoding="utf-8")
        gh_out = os.getenv("GITHUB_OUTPUT", "").strip()
        if gh_out:
            with open(gh_out, "a", encoding="utf-8") as f:
                f.write("sent=true\n")
    elif not args.preview:
        print(text_body)

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
