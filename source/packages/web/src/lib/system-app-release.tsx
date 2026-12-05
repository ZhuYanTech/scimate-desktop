import { useRef, useState } from "react";
import { ConfirmModal, NoticeStrip, toastSuccess } from "@prismshadow/penguin-ui";
import { apiFetch } from "../api/client";
import { apiErrorText } from "./api-error";
import { S } from "./strings";
import { distributionLabel } from "./distribution-source";
import { useSystemPolicy, type SystemPackage, type SystemRelease } from "./system-policy";

export interface SystemReleaseReview {
  app: SystemPackage;
  release: SystemRelease;
  title: string;
}

export function SystemAppReleaseDialog({ review, onClose }: {
  review: SystemReleaseReview;
  onClose: () => void;
}) {
  const policy = useSystemPolicy();
  const writing = useRef(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const { app, release, title } = review;
  const update = app.version !== null;
  const confirm = async () => {
    if (writing.current) return;
    writing.current = true;
    setBusy(true);
    setFailure("");
    try {
      await apiFetch(`/api/system-apps/${encodeURIComponent(app.id)}/package`, {
        method: "PUT", server: null,
        body: { version: release.version, current: app.version, integrity: release.integrity },
      });
      await policy.refresh();
      try {
        localStorage.setItem("scimate.system-apps", String(Date.now()));
      } catch {}
      toastSuccess(`${title} · v${release.version}`);
      onClose();
    } catch (error) {
      setFailure(apiErrorText(error));
      void policy.refresh();
    } finally {
      writing.current = false;
      setBusy(false);
    }
  };
  return (
    <ConfirmModal
      open
      title={update ? S.appSources.reviewUpdate : S.extensionCenter.reviewSystemInstall}
      confirmLabel={update ? S.appSources.approveUpdate : S.extensionCenter.confirmSystemInstall}
      cancelLabel={S.common.cancel}
      tone="primary"
      busy={busy}
      onConfirm={() => void confirm()}
      onClose={() => { if (!writing.current) onClose(); }}
    >
      <p className="font-medium">{title}</p>
      <p className="break-all font-mono text-xs">{release.package}</p>
      <p className="font-mono text-xs tabular-nums">
        {app.version ? S.extensionCenter.updateVersions(app.version, release.version) : `v${release.version}`}
      </p>
      <p>{S.extensionCenter.provider} · {distributionLabel(release.provider)}</p>
      {release.publisher && <p>{S.extensionCenter.publisher} · {release.publisher}</p>}
      <p>{S.extensionCenter.systemReleaseScope}</p>
      {failure && <NoticeStrip tone="attention">{failure}</NoticeStrip>}
    </ConfirmModal>
  );
}
