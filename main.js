// PPnix 站源模块 · 1.0.0
const siteBaseUrl = "https://www.ppnix.com";
const userAgent =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36";
const requestTimeoutMs = 20 * 1000;
const responseLimit = 8 * 1024 * 1024;
const channelName = "PPnix";

function text(value) {
  if (value === null || value === undefined) {
    return "";
  }
  return String(value).trim();
}

function htmlUnescape(value) {
  return String(value)
    .replace(/&#x([0-9a-f]+);/gi, function (entity, code) {
      const number = parseInt(code, 16);
      return number > 0 && number <= 0x10ffff ? String.fromCodePoint(number) : entity;
    })
    .replace(/&#(\d+);/g, function (entity, code) {
      const number = parseInt(code, 10);
      return number > 0 && number <= 0x10ffff ? String.fromCodePoint(number) : entity;
    })
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'");
}

function stripTags(value) {
  return htmlUnescape(String(value === null || value === undefined ? "" : value).replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function abs(value) {
  const raw = text(value).replace(/&amp;/gi, "&");
  if (!raw) return "";
  if (raw.indexOf("//") === 0) return "https:" + raw;
  if (/^https?:\/\//i.test(raw)) return raw;
  if (raw.charAt(0) === "/") return siteBaseUrl + raw;
  try {
    return host.resolveUrl(siteBaseUrl + "/", raw);
  } catch (error) {
    return siteBaseUrl + "/" + raw;
  }
}

function fetchPage(path) {
  const url = siteBaseUrl + path;
  const response = host.fetch({
    url: url,
    method: "GET",
    headers: {
      "User-Agent": userAgent,
      Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
      "Cache-Control": "no-cache",
      Referer: siteBaseUrl + "/",
    },
    timeoutMs: requestTimeoutMs,
    followRedirects: true,
    anyStatus: true,
    limit: responseLimit,
  });
  if (!response || response.status !== 200) {
    const status = response ? response.status : "无响应";
    throw new Error("PPnix 页面请求失败（HTTP " + status + "）");
  }
  const body = text(response.body);
  if (!body) {
    throw new Error("PPnix 页面内容为空");
  }
  return body;
}

function normalizePath(value) {
  let result = text(value).replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  result = result.replace(/^cn\//i, "");
  if (!/\.html$/i.test(result)) result += ".html";
  return result;
}

function totalPages(html) {
  const re = /---(\d+)-\.html/gi;
  let max = -1;
  let match;
  while ((match = re.exec(String(html || ""))) !== null) {
    const value = parseInt(match[1], 10);
    if (value > max) max = value;
  }
  return max >= 0 ? max + 1 : 1;
}

function parseList(html) {
  const out = [];
  const seen = {};
  const re = /<li[^>]*>([\s\S]*?)<\/li>/gi;
  let match;
  while ((match = re.exec(String(html || ""))) !== null) {
    const segment = match[1];
    const hrefMatch = segment.match(/href=["']\/cn\/(movie|tv)\/(\d+)\.html/i);
    if (!hrefMatch) continue;
    const path = hrefMatch[1] + "/" + hrefMatch[2] + ".html";
    if (seen[path]) continue;
    let title = "";
    let titleMatch = segment.match(/<h2[^>]*>[\s\S]{0,300}?<a[^>]*>([\s\S]{1,400}?)<\/a>/i);
    if (!titleMatch) titleMatch = segment.match(/title=["']([^"']+)["']/i);
    if (titleMatch) title = stripTags(titleMatch[1]);
    if (!title) continue;
    let cover = "";
    const imageMatch = segment.match(/<img[^>]*>/i);
    if (imageMatch) {
      const sourceMatch = imageMatch[0].match(/(?:data-original|data-src|src)=["']([^"']+)["']/i);
      if (sourceMatch) cover = abs(sourceMatch[1]);
    }
    let year = "";
    const yearMatch = segment.match(/class="countrie"[\s\S]{0,160}?<span[^>]*>([^<]{1,24})<\/span>/i);
    if (yearMatch) year = stripTags(yearMatch[1]);
    seen[path] = true;
    out.push({
      id: host.dramaId(path),
      source: host.source,
      sourceId: path,
      title: title,
      name: title,
      cover: cover,
      coverUrl: cover,
      channelName: channelName,
      remark: year,
      onlineDate: year,
      totalEpisode: 0,
      episodeCount: 0,
    });
  }
  return out;
}

function parseInfo(html) {
  const idMatch = String(html || "").match(/infoid\s*=\s*(\d+)/i);
  if (!idMatch) {
    throw new Error("PPnix 页面缺少影片 ID");
  }
  const blockMatch = String(html).match(/m3u8\s*=\s*\[([\s\S]*?)\]/i);
  const params = [];
  if (blockMatch) {
    const re = /["']([^"']+)["']/g;
    let match;
    while ((match = re.exec(blockMatch[1])) !== null) {
      const value = text(match[1]);
      if (value && params.indexOf(value) < 0) params.push(value);
    }
  }
  if (params.length === 0) {
    throw new Error("PPnix 页面未返回播放线路");
  }
  return { id: idMatch[1], params: params };
}

function parseDetail(html, path) {
  const info = parseInfo(html);
  let title = "";
  const titleMatch = String(html).match(/<h1[^>]*>([\s\S]{1,500}?)<\/h1>/i);
  if (titleMatch) title = stripTags(titleMatch[1]);
  if (!title) title = path.split("/").pop().replace(/\.html$/i, "");

  let cover = "";
  const tags = String(html).match(/<img[^>]*>/gi) || [];
  for (let i = 0; i < tags.length; i++) {
    const sourceMatch = tags[i].match(/(?:data-original|data-src|src)=["']([^"']+)["']/i);
    if (!sourceMatch) continue;
    const candidate = abs(sourceMatch[1]);
    if (!/^https?:\/\//i.test(candidate)) continue;
    if (candidate.indexOf("/r/logo.png") >= 0) continue;
    cover = candidate;
    break;
  }

  let desc = "";
  const descriptionMatch = String(html).match(
    /<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i
  );
  if (descriptionMatch) desc = stripTags(descriptionMatch[1]);
  if (!desc) {
    const introMatch = String(html).match(/简介[\s\S]{0,120}?<span[^>]*>([\s\S]{1,1000}?)<\/span>/i);
    if (introMatch) desc = stripTags(introMatch[1]);
  }

  const chapters = [];
  for (let i = 0; i < info.params.length; i++) {
    const param = info.params[i];
    let chapterTitle = param;
    if (info.params.length === 1) {
      chapterTitle = "正片";
    } else if (/^\d+$/.test(param)) {
      chapterTitle = "第" + Number(param) + "集";
    }
    chapters.push({
      id: host.chapterId(path, param),
      source: host.source,
      title: chapterTitle,
      name: chapterTitle,
      videoUrl: path + "|" + param,
      currentEpisode: i + 1,
      pageUrl: siteBaseUrl + "/cn/" + path,
      referer: siteBaseUrl + "/cn/" + path,
    });
  }

  const drama = {
    id: host.dramaId(path),
    source: host.source,
    sourceId: path,
    title: title,
    name: title,
    cover: cover,
    coverUrl: cover,
    desc: desc,
    intro: desc,
    channelName: channelName,
    categoryName: path.indexOf("tv/") === 0 ? "电视剧" : "电影",
    totalEpisode: chapters.length,
    episodeCount: chapters.length,
  };
  return { drama: drama, chapters: chapters, info: info };
}

function categories(force) {
  const items = [
    { id: "movie", name: "电影" },
    { id: "tv", name: "电视剧" },
  ];
  return items;
}

function catalogPage(page, category) {
  page = Math.max(1, Math.floor(Number(page) || 1));
  let type = text(category);
  if (type === "" || type === "home" || type === "all") type = "movie";
  if (type !== "movie" && type !== "tv") {
    throw new Error("PPnix 分类无效");
  }
  let path = "/cn/" + type + "/";
  if (page > 1) {
    path = "/cn/" + type + "/---" + (page - 1) + "-.html";
  }
  const html = fetchPage(path);
  const items = parseList(html);
  const pages = totalPages(html);
  return { items: items, hasMore: page < pages, page: page, totalPage: pages };
}

function search(page, query) {
  page = Math.max(1, Math.floor(Number(page) || 1));
  const keyword = text(query);
  if (!keyword) {
    return { items: [], hasMore: false, page: 1 };
  }
  if (keyword.length > 80) {
    throw new Error("请输入 1 至 80 个字符的搜索词");
  }
  const path = "/cn/search/" + encodeURIComponent(keyword).replace(/%20/g, "+") + "--.html";
  const html = fetchPage(path);
  const items = parseList(html);
  return { items: items, hasMore: false, page: 1 };
}

function detail(sourceId) {
  const path = normalizePath(sourceId);
  if (!/^(movie|tv)\/\d+\.html$/.test(path)) {
    throw new Error("PPnix 影片 ID 无效");
  }
  const html = fetchPage("/cn/" + path);
  const result = parseDetail(html, path);
  return { drama: result.drama, chapters: result.chapters };
}

function resolveMedia(task) {
  const chapter = task && task.chapter ? task.chapter : {};
  const drama = task && task.drama ? task.drama : {};
  const raw = text(chapter.videoUrl);
  let path = normalizePath(drama.sourceId);
  let param = "";
  const bar = raw.indexOf("|");
  if (bar > 0) {
    path = normalizePath(raw.slice(0, bar));
    param = text(raw.slice(bar + 1));
  } else if (raw) {
    param = raw;
  }
  if (!/^(movie|tv)\/\d+\.html$/.test(path)) {
    throw new Error("PPnix 播放信息无效，请返回详情页重试");
  }
  const pageUrl = siteBaseUrl + "/cn/" + path;
  const html = fetchPage("/cn/" + path);
  const info = parseInfo(html);
  if (!param || info.params.indexOf(param) < 0) {
    param = info.params[0];
  }
  const address = siteBaseUrl + "/info/m3u8/" + info.id + "/" + encodeURIComponent(param) + ".m3u8";
  return host.prepareWebMedia({ url: address, referer: pageUrl }, channelName);
}

module.exports = {
  validCategory: function (category) {
    const value = text(category);
    return value === "" || value === "home" || value === "all" || value === "movie" || value === "tv";
  },
  categories: categories,
  catalogPage: catalogPage,
  search: search,
  detail: detail,
  resolveMedia: resolveMedia,
};
