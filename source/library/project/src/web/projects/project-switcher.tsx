/**
 * The sidebar's Project switcher: the current Project's name as the trigger, every Project the
 * user belongs to as a radio row, then "New Project" and (with a Project open) its settings. The
 * two dialogs those rows open are mounted beside the dropdown, never inside it.
 */
import { useState } from "react";
import { useLocation, useNavigate } from "react-router";
import {
  Badge,
  Button,
  Dropdown,
  GlyphIcon,
  ICONS,
  MenuItem,
  MenuRadioItem,
  MenuSeparator,
  SidebarSwitcherButton,
} from "@prismshadow/penguin-ui";
import {
  S,
  projectDisplayName,
  useProject,
  useOpenProjectSettings,
  isAppCenterRoute,
  pluginCenterPath,
  projectAppCenterPath,
  showingPlugins,
} from "@prismshadow/penguin-web/internal";
import { CreateProjectDialog } from "./project-dialogs/create-project-dialog";
import { companyProjectPath, projectOrganizationPath } from "@prismshadow/penguin-library-organization/web/company/company-projects";

export function ProjectSwitcher({ onNavigate }: { onNavigate?: () => void } = {}) {
  const { projects, currentProject, setCurrentProjectId, reloadProjects } = useProject();
  const [projectOpen, setProjectOpen] = useState(false);
  const [createProjectOpen, setCreateProjectOpen] = useState(false);
  const openSettings = useOpenProjectSettings();
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const chooseProject = (id: string) => {
    if (!isAppCenterRoute(pathname)) return false;
    const target = projects.find((project) => project.projectId === id);
    if (!target || id === currentProject?.projectId) return true;
    void navigate(showingPlugins(pathname, search) ? pluginCenterPath(id) : projectAppCenterPath(target));
    onNavigate?.();
    return true;
  };
  const openProject = (id: string) => {
    const target = projects.find(project => project.projectId === id);
    if (target?.orgId || currentProject?.orgId) {
      void navigate(companyProjectPath(id));
      onNavigate?.();
    } else {
      setCurrentProjectId(id);
      void navigate(`/chat/new?project=${encodeURIComponent(id)}`);
    }
  };
  return (
    <>
      <Dropdown
        open={projectOpen}
        setOpen={setProjectOpen}
        className="min-w-0 flex-1"
        menuClass="left-0 right-0 top-full mt-1 origin-top"
        button={
          <SidebarSwitcherButton
            label={currentProject ? projectDisplayName(currentProject) : S.common.loading}
            onClick={() => setProjectOpen(!projectOpen)}
          />
        }
      >
        {/* Plain rows rather than a role="menu": the switcher's Project rows are named
            like its trigger, and both are reached as buttons. */}
        {projects.filter(p => !p.organizationHost && p.orgId === currentProject?.orgId).map((p) => (
          <MenuRadioItem
            key={p.projectId}
            label={<span className="font-sans">{projectDisplayName(p)}</span>}
            trailing={<Badge>{p.role}</Badge>}
            checked={p.projectId === currentProject?.projectId}
            onSelect={() => {
              if (!chooseProject(p.projectId)) {
                if (p.orgId) openProject(p.projectId);
                else setCurrentProjectId(p.projectId);
              }
              setProjectOpen(false);
            }}
          />
        ))}
        <MenuSeparator />
        <MenuItem
          glyph={ICONS.plus}
          label={S.project.create}
          onSelect={() => {
            setProjectOpen(false);
            setCreateProjectOpen(true);
          }}
        />
        {currentProject && (
          <MenuItem
            glyph={ICONS.gear}
            label={S.project.settings}
            onSelect={() => {
              setProjectOpen(false);
              openSettings("general");
            }}
          />
        )}
      </Dropdown>
      {currentProject?.orgId && (
        <Button size="icon" variant="ghost" className="shrink-0" title={S.company.backToOverview} aria-label={S.company.backToOverview}
          onClick={() => {
            void navigate(projectOrganizationPath(currentProject.orgId));
            onNavigate?.();
          }}>
          <GlyphIcon d={ICONS.arrowLeftCentered} />
        </Button>
      )}
      <CreateProjectDialog
        open={createProjectOpen}
        onClose={() => setCreateProjectOpen(false)}
        onCreated={(projectId) => {
          setCreateProjectOpen(false);
          void reloadProjects().then(() => openProject(projectId));
        }}
      />
    </>
  );
}
