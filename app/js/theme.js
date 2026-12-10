// Applies a saved colour scheme before the page is drawn, so a dark choice
// never flashes light. Loaded as a classic script in <head>: the content
// security policy does not allow inline scripts. Without a saved choice the
// stylesheet follows the system setting on its own.
(function () {
  try {
    var choice = localStorage.getItem('untraced.theme');
    if (choice === 'light' || choice === 'dark') document.documentElement.setAttribute('data-theme', choice);
  } catch (e) {
    // Storage blocked: follow the system.
  }
})();
