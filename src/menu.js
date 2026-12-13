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

