/* Runs before the page draws (kept as a file, not inline, so the security policy can forbid inline scripts):
   language and colour theme from the last visit, so the page never flashes the wrong direction or theme. */
try {
  if (localStorage.getItem('balligh:lang') === 'en') { document.documentElement.lang = 'en'; document.documentElement.dir = 'ltr'; }
  var t = localStorage.getItem('balligh-theme');
  if (t === 'dark' || (!t && matchMedia('(prefers-color-scheme: dark)').matches)) document.documentElement.classList.add('dark');
} catch (e) { /* storage blocked */ }
