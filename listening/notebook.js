// Chalk Music's part of Notebook: a plain fade when the Music tab opens.
(() => {
  'use strict';
  const css = document.createElement('style');
  css.textContent = `
  #panel-music.active { animation: cm-in 0.18s ease-out; }
  @keyframes cm-in { from { opacity: 0; } }
  html.fast #panel-music.active { animation: none; }   /* fast mode */
  @media (prefers-reduced-motion: reduce) { #panel-music.active { animation: none; } }`;
  document.head.appendChild(css);
})();
