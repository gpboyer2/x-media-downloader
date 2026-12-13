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

