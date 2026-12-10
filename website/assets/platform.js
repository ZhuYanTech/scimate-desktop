// Keep every link usable while checking optional browser-provided device information.
async function recommendPlatform() {
  const hint = document.getElementById("platform-hint");
  const ua = navigator.userAgent;
  const data = navigator.userAgentData;
  if (data?.mobile || /Android|iPhone|iPad|iPod|Mobile/i.test(ua) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) return;

  let architecture = "", bitness = "";
  try {
    const values = await data?.getHighEntropyValues?.(["architecture", "bitness"]);
    architecture = values?.architecture || "";
    bitness = values?.bitness || "";
  } catch { /* Browsers may withhold hardware hints. */ }

  const os = data?.platform || navigator.platform || "";
  // A Mac browser can say “Intel” on Apple Silicon. Only explicit hardware hints distinguish them.
  let target;
  if (/Mac/i.test(os)) {
    if (bitness === "64" && architecture === "arm") target = "darwin-arm64";
    else if (bitness === "64" && architecture === "x86") target = "darwin-x64";
    else {
      hint.textContent = "检测到 Mac。请在苹果菜单 →「关于本机」查看芯片或处理器，再从以下两款 macOS 安装器中选择。";
      return;
    }
  } else {
    // Reduced Chromium user agents can contain a fixed x64 token on other processors.
    const linuxX64 = !data && os === "Linux x86_64" && /Linux x86_64/i.test(ua) && !/Chrome\/|Chromium\//i.test(ua);
    if (!(architecture === "x86" && bitness === "64") && !linuxX64) return;
    if (/^Win/i.test(os)) target = "win32-x64";
    else if (/^Linux/i.test(os) && !/CrOS/i.test(ua)) target = "linux-x86_64";
  }
  if (!target) return;
  const row = document.querySelector(`[data-platform="${target}"]`);
  row.classList.add("recommended");
  const name = row.querySelector("dt").textContent;
  hint.textContent = `此设备推荐 ${name}。你也可以为其他电脑选择安装器。`;
  const badge = document.createElement("span");
  badge.className = "platform-label";
  badge.textContent = "推荐";
  row.querySelector("dt").append(" ", badge);
}
recommendPlatform();
