const themeButton = document.querySelector(".theme-toggle");
const themes = ["system", "light", "dark"];
const english = document.documentElement.lang === "en";
const labels = english ? { system: "system", light: "light", dark: "dark" } : { system: "跟随系统", light: "浅色", dark: "深色" };
const iconUrl = themeButton.querySelector("use").getAttribute("href").split("#")[0];
function showTheme() {
  const theme = document.documentElement.dataset.theme || "system";
  const next = themes[(themes.indexOf(theme) + 1) % themes.length];
  const label = english ? `Theme is ${theme}. Switch to ${next}` : `主题：${labels[theme]}，切换为${labels[next]}`;
  themeButton.title = label;
  themeButton.setAttribute("aria-label", label);
  themeButton
    .querySelector("use")
    .setAttribute("href", `${iconUrl}#${theme}`);
}
showTheme();
themeButton.hidden = false;
themeButton.addEventListener("click", () => {
  const current = document.documentElement.dataset.theme || "system";
  const next = themes[(themes.indexOf(current) + 1) % themes.length];
  document.documentElement.dataset.theme = next;
  try {
    localStorage.setItem("scimate.site.theme", next);
  } catch {
    /* In-memory choice still applies. */
  }
  showTheme();
});

const menu = document.querySelector(".mobile-menu");
const summary = menu.querySelector("summary");
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && menu.open) {
    menu.open = false;
    summary.focus();
  }
});
document.addEventListener("click", (event) => {
  if (menu.open && (!menu.contains(event.target) || event.target.closest("a")))
    menu.open = false;
});
matchMedia("(min-width: 1024px)").addEventListener("change", () => {
  menu.open = false;
});

const links = document.querySelectorAll("header nav a");
function markCurrentPage() {
  const current = location.pathname.replace(/index\.html$/, "");
  for (const link of links) {
    const selected = link.pathname === current && link.hash === location.hash;
    if (selected)
      link.setAttribute("aria-current", link.hash ? "location" : "page");
    else link.removeAttribute("aria-current");
  }
}
markCurrentPage();
window.addEventListener("hashchange", markCurrentPage);

for (const button of document.querySelectorAll("[data-copy]")) {
  const code = document.getElementById(button.dataset.copy);
  if (!navigator.clipboard || !code) continue;
  button.hidden = false;
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(code.textContent);
      button.textContent = "已复制";
    } catch {
      const range = document.createRange();
      range.selectNodeContents(code);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      button.textContent = "已选中，请手动复制";
    }
  });
}
