  // ==================================================================
  // 9. 提示
  // ==================================================================
  const Toast = {
    show(text, duration) {
      try {
        let host = document.getElementById(CONFIG.TOAST_ID);
        if (!host) {
          host = document.createElement('div');
          host.id = CONFIG.TOAST_ID;
          (document.body || document.documentElement).appendChild(host);
        }
        const el = document.createElement('div');
        el.className = 'xmd-toast';
        el.textContent = text;
        host.appendChild(el);
        requestAnimationFrame(() => {
          el.style.opacity = '1';
        });
        setTimeout(() => {
          el.style.opacity = '0';
          setTimeout(() => el.remove(), 220);
        }, duration || 2400);
      } catch (error) {
        /* 提示失败不影响下载 */
      }
    }
  };

