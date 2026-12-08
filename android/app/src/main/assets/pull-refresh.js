/*
 * 下拉刷新。
 *
 * SwipeRefreshLayout 是原生手勢，看不到网页内层的滚动位置，所以往回滑一下就
 * 整页重载，把播放器也重建了。这里由页面自己判断：只有在「文档与所有内层
 * 可滚区都在顶端」时才认下拉，超过阈值松手才通知原生 reload。
 */
(function () {
  if (window.__mpPull) return;
  window.__mpPull = true;

  var THRESHOLD = 90;
  var startY = 0;
  var pulling = false;
  var distance = 0;
  var indicator = null;

  function atTop() {
    if ((document.scrollingElement || document.documentElement).scrollTop > 0) return false;
    var scrollers = document.querySelectorAll('.mp-scroll');
    for (var i = 0; i < scrollers.length; i++) {
      if (scrollers[i].scrollTop > 0) return false;
    }
    return true;
  }

  function show() {
    if (indicator) return;
    indicator = document.createElement('div');
    indicator.id = '__mp_pull';
    indicator.style.cssText =
      'position:fixed;left:50%;top:calc(var(--inset-top) + 12px);transform:translateX(-50%);' +
      'z-index:2147483000;padding:6px 14px;border-radius:999px;font:600 12px/1.4 system-ui;' +
      'background:rgb(var(--accent,249 115 22));color:#fff;box-shadow:0 4px 14px rgba(0,0,0,.25);' +
      'pointer-events:none;opacity:0;transition:opacity .12s';
    document.body.appendChild(indicator);
    requestAnimationFrame(function () { indicator.style.opacity = '1'; });
  }

  function update() {
    if (!indicator) return;
    if (distance >= THRESHOLD) {
      indicator.textContent = '松开刷新';
      indicator.style.background = 'rgb(var(--accent,249 115 22))';
    } else {
      indicator.textContent = '下拉刷新';
      indicator.style.background = 'rgba(0,0,0,.62)';
    }
  }

  function hide() {
    if (!indicator) return;
    indicator.style.opacity = '0';
    var el = indicator;
    indicator = null;
    setTimeout(function () { el.remove(); }, 160);
  }

  document.addEventListener('touchstart', function (e) {
    if (e.touches.length !== 1) return;
    startY = e.touches[0].clientY;
    pulling = atTop();
    distance = 0;
  }, { passive: true });

  document.addEventListener('touchmove', function (e) {
    if (!pulling || e.touches.length !== 1) return;
    distance = e.touches[0].clientY - startY;
    if (distance <= 8) { hide(); return; }
    if (!atTop()) { pulling = false; hide(); return; }
    show();
    update();
  }, { passive: true });

  document.addEventListener('touchend', function () {
    if (!pulling) { hide(); return; }
    var fire = distance >= THRESHOLD;
    pulling = false;
    hide();
    if (fire && window.AndroidBridge && window.AndroidBridge.reloadPage) {
      window.AndroidBridge.reloadPage();
    }
  }, { passive: true });

  document.addEventListener('touchcancel', function () {
    pulling = false;
    hide();
  }, { passive: true });
})();
