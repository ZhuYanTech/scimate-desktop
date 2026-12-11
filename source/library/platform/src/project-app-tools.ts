import { randomUUID } from "node:crypto";
import { request } from "node:http";
import type { Access, AgentIndex } from "@prismshadow/penguin-library-project";
import type { AgentProjectAppsResponse } from "@prismshadow/penguin-library-plugin/types";
import type { PendingApproval, ProjectAppSelection, RuntimeEntry } from "@prismshadow/penguin-library-session";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import type { ApproveFn, ControlEnvContext, HostedTools, ToolDefinition } from "@prismshadow/penguin-core";

type Call = Parameters<ApproveFn>[0];
type Draft = Extract<NonNullable<PendingApproval["reason"]>, { kind: "project_app_write" }>["draft"];
type AgentScope = Pick<ControlEnvContext, "projectId" | "agentId"> &
  { userId: string; createdAt: string; agentCreatedAt: string };
type Scope = AgentScope & { sessionId: string; selection?: ProjectAppSelection };
interface Offer extends ToolDefinition {
  access: "read" | "write";
  binding: { appId: string; name: string; hash: string; generation: string; membership: string; authorization: string };
}
interface Proposal {
  entry: RuntimeEntry;
  scope: Scope;
  offer: Offer;
  draft: Draft;
  receipt: string;
  expiresAt: number;
  outcome?: unknown;
  writing?: Promise<unknown>;
}

const lifetime = 10 * 60_000;
const owns = (name: string) => name.startsWith("app_");
const unavailable = () => new HttpError(404, "app_tool_unavailable", "Application tool or approval is no longer available.");
const keyOf = (sessionId: string, toolCallId: string) => JSON.stringify([sessionId, toolCallId]);

/** Per-process bridge. Coordinates and the acting member come only from the native Session. */
export class ProjectAppToolRuntime {
  private readonly offers = new WeakMap<RuntimeEntry, Map<string, Offer>>();
  private readonly proposals = new Map<string, Proposal>();

  constructor(private readonly access: Access, private readonly agents: AgentIndex,
    private readonly port: number, private readonly secret: string) {}

  static fromEnvironment(access: Access, agents: AgentIndex): ProjectAppToolRuntime | undefined {
    const port = Number(process.env.PENGUIN_SCIMATE_TOOL_PORT);
    const secret = process.env.PENGUIN_SCIMATE_TOOL_SECRET ?? "";
    return Number.isInteger(port) && port > 0 && port <= 65535 && /^[0-9a-f]{64}$/.test(secret)
      ? new ProjectAppToolRuntime(access, agents, port, secret) : undefined;
  }

  private agentScope(userId: string, projectId: string, agentId: string): AgentScope | null {
    const project = this.access.find(userId, projectId);
    if (!project) return null;
    const agent = this.agents.list(projectId).find((item) => item.agentId === agentId);
    return agent ? { userId, projectId, agentId, createdAt: project.createdAt, agentCreatedAt: agent.createdAt } : null;
  }

  async manage(userId: string, projectId: string, agentId: string, operation: "authorizations" | "grant" | "revoke", appId?: string) {
    const scope = this.agentScope(userId, projectId, agentId);
    if (!scope) throw unavailable();
    return this.bridge<AgentProjectAppsResponse | { authorized: boolean }>({ scope, operation, appId });
  }

  async select(userId: string, row: ControlEnvContext, appId: string): Promise<ProjectAppSelection> {
    const scope = this.agentScope(userId, row.projectId, row.agentId);
    if (!scope) throw unavailable();
    return this.bridge<ProjectAppSelection>({ scope: { ...scope, sessionId: row.sessionId }, operation: "select", appId });
  }

  private scope(entry: RuntimeEntry): Scope | null {
    const userId = entry.runDriver;
    if (!userId || entry.abort?.signal.aborted) return null;
    const scope = this.agentScope(userId, entry.projectId, entry.agentId);
    return scope && { ...scope, sessionId: entry.sessionId,
      ...(entry.projectAppSelection ? { selection: entry.projectAppSelection } : {}) };
  }

  private sameAgent(scope: AgentScope): boolean {
    const current = this.agentScope(scope.userId, scope.projectId, scope.agentId);
    return current?.createdAt === scope.createdAt && current.agentCreatedAt === scope.agentCreatedAt;
  }

