// Apply an explicit choice before the first paint. CSS handles the system setting.
try {
  const choice = localStorage.getItem("scimate.site.theme");
  if (choice === "light" || choice === "dark")
    document.documentElement.dataset.theme = choice;
} catch {
  /* Storage can be disabled in a private browser. */
}
