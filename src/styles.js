  // ==================================================================
  // 12. 样式
  // ==================================================================
  function ensureStyle() {
    if (document.getElementById(CONFIG.STYLE_ID)) {
      return;
    }
    const style = document.createElement('style');
    style.id = CONFIG.STYLE_ID;
    style.textContent = [
      '.' + CONFIG.BTN_CLASS + '{position:absolute;top:6px;right:118px;z-index:6;width:26px;height:26px;',
      'border-radius:50%;border:1px solid rgba(29,155,240,.5);background:rgba(15,20,25,.8);',
      'color:#1d9bf0;font-size:14px;line-height:1;display:flex;align-items:center;justify-content:center;',
      'cursor:pointer;opacity:.5;padding:0;transition:opacity .15s ease,transform .12s ease,background .15s ease,color .15s ease}',
      '.' + CONFIG.BTN_CLASS + ':hover{opacity:1;background:rgba(29,155,240,.22);transform:scale(1.1)}',
      '.' + CONFIG.BTN_CLASS + '.busy{opacity:1;cursor:wait;background:rgba(29,155,240,.35)}',
      '.' + CONFIG.BTN_CLASS + '.done{border-color:rgba(0,186,124,.65);color:#00ba7c;background:rgba(0,186,124,.18);opacity:.9}',
      '.' + CONFIG.BTN_CLASS + '.done:hover{background:rgba(0,186,124,.32);transform:scale(1.1)}',
      '#' + CONFIG.TOAST_ID + '{position:fixed;left:50%;bottom:36px;transform:translateX(-50%);z-index:2147483600;',
      'display:flex;flex-direction:column;gap:8px;align-items:center;pointer-events:none}',
      '.xmd-toast{background:rgba(15,20,25,.95);color:#e7e9ea;border:1px solid rgba(29,155,240,.45);',
      'padding:10px 18px;border-radius:999px;font:14px/1.4 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;',
      'opacity:0;transition:opacity .2s ease;box-shadow:0 8px 24px rgba(0,0,0,.5);max-width:80vw;text-align:center}'
    ].join('');
    (document.head || document.documentElement).appendChild(style);
  }

