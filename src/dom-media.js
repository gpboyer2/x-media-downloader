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

