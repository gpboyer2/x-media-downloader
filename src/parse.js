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

