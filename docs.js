// Show one language: ?lang=xx, else the browser's language (mn, en, cs; anything else English).
(function () {
  var L = ["mn", "en", "cs"], q = (location.search.match(/[?&]lang=(\w\w)/) || [])[1];
  var b = (navigator.language || "en").slice(0, 2).toLowerCase();
  var cur = L.indexOf(q) >= 0 ? q : L.indexOf(b) >= 0 ? b : "en";
  document.documentElement.classList.add("js");
  function show(l) {
    cur = l; document.documentElement.lang = l;
    document.querySelectorAll("article").forEach(function (a) { a.classList.toggle("on", a.lang === l); });
    document.querySelectorAll(".lang button").forEach(function (x) { x.setAttribute("aria-pressed", x.dataset.l === l); });
    var h = document.querySelector("article.on h1"); if (h) document.title = "Элсэн цаг — " + h.textContent;
    document.querySelectorAll("a[href$='.html'],a[href*='.html?']").forEach(function (a) {
      a.href = a.getAttribute("href").split("?")[0] + "?lang=" + l;   // the other page opens in the same language
    });
  }
  document.querySelectorAll(".lang button").forEach(function (x) {
    x.onclick = function () { show(x.dataset.l); try { history.replaceState(null, "", "?lang=" + x.dataset.l); } catch (e) {} };
  });
  show(cur);
})();
