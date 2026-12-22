(() => {
  const key = "guardlens-theme";
  const root = document.documentElement;
  const apply = (value) => {
    const light = value === "light";
    root.dataset.theme = light ? "light" : "dark";
    const button = document.getElementById("theme");
    if (!button || typeof icon !== "function") return;
    button.innerHTML = icon(light ? "moon" : "sun", 19);
    button.title = light ? "Switch to dark mode" : "Switch to light mode";
    button.setAttribute("aria-label", button.title);
  };
  function restore() {
    try {
      apply(localStorage.getItem(key));
    } catch {
      apply(root.dataset.theme);
    }
  }
  restore();
  document.addEventListener("DOMContentLoaded", () => {
    restore();
    document.getElementById("theme").onclick = () => {
      apply(root.dataset.theme === "light" ? "dark" : "light");
      try {
        localStorage.setItem(key, root.dataset.theme);
      } catch {
        /* The tab can still switch themes. */
      }
    };
  });
  window.addEventListener("storage", (e) => {
    if (e.key === key) apply(e.newValue);
  });
  window.addEventListener("pageshow", restore);
})();
