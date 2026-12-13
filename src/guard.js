  // ==================================================================
  // 0. 只在 X / Twitter 普通网页运行
  // ==================================================================
  const HOSTS = ['x.com', 'www.x.com', 'mobile.x.com', 'twitter.com', 'www.twitter.com', 'mobile.twitter.com'];
  if (HOSTS.indexOf(location.hostname) === -1) {
    return;
  }
  if (location.protocol !== 'https:' && location.protocol !== 'http:') {
    return;
  }

