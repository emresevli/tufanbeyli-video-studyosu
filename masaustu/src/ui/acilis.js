"use strict";
const el = document.getElementById("durum");
if (window.acilis) window.acilis.durum((metin) => (el.textContent = `${metin}…`));
