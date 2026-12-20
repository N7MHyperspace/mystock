// Startup check, in old-style JavaScript (ES5) so that it runs on any browser.
// If the app has not drawn anything a few seconds after loading (browser too old,
// script error), it replaces the blank page with the browser version and the errors.
(function () {
  var errors = [];
  window.addEventListener('error', function (e) {
    var where = e.filename ? ' (' + String(e.filename).split('/').pop() + ':' + e.lineno + ')' : '';
    errors.push((e.message || 'Script error') + where);
  }, true);

  function chromeVersion() {
    var m = navigator.userAgent.match(/Chrome\/(\d+)/);
    return m ? parseInt(m[1], 10) : 0;
  }

  function check() {
    var app = document.getElementById('app');
    if (!app || app.children.length) return;
    var v = chromeVersion();
    var lines = [
      'MyStock could not start in this browser.',
      '',
      'Browser: ' + navigator.userAgent,
      v ? 'Chrome / WebView version: ' + v + ' (MyStock needs 86 or newer)' : '',
      !('noModule' in document.createElement('script')) ? 'This browser does not support JavaScript modules.' : '',
      '',
      errors.length ? 'Errors:\n' + errors.join('\n') : 'No error was reported.',
      '',
      'On Android: update "Android System WebView" and "Chrome" from the Play Store, then reopen the page.'
    ];
    var pre = document.createElement('pre');
    pre.style.cssText = 'white-space:pre-wrap;word-break:break-word;font:15px/1.5 monospace;padding:20px;margin:0;color:#222;background:#fff';
    pre.appendChild(document.createTextNode(lines.join('\n').replace(/\n{3,}/g, '\n\n')));
    app.appendChild(pre);
  }

  window.addEventListener('load', function () { setTimeout(check, 4000); });
})();
