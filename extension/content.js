const VIDEO_PAGE_PATTERNS = [
  "youtube.com/watch",
  "youtube.com/shorts/",
  "youtu.be/",
  "bilibili.com/video/",
  "b23.tv/",
  "vimeo.com/",
  "x.com/",
  "twitter.com/",
  "twitch.tv/videos/",
  "tiktok.com/",
  "dailymotion.com/video/",
];

function isHttpUrl(url) {
  return typeof url === "string" && /^https?:\/\//i.test(url);
}

function cleanTitle(raw) {
  if (!raw) return "video";
  return raw
    .replace(/_哔哩哔哩_bilibili/gi, "")
    .replace(/\s*-\s*YouTube$/i, "")
    .trim()
    .slice(0, 120);
}

function guessFormat(url, mime) {
  const path = (url || "").split(/[?#]/)[0].toLowerCase();
  const m = (mime || "").toLowerCase();
  if (path.endsWith(".m3u8") || m.includes("mpegurl")) return "HLS";
  if (path.endsWith(".mpd") || m.includes("dash+xml")) return "DASH";
  if (path.endsWith(".webm") || m.includes("webm")) return "WEBM";
  if (path.endsWith(".m4v")) return "M4V";
  if (path.endsWith(".mov")) return "MOV";
  if (path.endsWith(".flv")) return "FLV";
  if (path.endsWith(".mp3") || m.includes("audio/mpeg")) return "MP3";
  if (path.endsWith(".m4a") || m.includes("audio/mp4")) return "M4A";
  return "MP4";
}

function scanPageMedia() {
  const results = [];
  const seen = new Set();
  const pageTitle = cleanTitle(document.title);
  const pageUrl = location.href;

  const push = (item) => {
    if (!item || !isHttpUrl(item.url) || seen.has(item.url)) return;
    seen.add(item.url);
    results.push({
      url: item.url,
      title: item.title || pageTitle,
      filename: item.filename || "",
      format: item.format || guessFormat(item.url, item.mime),
      quality: item.quality || "",
      size: item.size || 0,
      mime: item.mime || "",
      referrer: pageUrl,
      kind: item.kind || "media",
    });
  };

  // 1. Platform page entry (yt-dlp-style extractor supported in desktop engine)
  const lowerUrl = pageUrl.toLowerCase();
  if (VIDEO_PAGE_PATTERNS.some((p) => lowerUrl.includes(p))) {
    push({
      url: pageUrl,
      title: pageTitle,
      filename: `${pageTitle}.mp4`,
      format: "VIDEO",
      kind: "page",
    });
  }

  // 2. HTML5 <video> / <audio> / <source> elements
  const mediaEls = document.querySelectorAll("video, audio");
  for (const el of mediaEls) {
    const isVideo = el.tagName === "VIDEO";
    const quality =
      isVideo && el.videoHeight > 0 ? `${el.videoHeight}p` : "";
    if (isHttpUrl(el.currentSrc)) {
      push({
        url: el.currentSrc,
        title: pageTitle,
        quality,
        format: guessFormat(el.currentSrc, ""),
        kind: isVideo ? "video" : "audio",
      });
    } else if (isHttpUrl(el.src)) {
      push({
        url: el.src,
        title: pageTitle,
        quality,
        format: guessFormat(el.src, ""),
        kind: isVideo ? "video" : "audio",
      });
    }
    for (const src of el.querySelectorAll("source")) {
      if (isHttpUrl(src.src)) {
        push({
          url: src.src,
          title: pageTitle,
          quality,
          mime: src.type || "",
          format: guessFormat(src.src, src.type || ""),
          kind: isVideo ? "video" : "audio",
        });
      }
    }
  }

  // 3. OpenGraph video meta tags
  const ogSelectors = [
    'meta[property="og:video:secure_url"]',
    'meta[property="og:video"]',
    'meta[name="twitter:player:stream"]',
  ];
  for (const sel of ogSelectors) {
    for (const meta of document.querySelectorAll(sel)) {
      const content = meta.getAttribute("content");
      if (isHttpUrl(content)) {
        push({
          url: content,
          title: pageTitle,
          format: guessFormat(content, ""),
          kind: "video",
        });
      }
    }
  }

  // 4. JSON-LD VideoObject contentUrl
  for (const script of document.querySelectorAll(
    'script[type="application/ld+json"]'
  )) {
    try {
      const data = JSON.parse(script.textContent || "");
      const list = Array.isArray(data) ? data : [data];
      for (const obj of list) {
        if (obj && isHttpUrl(obj.contentUrl)) {
          push({
            url: obj.contentUrl,
            title: cleanTitle(obj.name || pageTitle),
            format: guessFormat(obj.contentUrl, obj.encodingFormat || ""),
            kind: "video",
          });
        }
      }
    } catch {
      // ignore invalid JSON-LD
    }
  }

  // 5. Embedded player manifests in inline scripts (Bilibili __playinfo__, HLS/MP4 URLs)
  for (const script of document.querySelectorAll("script:not([src])")) {
    const text = script.textContent || "";
    if (!text || text.length > 500_000) continue;

    const biliIdx = text.indexOf("window.__playinfo__=");
    if (biliIdx >= 0) {
      try {
        const jsonText = text
          .slice(biliIdx + "window.__playinfo__=".length)
          .trim()
          .replace(/;$/, "");
        const info = JSON.parse(jsonText);
        const durl = info?.data?.durl;
        if (Array.isArray(durl) && isHttpUrl(durl[0]?.url)) {
          push({
            url: durl[0].url,
            title: pageTitle,
            filename: `${pageTitle}.mp4`,
            format: "MP4",
            size: Number(durl[0].size || 0),
            kind: "video",
          });
        }
        const dashVideos = info?.data?.dash?.video;
        if (Array.isArray(dashVideos) && dashVideos.length > 0) {
          const top = dashVideos[0];
          const url = top.baseUrl || top.base_url;
          if (isHttpUrl(url)) {
            push({
              url,
              title: pageTitle,
              filename: `${pageTitle}.mp4`,
              format: "MP4",
              quality: top.height ? `${top.height}p` : "",
              kind: "video",
            });
          }
        }
      } catch {
        // ignore parse errors
      }
    }

    const m3u8Matches = text.match(/https?:\/\/[^\s"'<>\\]+\.m3u8[^\s"'<>\\]*/gi);
    if (m3u8Matches) {
      for (const raw of m3u8Matches.slice(0, 6)) {
        const url = raw.replace(/\\\//g, "/").replace(/\\u0026/g, "&");
        push({ url, title: pageTitle, format: "HLS", kind: "hls" });
      }
    }
  }

  return results;
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === "scanPageMedia") {
    try {
      sendResponse({ items: scanPageMedia() });
    } catch {
      sendResponse({ items: [] });
    }
    return true;
  }
  return false;
});
