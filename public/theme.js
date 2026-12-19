/* Runs before the first paint so the page never flashes the wrong theme. */
(function () {
  var t = null;
  try { t = localStorage.getItem('theme'); } catch (e) { /* storage is blocked, follow the computer's setting */ }
  if (t !== 'dark' && t !== 'light') t = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.dataset.theme = t;
})();
