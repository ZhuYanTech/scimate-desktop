import { createRoot } from "react-dom/client";
import ResearchPage from "./page";
import "./style.css";

export interface Connection {
  projectId: string;
  locale: "en" | "zh";
  request: (
    path: string,
    method?: string,
    body?: object,
  ) => Promise<{ status: number; data: any }>;
}

window.addEventListener("message", function connect(event) {
  if (
    event.source !== parent ||
    event.data?.type !== "scimate.app.connect" ||
    !event.ports[0]
  )
    return;
  window.removeEventListener("message", connect);
  const port = event.ports[0];
  const projectId = event.data.projectId;
  const root = createRoot(document.querySelector("#root")!);
  let sequence = 0;
  const pending = new Map<
    number,
    (value: { status: number; data: any }) => void
  >();
  const request: Connection["request"] = (path, method = "GET", body) =>
    new Promise((resolve) => {
      const id = ++sequence;
      pending.set(id, resolve);
      port.postMessage({ id, path, method, body });
    });
  function appearance(data: { locale: string; dark: boolean }) {
    const locale = data.locale === "en" ? "en" : "zh";
    document.title = locale === "en" ? "Research project" : "科研项目";
    document.documentElement.lang = locale;
    document.documentElement.classList.toggle("dark", data.dark === true);
    root.render(
      <ResearchPage projectId={projectId} request={request} locale={locale} />,
    );
  }
  port.onmessage = ({ data }) => {
    if (data?.type === "scimate.app.appearance") {
      appearance(data);
      return;
    }
    pending.get(data.id)?.(data);
    pending.delete(data.id);
  };
  appearance(event.data);
});
