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

