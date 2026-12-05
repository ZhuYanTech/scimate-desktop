import { useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import {
  Button,
  ConfirmModal,
  Cover,
  CoverCard,
  CoverCardSkeleton,
  EmptyState,
  GlyphIcon,
  ICONS,
  Modal,
  NoticeStrip,
  PageFrame,
  PageHeader,
  SearchInput,
  Select,
  ShowcaseGrid,
  ShowcaseLayoutToggle,
  Tabs,
  useShowcaseLayout,
  type CoverCardBarAction,
  type ImageIconSource,
  toastSuccess,
} from "@prismshadow/penguin-ui";
import {
  useAuth,
  usePageWorkspace,
  projectAppPage,
  projectAppEnabled,
  projectAppUpdateFrom,
  useProjectAppCatalog,
  notifyProjectAppChange,
  projectAppBase as base,
  projectAppSourcesPath,
  type ProjectApp as App,
  type ProjectAppCandidate,
  useLocale,
  BRAND_LOGO_URL,
  apiFetch,
  apiErrorText,
  S,
  systemEntry,
  useSystemPolicy,
  systemAppUpdateCount,
  SystemAppReleaseDialog,
  type SystemReleaseReview,
  appUpdateCount,
  distributionLabel,
  distributionProvider,
  distributionPublisher,
  upstreamAuthorsOf,
  type DistributionSource,
} from "@prismshadow/penguin-web/internal";
import { PackageManager } from "./project-apps";
import { LegacyBenchmarkOffer } from "./legacy-benchmark-redirect";
import type { GridApp, GridItem } from "./arrangement";

interface MarketItem extends DistributionSource {
  key: string;
  title: string;
  description: string;
  type: "system" | "third" | "agent";
  enabled: boolean;
  status: string;
  updateStatus?: string;
  scope: string;
  version?: string | undefined;
  npmPackage?: string | undefined;
  icon?: ImageIconSource | null | undefined;
  preview?: string | undefined;
  actions: CoverCardBarAction[];
  remove?: () => void;
}
const gridClass = "lg:[--showcase-column-min:12rem] xl:[--showcase-column-min:14rem]";
function mark(glyph: string): ImageIconSource {
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="black" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="' +
    glyph +
    '"/></svg>';
  return { url: "data:image/svg+xml," + encodeURIComponent(svg), tint: true };
}

export function AppMarket({
  projectId,
  projectName,
  grid,
  open,
  create,
  arrange,
  error,
  retry,
  useOnly,
}: {
  projectId: string;
  projectName: string;
  grid: GridItem[] | null;
  open: (app: GridApp) => void;
  create: () => void;
  arrange: () => void;
  error: ReactNode;
  retry: () => void;
  useOnly: boolean;
}) {
  const c = S.appCenter;
  const sources = S.appSources;
  const { locale } = useLocale();
  const { user } = useAuth();
  const navigate = useNavigate();
  const catalog = useProjectAppCatalog();
  const workspace = usePageWorkspace();
  const policy = useSystemPolicy();
  const [query, setQuery] = useState("");
  const [view, setView] = useState("discover");
  const [type, setType] = useState("all");
  const [detail, setDetail] = useState<string | null>(null);
  const [packages, setPackages] = useState(false);
  const [review, setReview] = useState<ProjectAppCandidate | null>(null);
  const [systemReview, setSystemReview] = useState<SystemReleaseReview | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const [layout, setLayout] = useShowcaseLayout("scimate.app-market.layout");
  const labels = { system: c.system, third: c.third, agent: c.agent };
  const projectSourceUnavailable = !useOnly && catalog.data?.sourceUnavailable;
  const sourceUnavailable = projectSourceUnavailable || (!useOnly && policy.catalogError);
  const pending = user?.isAdmin && !useOnly && !projectSourceUnavailable ? catalog.data?.pending ?? [] : [];
  const updates = useOnly ? 0 : appUpdateCount(catalog.data) + systemAppUpdateCount(policy.apps);
  const extension = S.extensionCenter;
  function reviewAction(candidate: ProjectAppCandidate): CoverCardBarAction {
    return {
      key: "review",
      label: projectAppUpdateFrom(candidate) ? sources.reviewUpdate : sources.review,
      disabled: busy,
      onClick: () => {
        setDetail(null);
        setReview(candidate);
      },
    };
  }
  async function approve(candidate: ProjectAppCandidate) {
    setReview(null);
    setBusy(true);
    setFailure("");
    try {
      const { id, version, current, revision, registry, migrationFrom } = candidate;
      await apiFetch(`${projectAppSourcesPath}/approve`, {
        method: "POST", server: null, query: { locale },
        body: { id, version, current, revision, registry, migrationFrom },
      });
      notifyProjectAppChange();
      toastSuccess(`${localizedAppTitle(candidate)} · v${version}`);
    } catch (cause) {
      setFailure(apiErrorText(cause));
      catalog.reload();
    } finally {
      setBusy(false);
    }
  }
  const localizedAppTitle = (app: App | ProjectAppCandidate) => locale === "zh" ? app.titleZh : app.title;
  async function change(path: string, method: "PUT" | "DELETE", title: string, system = false) {
    setBusy(true);
    setFailure("");
    try {
      await apiFetch(path, { method, server: null });
      if (system) {
        await policy.refresh();
        try {
          localStorage.setItem("scimate.system-apps", String(Date.now()));
        } catch {}
      } else {
        notifyProjectAppChange();
      }
      toastSuccess(title);
    } catch (cause) {
      setFailure(apiErrorText(cause));
    } finally {
      setBusy(false);
    }
  }
  function projectItem(app: App): MarketItem {
    const title = localizedAppTitle(app);
    const description = (locale === "zh" ? app.descriptionZh : app.description) ?? c.projectApps;
    const active = projectAppEnabled(app);
    const itemPath = base(projectId) + "/" + app.id;
    const actions: CoverCardBarAction[] = [];
    const upgrade = pending.find((candidate) => (candidate.migrationFrom?.id ?? candidate.id) === app.id);
    const from = upgrade && projectAppUpdateFrom(upgrade);
    if (active)
      actions.push({
        key: "open",
        label: c.openProjectApp,
        onClick: () => {
          const page = projectAppPage(projectId, app, locale);
          if (!workspace?.openFromAppCenter(page)) void navigate(page.path);
        },
      });
    if (catalog.data?.canManage && app.available) {
      const label = !app.installed ? c.installEnable : active ? c.disableApp : c.enableApp;
      actions.push({
        key: "toggle",
        label,
        disabled: busy,
        onClick: () =>
          void change(
            itemPath + (app.installed ? "/enabled" : ""),
            active ? "DELETE" : "PUT",
            title + " · " + label,
          ),
      });
    }
    if (upgrade) actions.push(reviewAction(upgrade));
    return {
      key: app.id,
      title,
      description,
      type: "third",
      provider: distributionProvider(app),
      publisher: distributionPublisher(app),
      ...(app.author ? { author: app.author } : {}),
      ...(app.license ? { license: app.license } : {}),
      ...(app.upstreamAuthors ? { upstreamAuthors: app.upstreamAuthors } : {}),
      scope: projectName,
      enabled: active,
      status: !app.available
        ? c.packageMissing
        : !app.installed
          ? c.notInstalled
          : active
            ? c.appEnabled
            : c.appDisabled,
      ...(upgrade && from ? { updateStatus: extension.updateVersions(from, upgrade.version) }
        : projectSourceUnavailable && app.npmPackage ? { updateStatus: extension.sourceUnavailable } : {}),
      actions,
      icon: app.icon ? { url: app.icon, tint: false } : null,
      preview: app.preview,
      version: app.version,
      npmPackage: app.npmPackage,
      ...(catalog.data?.canManage && app.installed
        ? { remove: () => void change(itemPath, "DELETE", title + " · " + c.uninstallProjectApp) }
        : {}),
    };
  }
  function candidateItem(candidate: ProjectAppCandidate): MarketItem {
    return {
      key: candidate.id,
      title: localizedAppTitle(candidate),
      description: (locale === "zh" ? candidate.descriptionZh : candidate.description) ?? candidate.package,
      type: "third",
      provider: distributionProvider(candidate),
      publisher: distributionPublisher(candidate),
      ...(candidate.author ? { author: candidate.author } : {}),
      ...(candidate.license ? { license: candidate.license } : {}),
      ...(candidate.upstreamAuthors ? { upstreamAuthors: candidate.upstreamAuthors } : {}),
      status: sources.pending,
      scope: c.hostScope,
      enabled: false,
      version: candidate.version,
      npmPackage: candidate.package,
      actions: [reviewAction(candidate)],
    };
  }
  function nativeItem(app: GridApp): MarketItem {
    const info = systemEntry(app.id);
    const shortcut = app.shortcut;
    const title = locale === "zh" ? (shortcut.titleZh ?? shortcut.title) : shortcut.title;
    const ready = shortcut.build === "ready" && !shortcut.unavailable;
    const enabled = info ? !!policy.disabled && !policy.disabled.includes(info.id) : true;
    const managed = !useOnly && info ? policy.apps.find((item) => item.id === info.id) : undefined;
    const candidate = managed?.candidates?.[0];
    const actions: CoverCardBarAction[] = [];
    if ((enabled && ready) || app.id === "system_agent/plugins")
      actions.push({ key: "open", label: c.openProjectApp, onClick: () => open(app) });
    if (info && user?.isAdmin && !useOnly && policy.disabled) {
      const label = enabled ? c.disableApp : c.enableApp;
      actions.push({
        key: "toggle",
        label,
        disabled: busy,
        hint: c.hostScope,
        onClick: () =>
          void change(
            "/api/system-apps/" + info.id + "/enabled",
            enabled ? "DELETE" : "PUT",
            title + " · " + label,
            true,
          ),
      });
    }
    if (user?.isAdmin && managed && candidate) {
      actions.push({
        key: "review-system-release",
        label: managed.installed ? sources.reviewUpdate : extension.reviewSystemInstall,
        disabled: busy,
        onClick: () => {
          setDetail(null);
          setSystemReview({ app: managed, release: candidate, title });
        },
      });
    }
    const hostApp = Boolean(info || shortcut.system);
    const scope = hostApp ? c.hostScope : (shortcut.machineLabel ?? shortcut.agentName);
    return {
      key: app.id,
      title,
      type: hostApp ? "system" : "agent",
      ...(info && !shortcut.machineId ? {
        provider: managed ? distributionProvider(managed) : "penguin",
        publisher: distributionPublisher(managed),
      } : {}),
      scope,
      description: info ? (locale === "zh" ? info.zh : info.en) : shortcut.agentName,
      status: info && !policy.disabled
        ? c.statusUnknown
        : !ready
        ? shortcut.build === "building"
          ? c.building
          : c.broken
        : enabled
          ? info
            ? c.hostEnabled
            : c.enabled
          : info
            ? c.hostDisabled
            : c.disabled,
      ...(managed?.version ? { version: managed.version } : {}),
      ...(managed && candidate ? {
        updateStatus: managed.version ? extension.updateVersions(managed.version, candidate.version)
          : extension.systemReleaseAvailable(candidate.version),
      } : managed?.installed && policy.catalogError ? { updateStatus: extension.sourceUnavailable } : {}),
      icon: shortcut.icon ?? (shortcut.system?.glyph ? mark(shortcut.system.glyph) : null),
      enabled: enabled && ready,
      actions,
    };
  }
  const projectApps = catalog.data?.apps ?? [];
  const items = [
    ...projectApps.map(projectItem),
    ...pending.filter((candidate) => !projectApps.some((app) =>
      app.id === (candidate.migrationFrom?.id ?? candidate.id))).map(candidateItem),
    ...(grid ?? []).flatMap((item) => (item.type === "app" ? [item] : item.apps)).map(nativeItem),
  ];
  const visible = items.filter(
    (item) =>
      (type === "all" || item.type === type) &&
      (view === "discover" || item.enabled) &&
      [item.title, item.key, item.description, item.scope, item.npmPackage, distributionLabel(item.provider)]
        .join(" ")
        .toLocaleLowerCase()
        .includes(query.trim().toLocaleLowerCase()),
  );
  const selected = items.find((item) => item.key === detail);
  const upstream = upstreamAuthorsOf(selected);
  const reviewFrom = review && projectAppUpdateFrom(review);
  const allError = failure || policy.error || catalog.error || error;
  const retryAll = () => {
    setFailure("");
    retry();
    catalog.reload();
    void policy.refresh();
  };
  function cover(item: MarketItem) {
    return (
      <Cover
        eager
        seed={item.key}
        logo={BRAND_LOGO_URL}
        icon={item.icon ?? null}
        image={item.preview ? { src: item.preview } : null}
      />
    );
  }
  return (
    <PageFrame className="[scrollbar-gutter:stable]">
      <PageHeader
        title={useOnly ? S.project.workspaceViews.apps : c.title}
        actions={
          <>
            <div className="min-w-0 basis-full sm:w-56 sm:basis-auto">
              <SearchInput
                icon
                size="sm"
                value={query}
                onChange={setQuery}
                placeholder={c.search}
                aria-label={c.search}
              />
            </div>
            {!useOnly && user?.isAdmin && (
              <Button size="sm" onClick={() => setPackages(true)}>
                <GlyphIcon d={ICONS.archive} />
                {c.hostPackages}
              </Button>
            )}
            {!useOnly && (
              <Button size="sm" variant="primary" onClick={create}>
                {S.aiCreate.withAi}
              </Button>
            )}
          </>
        }
      />
      <div className="mb-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="w-32 shrink-0">
            <Select
              size="sm"
              value={type}
              aria-label={extension.applicationType}
              onChange={(e) => setType(e.target.value)}
            >
              <option value="all">{extension.allTypes}</option>
              {Object.entries(labels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex items-center gap-2">
            {!useOnly && (
              <Button size="sm" onClick={arrange}>
                {c.shortcuts}
              </Button>
            )}
            <ShowcaseLayoutToggle
              value={layout}
              onChange={setLayout}
              labels={{
                group: S.plugins.layoutLabel,
                cards: S.plugins.cardsLayout,
                list: S.plugins.listLayout,
              }}
            />
          </div>
        </div>
        <Tabs
          active={view}
          onChange={setView}
          items={[
            { key: "discover", label: c.discover },
            { key: "enabled", label: c.enabled },
          ]}
        />
      </div>
      {!useOnly && <LegacyBenchmarkOffer projectId={projectId} onInstalled={retry} />}
      {(sourceUnavailable || updates > 0) && (
        <NoticeStrip tone="attention" className="mb-3">
          {sourceUnavailable ? extension.sourceUnavailable : extension.appUpdates(updates)}
        </NoticeStrip>
      )}
      {allError && (
        <NoticeStrip tone="attention">
          {allError}{" "}
          <Button size="sm" onClick={retryAll}>
            {S.common.retry}
          </Button>
        </NoticeStrip>
      )}
      {!allError && (!catalog.data || !policy.disabled || !grid) ? (
        <ShowcaseGrid className={gridClass} layout={layout} aria-busy>
          {[0, 1, 2, 3].map((n) => (
            <CoverCardSkeleton key={n} />
          ))}
        </ShowcaseGrid>
      ) : visible.length ? (
        <ShowcaseGrid className={gridClass} layout={layout}>
          {visible.map((item) => (
            <CoverCard
              key={item.key}
              data-market-app={item.key}
              cover={cover(item)}
              title={item.title}
              description={item.description}
              {...(item.version ? { version: "v" + item.version } : {})}
              meta={
                <span className="inline-flex items-center gap-1.5">
                  <span>{distributionLabel(item.provider)}</span>
                  <span aria-hidden>·</span>
                  <span>{item.updateStatus ?? item.status}</span>
                </span>
              }
              onOpen={() => setDetail(item.key)}
              bar={item.actions}
            />
          ))}
        </ShowcaseGrid>
      ) : (
        !allError && (
          <EmptyState
            title={c.noMatches}
            action={
              <Button
                size="sm"
                onClick={() => {
                  setQuery("");
                  setType("all");
                  setView("discover");
                }}
              >
                {c.discover}
              </Button>
            }
          />
        )
      )}
      {selected && (
        <Modal
          open
          title={selected.title}
          onClose={() => setDetail(null)}
          footer={
            <>
              {selected.remove && (
                <Button size="sm" disabled={busy} onClick={selected.remove}>
                  {c.uninstallProjectApp}
                </Button>
              )}
              {selected.actions.map((action) => (
                <Button
                  key={action.key}
                  size="sm"
                  disabled={action.disabled}
                  onClick={() => {
                    if (action.key === "open") setDetail(null);
                    action.onClick?.();
                  }}
                >
                  {action.label}
                </Button>
              ))}
            </>
          }
        >
          {cover(selected)}
          <p className="mt-4 text-sm">{selected.description}</p>
          <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-5 gap-y-2 text-sm">
            <dt className="text-fg-muted">{extension.provider}</dt>
            <dd>{distributionLabel(selected.provider)}</dd>
            {selected.publisher && <>
              <dt className="text-fg-muted">{extension.publisher}</dt><dd>{selected.publisher}</dd>
            </>}
            <dt className="text-fg-muted">{extension.applicationType}</dt>
            <dd>
              {labels[selected.type]}
              {selected.version ? " · v" + selected.version : ""}
            </dd>
            {selected.author && <><dt className="text-fg-muted">{S.plugins.fact.author}</dt><dd>{selected.author}</dd></>}
            {upstream && <><dt className="text-fg-muted">{extension.upstreamAuthors}</dt><dd>{upstream}</dd></>}
            {selected.license && <><dt className="text-fg-muted">{S.plugins.fact.license}</dt><dd>{selected.license}</dd></>}
            <dt className="text-fg-muted">{c.scope}</dt>
            <dd>{selected.scope}</dd>
            <dt className="text-fg-muted">{c.status}</dt>
            <dd>{selected.status}</dd>
            {selected.updateStatus && <><dt className="text-fg-muted">{S.skills.updateAction}</dt><dd>{selected.updateStatus}</dd></>}
            {selected.npmPackage && (
              <>
                <dt className="text-fg-muted">npm</dt>
                <dd className="break-all">{selected.npmPackage}</dd>
              </>
            )}
          </dl>
          {failure && <NoticeStrip tone="attention">{failure}</NoticeStrip>}
        </Modal>
      )}
      {review && (
        <ConfirmModal
          open
          title={reviewFrom ? sources.reviewUpdate : sources.review}
          tone="primary"
          onClose={() => setReview(null)}
          onConfirm={() => void approve(review)}
          confirmLabel={reviewFrom ? sources.approveUpdate : sources.approve}
          cancelLabel={S.common.cancel}
        >
          <p className="font-medium">{localizedAppTitle(review)}</p>
          <p className="mt-1 break-all font-mono text-xs">
            {review.migrationFrom && `${review.migrationFrom.id} · `}
            {review.package}
          </p>
          <p className="mt-1 font-mono text-xs tabular-nums">
            {reviewFrom ? extension.updateVersions(reviewFrom, review.version) : `v${review.version}`}
          </p>
          <p className="mt-1 break-all font-mono text-xs">{review.registry}</p>
          <p>{extension.provider} · {distributionLabel(review.provider)}</p>
          {review.publisher && <p>{extension.publisher} · {review.publisher}</p>}
          <p className="mt-3">{reviewFrom ? sources.updateExplanation : sources.addExplanation}</p>
        </ConfirmModal>
      )}
      {packages && (
        <Modal open title={c.hostPackages} onClose={() => setPackages(false)}>
          <PackageManager />
        </Modal>
      )}
      {systemReview && <SystemAppReleaseDialog review={systemReview} onClose={() => setSystemReview(null)} />}
    </PageFrame>
  );
}
