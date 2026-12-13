  // ==================================================================
  // 8. 下载
  // ==================================================================
  function fileName(info, media, index) {
    const handle = info.handle || 'unknown';
    const id = info.id || 'noid';
    return '@' + handle + '_' + id + '_' + index + '.' + extOf(media);
  }

  async function downloadFile(url, name) {
    const res = await fetch(url, { credentials: 'omit' });
    if (!res.ok) {
      throw new Error('HTTP ' + res.status);
    }
    const blob = await res.blob();
    const href = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = href;
    a.download = name;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      a.remove();
      URL.revokeObjectURL(href);
    }, 3000);
    return blob.size;
  }

  function saveBlob(filename, text, mime) {
    const blob = new Blob([text], { type: mime || 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      a.remove();
      URL.revokeObjectURL(url);
    }, 3000);
  }

