import { randomUUID } from "node:crypto";

export function projectAppAuthorizations(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS project_app_authorizations (
    project_id TEXT NOT NULL, project_created_at TEXT NOT NULL,
    agent_id TEXT NOT NULL, agent_created_at TEXT NOT NULL,
    app_id TEXT NOT NULL, revision TEXT NOT NULL,
    PRIMARY KEY(project_id, project_created_at, agent_id, agent_created_at, app_id)
  );
  CREATE TRIGGER IF NOT EXISTS revoke_uninstalled_project_app
    AFTER DELETE ON bundled_app_installs BEGIN
    DELETE FROM project_app_authorizations
      WHERE project_id=OLD.project_id AND project_created_at=OLD.project_created_at AND app_id=OLD.app_id;
  END;`);
  const find = db.prepare(`SELECT revision FROM project_app_authorizations
    WHERE project_id=? AND project_created_at=? AND agent_id=? AND agent_created_at=? AND app_id=?`);
  const insert = db.prepare("INSERT OR IGNORE INTO project_app_authorizations VALUES (?,?,?,?,?,?)");
  const remove = db.prepare(`DELETE FROM project_app_authorizations
    WHERE project_id=? AND project_created_at=? AND agent_id=? AND agent_created_at=? AND app_id=?`);
  const key = (scope, appId) => [scope.projectId, scope.createdAt, scope.agentId, scope.agentCreatedAt, appId];
  return {
    revision: (scope, appId) => find.get(...key(scope, appId))?.revision,
    grant: (scope, appId) => insert.run(...key(scope, appId), randomUUID()),
    revoke: (scope, appId) => remove.run(...key(scope, appId)),
  };
}
