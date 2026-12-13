// ==UserScript==
// @name         [X媒体下载] 帖子 / 评论 一键下载
// @namespace    http://tampermonkey.net/
// @version      1.2.1
// @description  在每条 X 帖子与评论右上角（收藏星标旁）加一个下载按钮：点帖子只下该帖自己的图片/视频，点某条评论只下那条评论自己的媒体；下载过的按钮自动变成 ✓，记录存在油猴存储里，可导出/恢复
// @author       You
// @match        https://x.com/*
// @match        https://twitter.com/*
// @run-at       document-idle
// @noframes
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_deleteValue
// @grant        GM_registerMenuCommand
// ==/UserScript==

(function () {
  'use strict';

  // ==================================================================
  // 0. 只在 X / Twitter 普通网页运行
  // ==================================================================
  const HOSTS = ['x.com', 'www.x.com', 'mobile.x.com', 'twitter.com', 'www.twitter.com', 'mobile.twitter.com'];
  if (HOSTS.indexOf(location.hostname) === -1) {
    return;
  }
  if (location.protocol !== 'https:' && location.protocol !== 'http:') {
    return;
  }

  // ==================================================================
  // 1. 选择器与配置（选择器与 [X收藏] 同一套，X 改版时只改这里）
  // ------------------------------------------------------------------
  // 2026-11 新版 X 删掉了大部分 data-testid，time[datetime] 也不稳，
  // 所以这里同时保留旧标记与语义属性，能命中的优先用旧标记。
  // ==================================================================
  const SEL = {
    article: 'article',
    photo: '[data-testid="tweetPhoto"] img, img[src*="pbs.twimg.com/media"]',
    video: '[data-testid="videoPlayer"], [data-testid="videoComponent"], video',
    time: 'time[datetime]',
    timeLink: 'a[href*="/status/"]',
    embedded: '[data-slot="embedded-tweet-frame"]',
    articleView: '[data-testid="twitterArticleReadView"]'
  };

  const CONFIG = {
    SWEEP_MS: 1500,
    DEBOUNCE_MS: 300,
    DOWNLOAD_GAP_MS: 400,
    BTN_CLASS: 'xmd-dl',
    STYLE_ID: 'xmd-style',
    TOAST_ID: 'xmd-toast-host',
    // 记录用的存储键（油猴存储 + 页面 localStorage 双写，同一个键名便于互相对齐）
    RECORD_KEY: 'xmd_records_v1'
  };

  // ==================================================================
  // 2. 小工具
  // ==================================================================
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  function dedupe(list) {
    const seen = new Set();
    return list.filter(m => {
      if (!m || !m.url || seen.has(m.url)) {
        return false;
      }
      seen.add(m.url);
      return true;
    });
  }

  /** 图片统一取原图：把 name=small/medium/large 换成 name=orig */
  function origUrl(url) {
    return String(url || '').replace(/([?&])name=[^&]*/g, (m, p1) => p1 + 'name=orig');
  }

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  /** 时间戳 → 2026-11-29 13:20（只用于界面提示，不进文件名） */
  function fmtTime(input) {
    const d = input instanceof Date ? input : new Date(input);
    if (isNaN(d.getTime())) {
      return '';
    }
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) +
      ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function stamp(prefix) {
    const d = new Date();
    return prefix + '-' + d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) +
      '_' + pad2(d.getHours()) + pad2(d.getMinutes());
  }

  function extOf(media) {
    if (!media) {
      return 'jpg';
    }
    if (media.type === 'video' || media.type === 'gif') {
      return 'mp4';
    }
    try {
      const u = new URL(media.url);
      const fmt = u.searchParams.get('format');
      if (fmt) {
        return fmt;
      }
      const m = u.pathname.match(/\.([a-z0-9]+)$/i);
      if (m) {
        return m[1];
      }
    } catch (error) {
      /* 忽略非法 URL */
    }
    return 'jpg';
  }

  /**
   * 这个元素是否属于「这条帖子自身」。
   * 引用帖会嵌一层 <article>，新版还有 [data-slot="embedded-tweet-frame"]，
   * 两者里面的图片/视频都算别人的，必须排除。
   */
  function isOwn(el, article) {
    if (!el || !article) {
      return false;
    }
    const nearest = el.closest ? el.closest('article') : null;
    if (nearest && nearest !== article) {
      return false;
    }
    if (el.closest && el.closest(SEL.embedded)) {
      return false;
    }
    return true;
  }

  /** 当前页可见的帖子元素（排除长文章里内嵌的帖子、引用块里内嵌的帖子） */
  function visibleArticles() {
    return Array.from(document.querySelectorAll(SEL.article))
      .filter(a => !a.closest(SEL.articleView))
      .filter(a => !a.closest(SEL.embedded));
  }

  /** 取 article 的直接子节点里指定 class 的元素（避免命中引用帖里的同类按钮） */
  function childButton(article) {
    if (!article || !article.children) {
      return null;
    }
    for (let i = 0; i < article.children.length; i++) {
      const c = article.children[i];
      if (c.classList && c.classList.contains(CONFIG.BTN_CLASS)) {
        return c;
      }
    }
    return null;
  }

  // ==================================================================
  // 3. 帖子身份：ID / 作者 / 类型
  // ==================================================================
  const TIME_TEXT_RE = /^(\d+\s*(秒|分|小时|天|周|个月|月|年)|刚刚|\d+月\d+日|\d{4}年)/;

  function looksLikeTime(text) {
    return TIME_TEXT_RE.test(String(text || '').trim());
  }

  /** 当前页面地址里的主帖 ID（详情页才有） */
  function pageStatusId() {
    const m = String(location.pathname || '').match(/\/status\/(\d+)/);
    return m ? m[1] : '';
  }

  /** 详情页里除主帖外都是评论；时间线 / 列表页上看到的每条都算帖子 */
  function kindOf(id) {
    const pid = pageStatusId();
    if (!pid) {
      return 'post';
    }
    return id === pid ? 'post' : 'reply';
  }

  /** 从一条帖子的 DOM 里取它自己的 status 链接（不是引用帖的） */
  function statusInfo(article) {
    const links = Array.from(article.querySelectorAll(SEL.timeLink)).filter(a => isOwn(a, article));
    let link = links.find(a => a.querySelector('time'));
    if (!link) {
      link = links.find(a => looksLikeTime(a.textContent));
    }
    if (!link) {
      link = links[0];
    }

    let id = '';
    let handle = '';
    if (link) {
      const href = link.getAttribute('href') || '';
      const m = href.match(/\/([^/]+)\/status\/(\d+)/);
      if (m) {
        handle = m[1];
        id = m[2];
      }
    }
    return { id: id, handle: handle };
  }

  // ==================================================================
  // 4. 从 DOM 取媒体（不联网的主路径）
  // ==================================================================
  function domMedia(article) {
    const photos = [];
    article.querySelectorAll(SEL.photo).forEach(img => {
      if (!isOwn(img, article)) {
        return;
      }
      const src = img.getAttribute('src') || img.currentSrc || '';
      // 头像等 profile_images 不算帖子媒体
      if (!src || !/pbs\.twimg\.com\/media\//.test(src)) {
        return;
      }
      photos.push({ type: 'photo', url: origUrl(src) });
    });

    const videos = [];
    let hasVideo = false;
    article.querySelectorAll('video').forEach(v => {
      if (!isOwn(v, article)) {
        return;
      }
      hasVideo = true;
      const cands = [v.currentSrc, v.src, v.getAttribute('src')];
      v.querySelectorAll('source').forEach(s => cands.push(s.src, s.getAttribute('src')));
      // blob: / 空 说明播放器还没挂上直链，交给 GraphQL 补
      const hit = cands.find(u => u && /^https?:\/\//i.test(u));
      if (hit) {
        videos.push({ type: 'video', url: hit });
      }
    });

    return { photos: dedupe(photos), videos: dedupe(videos), hasVideo: hasVideo };
  }

  // ==================================================================
  // 5. 页面自带 GraphQL：拿「这一条帖子」的完整媒体（含视频各清晰度）
  // ------------------------------------------------------------------
  // 逻辑与同项目 ppll-tampermonkey/x-bookmark.js 的实测实现一致：
  //   - queryId 运行时从 client-web JS 包里自动发现，写死值只作兜底
  //   - 走页面登录态（credentials: include + ct0），不额外要权限
  //   - 失败时静默退回 DOM 结果
  // ==================================================================
  const TweetAPI = {
    BEARER: 'AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA',
    QUERY_IDS: ['U8lc5aomF5krJzZ9vJ9wxg', '2ICDjqPd81tulZcYrtpTuQ'],
    FIELD_TOGGLES: {
      withArticleRichContentState: true,
      withArticlePlainText: false,
      withArticleSummaryText: true,
      withArticleVoiceOver: true,
      withPayments: false
    },
    FEATURES: {
      articles_preview_enabled: true,
      c9s_tweet_anatomy_moderator_badge_enabled: true,
      communities_web_enable_tweet_community_results_fetch: false,
      creator_subscriptions_quote_tweet_preview_enabled: false,
      creator_subscriptions_tweet_preview_api_enabled: false,
      freedom_of_speech_not_reach_fetch_enabled: true,
      graphql_is_translatable_rweb_tweet_is_translatable_enabled: true,
      longform_notetweets_consumption_enabled: true,
      longform_notetweets_inline_media_enabled: true,
      longform_notetweets_rich_text_read_enabled: true,
      premium_content_api_read_enabled: false,
      profile_label_improvements_pcf_label_in_post_enabled: true,
      responsive_web_edit_tweet_api_enabled: false,
      responsive_web_enhance_cards_enabled: false,
      responsive_web_graphql_exclude_directive_enabled: false,
      responsive_web_graphql_skip_user_profile_image_extensions_enabled: false,
      responsive_web_graphql_timeline_navigation_enabled: false,
      responsive_web_grok_analysis_button_from_backend: false,
      responsive_web_grok_analyze_button_fetch_trends_enabled: false,
      responsive_web_grok_analyze_post_followups_enabled: false,
      responsive_web_grok_image_annotation_enabled: false,
      responsive_web_grok_share_attachment_enabled: false,
      responsive_web_grok_show_grok_translated_post: false,
      responsive_web_jetfuel_frame: false,
      responsive_web_media_download_video_enabled: false,
      responsive_web_twitter_article_tweet_consumption_enabled: true,
      rweb_tipjar_consumption_enabled: true,
      rweb_video_screen_enabled: false,
      standardized_nudges_misinfo: true,
      tweet_awards_web_tipping_enabled: false,
      tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled: true,
      tweetypie_unmention_optimization_enabled: false,
      verified_phone_label_enabled: false,
      view_counts_everywhere_api_enabled: true
    },
    _failUntil: 0,
    _qidCache: null,
    _qidAt: 0,

    /** 自动发现 TweetResultByRestId 的当前 queryId（X 会不定期换） */
    async resolveQueryIds() {
      if (this._qidCache && Date.now() - this._qidAt < 30 * 60 * 1000) {
        return this._qidCache;
      }
      const found = [];
      const scripts = Array.from(document.querySelectorAll('script[src]'))
        .map(s => s.src)
        .filter(u => /\/responsive-web\/client-web\/.*\.js(\?|$)/.test(u));
      for (let i = 0; i < scripts.length && found.length === 0; i++) {
        try {
          const text = await (await fetch(scripts[i])).text();
          const m = text.match(/queryId:"([^"]+)",operationName:"TweetResultByRestId"/);
          if (m) {
            found.push(m[1]);
          }
        } catch (error) {
          /* 单个包失败不影响其它包 */
        }
      }
      this.QUERY_IDS.forEach(id => {
        if (found.indexOf(id) === -1) {
          found.push(id);
        }
      });
      this._qidCache = found;
      this._qidAt = Date.now();
      return found;
    },

    cookie(name) {
      try {
        const m = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
        return m ? decodeURIComponent(m[1]) : '';
      } catch (error) {
        return '';
      }
    },

    async fetch(id) {
      if (!id || Date.now() < this._failUntil) {
        return null;
      }
      const ct0 = this.cookie('ct0');
      if (!ct0) {
        return null; // 未登录：直接用 DOM 结果
      }
      const variables = {
        tweetId: id,
        with_rux_injections: false,
        includePromotedContent: true,
        withCommunity: true,
        withVoice: true,
        withBirdwatchNotes: true,
        withV2Timeline: true
      };
      const ids = await this.resolveQueryIds();
      for (let i = 0; i < ids.length; i++) {
        const qid = ids[i];
        try {
          const url = 'https://' + location.hostname + '/i/api/graphql/' + qid + '/TweetResultByRestId' +
            '?variables=' + encodeURIComponent(JSON.stringify(variables)) +
            '&features=' + encodeURIComponent(JSON.stringify(this.FEATURES)) +
            '&fieldToggles=' + encodeURIComponent(JSON.stringify(this.FIELD_TOGGLES));
          const res = await fetch(url, {
            credentials: 'include',
            headers: {
              authorization: 'Bearer ' + this.BEARER,
              'x-csrf-token': ct0,
              'x-twitter-active-user': 'yes',
              'x-twitter-client-language': 'en'
            }
          });
          if (!res || !res.ok) {
            continue;
          }
          const json = await res.json();
          const result = json && json.data && json.data.tweetResult && json.data.tweetResult.result;
          if (!result) {
            continue;
          }
          if (i > 0 && this._qidCache) {
            this._qidCache.splice(i, 1);
            this._qidCache.unshift(qid);
          }
          return result.tweet || result;
        } catch (error) {
          console.warn('[X媒体下载] GraphQL 请求失败', error);
        }
      }
      // 失败后 5 分钟内不再重试，避免每条帖子都撞一次墙
      this._failUntil = Date.now() + 5 * 60 * 1000;
      return null;
    },

    /** 接口 media[] → 统一下载条目；视频取最高码率 mp4 */
    mapMedia(list) {
      const out = [];
      (list || []).forEach(m => {
        if (!m || !m.media_url_https) {
          return;
        }
        const rawType = m.type || 'photo';
        const type = rawType === 'animated_gif' ? 'gif' : (rawType === 'video' ? 'video' : 'photo');
        let best = '';
        if (type !== 'photo' && m.video_info && m.video_info.variants) {
          const mp4 = m.video_info.variants
            .filter(v => v && v.content_type === 'video/mp4' && v.url)
            .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
          best = mp4.length ? mp4[0].url : '';
        }
        out.push({
          type: type,
          url: type === 'photo' ? origUrl(m.media_url_https) : best
        });
      });
      return out;
    }
  };

  // ==================================================================
  // 6. 解析一条帖子 / 一条评论的媒体
  // ------------------------------------------------------------------
  // 原则：只解析传进来的这一个 <article>，绝不向它的父级或兄弟取素材，
  // 因此「帖子按钮只下帖子、评论按钮只下评论」天然成立。
  // ==================================================================
  async function resolve(article) {
    const info = statusInfo(article);
    const dom = domMedia(article);
    let media = dedupe([...dom.photos, ...dom.videos]);

    // 有视频、或 DOM 没抓到任何媒体时，用 GraphQL 补一份权威数据
    if (info.id && (dom.hasVideo || !media.length)) {
      try {
        const raw = await TweetAPI.fetch(info.id);
        if (raw) {
          const legacy = raw.legacy || {};
          const list = (legacy.extended_entities && legacy.extended_entities.media) ||
            (legacy.entities && legacy.entities.media) || [];
          const apiMedia = TweetAPI.mapMedia(list).filter(m => m && m.url);
          if (apiMedia.length) {
            media = dedupe([...apiMedia, ...media]);
          }
          const user = raw.core && raw.core.user_results && raw.core.user_results.result;
          const legacyUser = user && (user.legacy || user.core);
          if (legacyUser && legacyUser.screen_name) {
            info.handle = legacyUser.screen_name;
          }
        }
      } catch (error) {
        console.warn('[X媒体下载] 接口补全失败，使用页面数据', error);
      }
    }
    return { media: media, info: info };
  }

  // ==================================================================
  // 7. 下载记录：存在油猴存储里（同时往页面 localStorage 写一份）
  // ------------------------------------------------------------------
  // 为什么主存选油猴存储：
  //   - 站点的 localStorage / IndexedDB 会被「清除浏览数据」顺手清掉，
  //     也会随退出登录、清站点存储消失；
  //   - 油猴的 GM_setValue 落在扩展自己的 leveldb 里，不属于任何网站域，
  //     清 Cookie / 清站点数据都不碰它。
  // 为什么还要写 localStorage：
  //   - 油猴存储的风险是「重装 / 删除油猴」「换浏览器配置」。这时站点那份
  //     虽然更脆，但常常还在，两边取并集就能互相兜底。
  //   - 两份都写、读取时并集合并，任何一边被清，另一边都能把记录找回来。
  // 另外提供「导出 JSON / 从 JSON 恢复」菜单，可以手动备份到磁盘。
  //
  // 记录结构（按推文 ID 存，帖子与评论共用）：
  //   { "2126647291960545664": { tweetId, handle, kind: 'post'|'reply',
  //                              files: [{name, bytes}], savedAt, source } }
  // ==================================================================
  const Records = {
    _cache: null,

    gmOk() {
      return typeof GM_getValue === 'function' && typeof GM_setValue === 'function';
    },

    _parse(raw) {
      if (!raw) {
        return {};
      }
      try {
        const obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
        if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
          return {};
        }
        return obj;
      } catch (error) {
        return {};
      }
    },

    _readGM() {
      if (!this.gmOk()) {
        return {};
      }
      try {
        return this._parse(GM_getValue(CONFIG.RECORD_KEY, ''));
      } catch (error) {
        console.warn('[X媒体下载] 读取油猴存储失败', error);
        return {};
      }
    },

    _readLS() {
      try {
        return this._parse(localStorage.getItem(CONFIG.RECORD_KEY));
      } catch (error) {
        return {};
      }
    },

    /** 两侧取并集：同名文件合并，任一份被清掉另一份还能捞回来 */
    all() {
      if (this._cache) {
        return this._cache;
      }
      const merged = {};
      const absorb = src => {
        Object.keys(src).forEach(id => {
          const rec = src[id];
          if (!rec || typeof rec !== 'object') {
            return;
          }
          const prev = merged[id];
          if (!prev) {
            merged[id] = rec;
            return;
          }
          const files = new Map();
          (prev.files || []).forEach(f => {
            if (f && f.name) {
              files.set(String(f.name), f);
            }
          });
          (rec.files || []).forEach(f => {
            if (f && f.name) {
              files.set(String(f.name), f);
            }
          });
          merged[id] = Object.assign({}, prev, rec, { files: Array.from(files.values()) });
        });
      };
      absorb(this._readGM());
      absorb(this._readLS());
      this._cache = merged;
      return merged;
    },

    has(id) {
      return !!id && !!this.all()[id];
    },

    get(id) {
      return this.all()[id] || null;
    },

    count() {
      return Object.keys(this.all()).length;
    },

    /** 写入一条（同 ID 覆盖元信息、文件名取并集），立即落两边 */
    put(rec) {
      if (!rec || !rec.tweetId) {
        return null;
      }
      const all = this.all();
      const id = String(rec.tweetId).trim();
      // 只收真实推文 ID：脏 ID 写进去会变成无法核对、无法匹配页面的假记录
      if (!/^\d{6,25}$/.test(id)) {
        console.warn('[X媒体下载] 拒绝写入非法推文 ID:', rec.tweetId);
        return null;
      }
      const prev = all[id];
      const files = new Map();
      (prev && prev.files || []).forEach(f => {
        if (f && f.name) {
          files.set(String(f.name), f);
        }
      });
      (rec.files || []).forEach(f => {
        if (f && f.name) {
          files.set(String(f.name), f);
        }
      });
      all[id] = Object.assign({}, prev, rec, { tweetId: id, files: Array.from(files.values()) });
      this.flush();
      return all[id];
    },

    /** 把当前缓存写回两份存储；任一份失败都不影响另一份 */
    flush() {
      let text;
      try {
        text = JSON.stringify(this._cache || {});
      } catch (error) {
        return;
      }
      if (this.gmOk()) {
        try {
          GM_setValue(CONFIG.RECORD_KEY, text);
        } catch (error) {
          console.warn('[X媒体下载] 写入油猴存储失败，已只写页面存储', error);
        }
      }
      try {
        localStorage.setItem(CONFIG.RECORD_KEY, text);
      } catch (error) {
        // 配额满 / 隐私模式：油猴那份仍在，不影响主流程
      }
    },

    clear() {
      this._cache = {};
      if (this.gmOk()) {
        try {
          if (typeof GM_deleteValue === 'function') {
            GM_deleteValue(CONFIG.RECORD_KEY);
          } else {
            GM_setValue(CONFIG.RECORD_KEY, '{}');
          }
        } catch (error) {
          /* 忽略 */
        }
      }
      try {
        localStorage.removeItem(CONFIG.RECORD_KEY);
      } catch (error) {
        /* 忽略 */
      }
    },

    toJSON() {
      return JSON.stringify(this.all(), null, 2);
    },

    /** 从导出的 JSON 恢复，返回导入条数（同 ID 与现有记录合并，files 取并集） */
    importFrom(text) {
      const obj = this._parse(text);
      const ids = Object.keys(obj);
      if (!ids.length) {
        return 0;
      }
      const all = this.all();
      let n = 0;
      ids.forEach(key => {
        const rec = obj[key];
        if (!rec || typeof rec !== 'object') {
          return;
        }
        const tweetId = String(rec.tweetId || key).trim();
        if (!/^\d{6,25}$/.test(tweetId)) {
          return;
        }
        const prev = all[tweetId];
        const files = new Map();
        (prev && prev.files || []).forEach(f => f && f.name && files.set(String(f.name), f));
        (rec.files || []).forEach(f => f && f.name && files.set(String(f.name), f));
        all[tweetId] = Object.assign({}, prev, rec, { tweetId: tweetId, files: Array.from(files.values()) });
        n += 1;
      });
      if (n) {
        this.flush();
      }
      return n;
    }
  };

  // ==================================================================
  // 7.5 外部写入桥：DSH 插件把下载记录推进来
  // ------------------------------------------------------------------
  // 插件（dsh-x-media-download）下载完会把记录 postMessage 进来，这里走
  // Records.importFrom()：合并后 flush()，同时写 localStorage 与油猴存储。
  // 这样即便用户清站点数据、换 Chrome 版本，记录仍在油猴扩展里。
  // ==================================================================
  window.addEventListener('message', (event) => {
    // 只认同源页面发来的消息：别的来源（或页面里的第三方脚本）不能伪造「已下载」
    if (event.origin !== location.origin) {
      return;
    }
    const data = event.data;
    if (!data || data.source !== 'dsh-x-media-download' || data.type !== 'merge-records') {
      return;
    }
    const incoming = data.records;
    if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
      return;
    }
    const ids = Object.keys(incoming);
    if (ids.length === 0 || ids.length > 5000) {
      return;
    }
    // 只收记录表认识的字段，别让外部塞进任意形状
    const clean = {};
    ids.forEach(id => {
      if (!/^\d{6,25}$/.test(id)) {
        return;
      }
      const rec = incoming[id];
      if (!rec || typeof rec !== 'object') {
        return;
      }
      const files = (Array.isArray(rec.files) ? rec.files : [])
        .filter(f => f && typeof f.name === 'string' && f.name.length > 0)
        .slice(0, 40)
        .map(f => ({ name: f.name, bytes: Number(f.bytes) || 0 }));
      clean[id] = {
        tweetId: id,
        handle: String(rec.handle || ''),
        kind: 'post',
        files,
        savedAt: typeof rec.savedAt === 'string' ? rec.savedAt : null,
        source: 'browser',
      };
    });
    if (Object.keys(clean).length === 0) {
      return;
    }
    try {
      const count = Records.importFrom(JSON.stringify(clean));
      if (count > 0) {
        Toast.show('已接收 ' + count + ' 条下载记录（来自 DSH 插件）');
      }
      window.postMessage({ source: 'xmd-bridge', type: 'merge-records:ack', count: count }, location.origin);
    } catch (error) {
      console.warn('[X媒体下载] 接收外部记录失败', error);
    }
  });

  // ==================================================================
  // 8. 下载
  // ==================================================================
  function fileName(info, media, index) {
    const handle = info.handle || 'unknown';
    const id = info.id || 'noid';
    return '@' + handle + '_' + id + '_' + index + '.' + extOf(media);
  }

  async function downloadFile(url, name) {
    const res = await fetch(url, { credentials: 'omit' });
    if (!res.ok) {
      throw new Error('HTTP ' + res.status);
    }
    const blob = await res.blob();
    const href = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = href;
    a.download = name;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      a.remove();
      URL.revokeObjectURL(href);
    }, 3000);
    return blob.size;
  }

  function saveBlob(filename, text, mime) {
    const blob = new Blob([text], { type: mime || 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      a.remove();
      URL.revokeObjectURL(url);
    }, 3000);
  }

  // ==================================================================
  // 9. 提示
  // ==================================================================
  const Toast = {
    show(text, duration) {
      try {
        let host = document.getElementById(CONFIG.TOAST_ID);
        if (!host) {
          host = document.createElement('div');
          host.id = CONFIG.TOAST_ID;
          (document.body || document.documentElement).appendChild(host);
        }
        const el = document.createElement('div');
        el.className = 'xmd-toast';
        el.textContent = text;
        host.appendChild(el);
        requestAnimationFrame(() => {
          el.style.opacity = '1';
        });
        setTimeout(() => {
          el.style.opacity = '0';
          setTimeout(() => el.remove(), 220);
        }, duration || 2400);
      } catch (error) {
        /* 提示失败不影响下载 */
      }
    }
  };

  // ==================================================================
  // 10. 每条帖子 / 每条评论的下载按钮
  // ------------------------------------------------------------------
  // 位置照抄 [X收藏] 星标：绝对定位在帖子右上角，不参与 X 自己的
  // 操作栏弹性布局；星标在 right:86px，本按钮放它左边 right:118px。
  // 下载过的按钮变成绿色的 ✓，一眼能认出来。
  // ==================================================================
  const DownloadButton = {
    create(article) {
      if (!article || !article.appendChild) {
        return null;
      }
      const existing = childButton(article);
      if (existing) {
        this.setState(article);
        return existing;
      }
      try {
        if (window.getComputedStyle && window.getComputedStyle(article).position === 'static') {
          article.style.position = 'relative';
        }
      } catch (error) {
        article.style.position = 'relative';
      }

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = CONFIG.BTN_CLASS;
      btn.textContent = '⬇';

      const stop = e => {
        e.preventDefault();
        e.stopPropagation();
      };
      btn.addEventListener('mousedown', stop);
      btn.addEventListener('mouseup', stop);
      btn.addEventListener('click', e => {
        stop(e);
        this.run(article, btn);
      });

      article.appendChild(btn);
      this.setState(article);
      return btn;
    },

    /** 按记录刷新按钮外观：未下载 = 蓝色 ⬇，已下载 = 绿色 ✓ */
    setState(article) {
      const btn = childButton(article);
      if (!btn) {
        return;
      }
      if (!btn.dataset.tweetId) {
        const info = statusInfo(article);
        btn.dataset.tweetId = info.id || '';
        btn.dataset.handle = info.handle || '';
      }
      const id = btn.dataset.tweetId;
      const rec = id ? Records.get(id) : null;
      const done = !!rec;
      btn.classList.toggle('done', done);
      if (btn.dataset.busy === '1') {
        btn.textContent = '…';
        return;
      }
      btn.textContent = done ? '✓' : '⬇';
      if (done) {
        const parts = ['已下载'];
        if (rec.files && rec.files.length) {
          parts.push(rec.files.length + ' 个文件');
        }
        if (rec.savedAt) {
          parts.push(fmtTime(rec.savedAt));
        }
        btn.title = parts.join(' · ') + '（点击可重新下载）';
        btn.setAttribute('aria-label', btn.title);
      } else {
        btn.title = '下载本条媒体';
        btn.setAttribute('aria-label', '下载本条媒体');
      }
    },

    refreshAllStates() {
      visibleArticles().forEach(article => this.setState(article));
    },

    async run(article, btn) {
      if (btn.dataset.busy === '1') {
        return;
      }
      const wasDone = btn.dataset.tweetId ? Records.has(btn.dataset.tweetId) : false;
      btn.dataset.busy = '1';
      btn.classList.add('busy');
      btn.textContent = '…';
      try {
        const { media, info } = await resolve(article);
        if (!media.length) {
          Toast.show('本条没有可下载的媒体');
          return;
        }
        if (wasDone) {
          Toast.show('本条已下载过，正在重新下载 ' + media.length + ' 个文件');
        }
        if (info.id) {
          btn.dataset.tweetId = info.id;
        }
        if (info.handle) {
          btn.dataset.handle = info.handle;
        }

        const files = [];
        for (let i = 0; i < media.length; i++) {
          const name = fileName(info, media[i], i + 1);
          let bytes = 0;
          try {
            bytes = await downloadFile(media[i].url, name);
          } catch (error) {
            throw error;
          }
          files.push({ name: name, bytes: bytes || 0 });
          if (i < media.length - 1) {
            await sleep(CONFIG.DOWNLOAD_GAP_MS);
          }
        }

        if (info.id) {
          Records.put({
            tweetId: info.id,
            handle: info.handle || '',
            kind: kindOf(info.id),
            files: files,
            savedAt: new Date().toISOString(),
            source: 'browser'
          });
          btn.dataset.tweetId = info.id;
        }
        Toast.show('已下载 ' + media.length + ' 个文件，已记录' +
          (info.id ? '' : '（未识别到推文 ID，这条没写进记录）'));
        this.refreshAllStates();
      } catch (error) {
        console.error('[X媒体下载] 下载失败', error);
        Toast.show('下载失败：' + (error && error.message ? error.message : error));
      } finally {
        delete btn.dataset.busy;
        btn.classList.remove('busy');
        this.setState(article);
      }
    },

    sweep() {
      visibleArticles().forEach(article => {
        if (!childButton(article)) {
          this.create(article);
        } else {
          this.setState(article);
        }
      });
    }
  };

  // ==================================================================
  // 11. 油猴菜单：记录查看 / 导出 / 恢复 / 清空
  // ------------------------------------------------------------------
  // 记录只在浏览器里就总有一天会丢，所以必须给一条「落到磁盘」的出口。
  // ==================================================================
  function showStats() {
    const all = Records.all();
    const ids = Object.keys(all);
    let files = 0;
    let posts = 0;
    let replies = 0;
    let latest = '';
    ids.forEach(id => {
      const r = all[id] || {};
      files += (r.files || []).length;
      if (r.kind === 'reply') {
        replies += 1;
      } else {
        posts += 1;
      }
      const s = String(r.savedAt || '');
      if (s > latest) {
        latest = s;
      }
    });
    console.log('[X媒体下载] 全部记录', all);
    if (!ids.length) {
      Toast.show('还没有任何下载记录');
      return;
    }
    Toast.show('记录 ' + ids.length + ' 条（帖子 ' + posts + ' / 评论 ' + replies + '）· 文件 ' + files + ' 个' +
      (latest ? ' · 最近 ' + fmtTime(latest) : ''), 6000);
  }

  function exportRecords() {
    const n = Records.count();
    if (!n) {
      Toast.show('还没有任何记录，无需导出');
      return;
    }
    saveBlob(stamp('x-media-records') + '.json', Records.toJSON(), 'application/json');
    Toast.show('已导出 ' + n + ' 条记录到下载目录');
  }

  function importRecords() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.style.display = 'none';
    input.addEventListener('change', () => {
      const file = input.files && input.files[0];
      if (!file) {
        input.remove();
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const n = Records.importFrom(String(reader.result || ''));
          DownloadButton.refreshAllStates();
          Toast.show(n ? ('已恢复 ' + n + ' 条记录，页面标记已刷新') : '文件里没有可识别的记录');
        } catch (error) {
          Toast.show('恢复失败：' + (error && error.message ? error.message : error));
        }
        input.remove();
      };
      reader.onerror = () => {
        Toast.show('读取文件失败');
        input.remove();
      };
      reader.readAsText(file);
    });
    document.body.appendChild(input);
    input.click();
  }

  function clearRecords() {
    const n = Records.count();
    if (!n) {
      Toast.show('还没有任何记录');
      return;
    }
    if (!window.confirm('确定清空全部 ' + n + ' 条下载记录？\n\n只清掉 ✓ 标记与记录，不会删除已经下载到磁盘的文件。')) {
      return;
    }
    Records.clear();
    DownloadButton.refreshAllStates();
    Toast.show('已清空 ' + n + ' 条记录');
  }

  function registerMenus() {
    if (typeof GM_registerMenuCommand !== 'function') {
      return;
    }
    try {
      GM_registerMenuCommand('📊 下载记录：查看统计', showStats);
      GM_registerMenuCommand('💾 下载记录：导出 JSON 备份', exportRecords);
      GM_registerMenuCommand('📥 下载记录：从 JSON 恢复', importRecords);
      GM_registerMenuCommand('🗑 下载记录：清空标记', clearRecords);
    } catch (error) {
      console.warn('[X媒体下载] 菜单注册失败', error);
    }
  }

  // ==================================================================
  // 12. 样式
  // ==================================================================
  function ensureStyle() {
    if (document.getElementById(CONFIG.STYLE_ID)) {
      return;
    }
    const style = document.createElement('style');
    style.id = CONFIG.STYLE_ID;
    style.textContent = [
      '.' + CONFIG.BTN_CLASS + '{position:absolute;top:6px;right:118px;z-index:6;width:26px;height:26px;',
      'border-radius:50%;border:1px solid rgba(29,155,240,.5);background:rgba(15,20,25,.8);',
      'color:#1d9bf0;font-size:14px;line-height:1;display:flex;align-items:center;justify-content:center;',
      'cursor:pointer;opacity:.5;padding:0;transition:opacity .15s ease,transform .12s ease,background .15s ease,color .15s ease}',
      '.' + CONFIG.BTN_CLASS + ':hover{opacity:1;background:rgba(29,155,240,.22);transform:scale(1.1)}',
      '.' + CONFIG.BTN_CLASS + '.busy{opacity:1;cursor:wait;background:rgba(29,155,240,.35)}',
      '.' + CONFIG.BTN_CLASS + '.done{border-color:rgba(0,186,124,.65);color:#00ba7c;background:rgba(0,186,124,.18);opacity:.9}',
      '.' + CONFIG.BTN_CLASS + '.done:hover{background:rgba(0,186,124,.32);transform:scale(1.1)}',
      '#' + CONFIG.TOAST_ID + '{position:fixed;left:50%;bottom:36px;transform:translateX(-50%);z-index:2147483600;',
      'display:flex;flex-direction:column;gap:8px;align-items:center;pointer-events:none}',
      '.xmd-toast{background:rgba(15,20,25,.95);color:#e7e9ea;border:1px solid rgba(29,155,240,.45);',
      'padding:10px 18px;border-radius:999px;font:14px/1.4 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;',
      'opacity:0;transition:opacity .2s ease;box-shadow:0 8px 24px rgba(0,0,0,.5);max-width:80vw;text-align:center}'
    ].join('');
    (document.head || document.documentElement).appendChild(style);
  }

  // ==================================================================
  // 13. 启动：X 是重渲染型 SPA，按钮随时会被整块替换，必须持续自愈
  // ==================================================================
  function boot() {
    ensureStyle();
    DownloadButton.sweep();
    registerMenus();

    let timer = null;
    const schedule = () => {
      if (timer) {
        return;
      }
      timer = setTimeout(() => {
        timer = null;
        ensureStyle();
        DownloadButton.sweep();
      }, CONFIG.DEBOUNCE_MS);
    };
    try {
      const observer = new MutationObserver(schedule);
      observer.observe(document.body || document.documentElement, { childList: true, subtree: true });
    } catch (error) {
      console.warn('[X媒体下载] 观察器启动失败', error);
    }
    setInterval(() => {
      ensureStyle();
      DownloadButton.sweep();
    }, CONFIG.SWEEP_MS);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
