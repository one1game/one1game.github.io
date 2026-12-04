// Заглушка вместо битой обложки трека. Одна и та же в разметке и в скрипте,
// поэтому трек без арта не оставляет пустую плашку ни до, ни после гидрации.
export const FALLBACK_ART = 'data:image/svg+xml,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="480">' +
  '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
  '<stop offset="0" stop-color="#1a2433"/><stop offset="1" stop-color="#0a0f16"/></linearGradient></defs>' +
  '<rect width="480" height="480" fill="url(#g)"/>' +
  '<path d="M200 330V190l120-28v140a44 44 0 1 1-24-39V188l-72 17v125a44 44 0 1 1-24-39z" fill="#7dff9b" opacity=".7"/>' +
  '</svg>'
);
