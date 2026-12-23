// Couleur opaque de la fenêtre, avant le chargement du thème partagé.
export const FOND_CLAIR = "#f9f9f9";
export const FOND_SOMBRE = "#111111";

// Exécuté dans le <head> avant le premier affichage. Un choix dans le profil
// prime sur le thème du téléphone, y compris pour la barre du navigateur.
// Une seule balise gérée ici. Une balise claire aussi rendue par React
// serait dupliquée à l’hydratation après le passage au sombre.
export const initialiserTheme = `(function(){
  var t;
  try { t = localStorage.getItem('mp2-theme') } catch {}
  var d = t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.classList.toggle('dark', d);
  document.documentElement.classList.toggle('ios-standalone', navigator.standalone === true);
  document.documentElement.style.colorScheme = d ? 'dark' : 'light';
  var m = document.querySelector('meta[name=theme-color]') || document.createElement('meta');
  m.name = 'theme-color';
  m.content = d ? '${FOND_SOMBRE}' : '${FOND_CLAIR}';
  if (!m.isConnected) document.head.appendChild(m);
})()`;
