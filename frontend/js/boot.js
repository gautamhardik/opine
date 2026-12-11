// Runs before first paint. Content starts hidden only when scripts run, and is shown
// after 4 s even if the main module fails to load, so nothing stays invisible.
(function () {
  var d = document.documentElement;
  d.classList.add('js');
  setTimeout(function () {
    if (d.classList.contains('is-ready')) return;
    d.classList.add('is-ready');
    document.querySelectorAll('.reveal').forEach(function (n) {
      n.classList.add('is-visible');
    });
  }, 4000);
})();
