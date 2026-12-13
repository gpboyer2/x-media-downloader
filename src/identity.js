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

