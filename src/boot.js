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

