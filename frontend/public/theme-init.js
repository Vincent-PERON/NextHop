// Applique le thème AVANT le premier affichage (évite l'éclair de mauvais thème). Fichier externe : la CSP interdit les scripts inline.
// Préférence : « light », « dark » ou « system » (défaut : suit le système). Stockage local = simple confort d'affichage.
;(function () {
  var mode = 'system'
  try {
    var saved = localStorage.getItem('nexthop-theme')
    if (saved === 'light' || saved === 'dark' || saved === 'system') mode = saved
  } catch (e) {}
  var dark = mode === 'dark' || (mode === 'system' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light')
})()
