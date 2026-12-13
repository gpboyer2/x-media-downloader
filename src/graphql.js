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