  private bridge<T>(body: object, signal?: AbortSignal): Promise<T> {
    return new Promise((resolve, reject) => {
      const bytes = JSON.stringify(body);
      const req = request({
        host: "127.0.0.1", port: this.port, path: "/api/internal/project-app-tools", method: "POST",
        headers: { "content-type": "application/json", "content-length": Buffer.byteLength(bytes), "x-scimate-app-tool": this.secret },
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(8000)]) : AbortSignal.timeout(8000),
      }, (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > 512 * 1024) req.destroy(new Error("Application response exceeds its limit."));
          else chunks.push(chunk);
        });
        res.on("error", reject);
        res.on("end", () => {
          try {
            const reply = JSON.parse(Buffer.concat(chunks).toString());
            if (res.statusCode === 200) resolve(reply as T);
            else reject(new HttpError(res.statusCode ?? 502, reply.error?.code ?? "app_tool_failed",
              reply.error?.message ?? "Application tool failed."));
          } catch (error) {
            reject(error);
          }
        });
      });
      req.on("error", reject);
      req.end(bytes);
    });
  }

  provider(context: ControlEnvContext, current: () => RuntimeEntry | undefined): HostedTools {
    const entryInScope = () => {
      const entry = current();
      return entry?.sessionId === context.sessionId && entry.projectId === context.projectId &&
        entry.agentId === context.agentId ? entry : undefined;
    };
    return {
      owns,
      list: async () => {
        const entry = entryInScope();
        if (!entry) return [];
        this.offers.delete(entry);
        const scope = this.scope(entry);
        if (!scope) return [];
        try {
          const offers = await this.bridge<Offer[]>({ scope, operation: "list" }, entry.abort?.signal);
          if (entry.runDriver !== scope.userId) return [];
          this.offers.set(entry, new Map(offers.map((tool) => [tool.name, tool])));
          return offers.map(({ name, description, parameters, access }) => ({
            name, description, ...(parameters && { parameters }), permission: access === "read" ? "r" : "rw",
            maxOutputLength: 32000,
          }));
        } catch {
          // An unavailable application subsystem leaves ordinary Session tools available.
          return [];
        }
      },
      execute: async (name, input, callId, signal) => {
        try {
          const entry = entryInScope();
          const scope = entry && this.scope(entry);
          const offer = entry && this.offers.get(entry)?.get(name);
          if (!entry || !scope || !offer || signal?.aborted) throw unavailable();
          const proposal = this.proposals.get(keyOf(context.sessionId, callId));
          let result: unknown;
          if (offer.access === "read") {
            result = await this.bridge({ scope, binding: offer.binding, operation: "read", input }, signal);
          } else {
            if (proposal?.entry !== entry || proposal.scope.userId !== scope.userId ||
                proposal.offer !== offer || proposal.outcome === undefined) throw unavailable();
            await this.bridge({ scope, binding: offer.binding, operation: "validate" }, signal);
            result = proposal.outcome;
          }
          return { output: JSON.stringify(result), ok: true };
        } catch (error) {
          return { output: error instanceof HttpError ? error.message : "Application tool is unavailable.", ok: false };
        }
      },
    };
  }

  owns(name: string): boolean { return owns(name); }

  async approve(entry: RuntimeEntry, toolCall: Call, normal: () => ReturnType<ApproveFn>,
    publish: (pending: PendingApproval) => void, deniedByMode: () => boolean): ReturnType<ApproveFn> {
    const { name, tool_call_id: id, arguments: args } = toolCall.payload;
    const scope = this.scope(entry);
    const offer = this.offers.get(entry)?.get(name);
    if (!scope || !offer || toolCall.origin?.length || deniedByMode()) return "deny";
    if (offer.access === "read") return normal();
    const key = keyOf(entry.sessionId, id);
    if (this.proposals.has(key) || this.proposals.size >= 512) return "deny";
    let draft: Draft;
    try {
      if (Buffer.byteLength(args) > 12000) return "deny";
      draft = await this.bridge<Draft>({ scope, operation: "prepare", binding: offer.binding, input: JSON.parse(args) }, entry.abort?.signal);
    } catch {
      return "deny";
    }
    if (this.scope(entry)?.userId !== scope.userId || !this.sameAgent(scope) || deniedByMode()) return "deny";
    const proposal = { entry, scope, offer, draft, receipt: randomUUID(), expiresAt: Date.now() + lifetime };
    const reason = { kind: "project_app_write", draft } as const;
    const waiting = entry.approvals.wait(toolCall, reason);
    this.proposals.set(key, proposal);
    const timer = setTimeout(() => entry.approvals.decide(id, "deny"), lifetime);
    timer.unref();
    publish({ toolCall, reason });
    try {
      return await waiting;
    } finally {
      clearTimeout(timer);
      if (!("outcome" in proposal)) this.proposals.delete(key);
      else {
        // Retain the same receipt for retries across turns, with a bounded process cache.
        const retire = setTimeout(() => this.proposals.delete(key), lifetime);
        retire.unref();
      }
    }
  }

  async decide(sessionId: string, id: string, decision: "allow" | "deny", interactiveUser: string | undefined,
    deniedByMode: () => boolean): Promise<{ handled: true; result?: unknown } | undefined> {
    const proposal = this.proposals.get(keyOf(sessionId, id));
    if (!proposal) return;
    const { entry, scope, offer, draft, receipt } = proposal;
    if (interactiveUser !== scope.userId)
      throw new HttpError(403, "app_tool_confirmer_required", "Confirm this write from the signed-in conversation that requested it.");
    if (!this.sameAgent(scope) || deniedByMode() ||
        (proposal.outcome === undefined && (this.scope(entry)?.userId !== scope.userId || Date.now() >= proposal.expiresAt))) {
      entry.approvals.decide(id, "deny");
      throw unavailable();
    }
    if (decision === "deny") {
      if (proposal.writing || proposal.outcome !== undefined)
        throw new HttpError(409, "app_tool_already_confirmed", "The write has already been confirmed.");
      if (!entry.approvals.decide(id, "deny")) throw unavailable();
      return { handled: true };
    }
    // The first successful request commits the exact preview. Concurrent requests share it.
    // A retry after completion asks the gateway for the same receipt and rechecks lifecycle/role.
    proposal.writing ??= this.bridge({ scope, binding: offer.binding, operation: "write", input: draft.fields, call: receipt })
      .then((result) => {
        proposal.outcome = result;
        entry.approvals.decide(id, "allow");
        return result;
      }).catch((error) => {
        if (error instanceof HttpError && error.status < 500) entry.approvals.decide(id, "deny");
        throw error instanceof HttpError ? error : new HttpError(503, "app_tool_unavailable", "Application connection failed. Retry confirmation.");
      }).finally(() => { delete proposal.writing; });
    return { handled: true, result: await proposal.writing };
  }
}
