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

