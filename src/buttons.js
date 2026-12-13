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

