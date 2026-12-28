// Durable's conversations, the workspace that files them into projects and sections, and the clients watching them.
//
// This file only puts the host together: each topic is one file in host/, and is reached by its name, as in
// `host.projects.createProject()` or `host.questions.answer()`.

import { dirname, join } from "node:path";
import type { CoreReport, Workspace } from "@workstation/protocol";
import { given } from "../base/shared/given.ts";
import { inBackground } from "../base/shared/in-background.ts";
import type { Pages } from "../computer/machine/pages.ts";
import type { Report } from "../models/engine/durable.ts";
import { ActiveAgents } from "./host/active-agent.ts";
import { AgentCatalog } from "./host/agents.ts";
import { Answers } from "./host/answers.ts";
import { BackgroundModel } from "./host/background-model.ts";
import { Changes } from "./host/changes.ts";
import { Channels } from "./host/channels.ts";
import { BackgroundCommands } from "./host/commands.ts";
import { Conversations } from "./host/conversations.ts";
import { CoordinatorProfiles } from "./host/coordinator-profile.ts";
import { Coordinators } from "./host/coordinators.ts";
import { DailyBrief } from "./host/daily-brief.ts";
import {
  type HostEnv,
  hostEnv,
  openHooks,
  openMade,
  openRecord,
  openTasks,
} from "./host/env.ts";
import { Folders } from "./host/folders.ts";
import { Habits } from "./host/habits.ts";
import { Handoffs } from "./host/handoffs.ts";
import { History } from "./host/history.ts";
import { Inbox } from "./host/inbox.ts";
import { Instructions } from "./host/instructions.ts";
import { Making } from "./host/making.ts";
import { MemoryReview } from "./host/memory-review.ts";
import { mergeRecovery } from "./host/merges.ts";
import { Messages } from "./host/messages.ts";
import { ModelChoices } from "./host/models.ts";
import { Notes } from "./host/notes.ts";
import { Offers } from "./host/offers.ts";
import { openEngine, openingError, openWorkspace } from "./host/open.ts";
import { OwnerHooks } from "./host/owner-hooks.ts";
import { context } from "./host/part.ts";
import type { HostParts } from "./host/parts.ts";
import { Places } from "./host/places.ts";
import { Projects } from "./host/projects.ts";
import { Prompt } from "./host/prompt.ts";
import { Proposals } from "./host/proposals.ts";
import { Questions } from "./host/questions.ts";
import { settledQuestions } from "./host/recording.ts";
import { RunConfig } from "./host/run-config.ts";
import { Runs } from "./host/runs.ts";
import { Sandboxes } from "./host/sandboxes.ts";
import { ConversationSearch } from "./host/search.ts";
import { Skills } from "./host/skills.ts";
import { SpendingLimits } from "./host/spending.ts";
import { StopAll } from "./host/stop-all.ts";
import { WorkspaceStore } from "./host/store.ts";
import { StudioWork } from "./host/studio-work.ts";
import { Subagents } from "./host/subagents.ts";
import { Switches } from "./host/switches.ts";
import { connectTools } from "./host/tool-slots.ts";
import { ToolSwitches } from "./host/tool-switches.ts";
import { Traces } from "./host/traces.ts";
import { UsageTotals } from "./host/usage.ts";
import { FolderVersions } from "./host/versions.ts";
import { WorkLedger } from "./host/work-ledger.ts";
import { WorkReview } from "./host/work-review.ts";
import { WorkerPlaces } from "./host/worker-places.ts";
import { WorkerRuns } from "./host/worker-runs.ts";
import type { MergeRecovery } from "./merge-recovery.ts";
import type { ConversationOptions } from "./options.ts";
import { Reports } from "./reports.ts";
import { SearchIndex } from "./search.ts";
import type { WorkspaceState } from "./workspace.ts";

/**
 * Durable's one store: the coordinator, every project's conversations, and the workspace document that files them.
 * Workspace changes run one at a time (host/store.ts), so each reads what the last one wrote.
 */
export class ConversationHost implements HostParts {
  readonly env: HostEnv;
  readonly store: WorkspaceStore;
  readonly projects = new Projects(this);
  readonly folders = new Folders(this);
  readonly conversations = new Conversations(this);
  readonly coordinators = new Coordinators(this);
  readonly work = new WorkLedger(this);
  readonly handoffs = new Handoffs(this);
  readonly studioWork = new StudioWork(this);
  readonly questions = new Questions(this);
  readonly inbox = new Inbox(this);
  readonly runs = new Runs(this);
  readonly answers = new Answers(this);
  readonly history = new History(this);
  readonly places = new Places(this);
  readonly sandboxes = new Sandboxes(this);
  readonly spending = new SpendingLimits(this);
  readonly workerRuns = new WorkerRuns(this);
  readonly workerPlaces = new WorkerPlaces(this);
  readonly stopAll = new StopAll(this);
  readonly traces = new Traces(this);
  readonly changes = new Changes(this);
  readonly versions = new FolderVersions(this);
  readonly notes = new Notes(this);
  readonly review = new MemoryReview(this);
  readonly proposals = new Proposals(this);
  readonly workReview = new WorkReview(this);
  readonly dailyBrief = new DailyBrief(this);
  readonly offers = new Offers(this);
  readonly background = new BackgroundModel(this);
  readonly hooks = new OwnerHooks(this);
  readonly habits = new Habits(this);
  readonly commands = new BackgroundCommands(this);
  readonly coordinatorFiles = new CoordinatorProfiles(this);
  readonly models = new ModelChoices(this);
  readonly instructions = new Instructions(this);
  readonly config = new RunConfig(this);
  readonly switches = new Switches(this);
  readonly tools = new ToolSwitches(this);
  readonly skills = new Skills(this);
  readonly making = new Making(this);
  readonly agents = new AgentCatalog(this);
  readonly activeAgent = new ActiveAgents(this);
  readonly prompt = new Prompt(this);
  readonly channels = new Channels(this);
  readonly subagents = new Subagents(this);
  readonly messages = new Messages(this);
  readonly usage = new UsageTotals(this);
  readonly search = new ConversationSearch(this);
  readonly #merges: MergeRecovery;
  readonly #reports: Reports;

  /** The web pages agents have open. */
  get pages(): Pages {
    return this.env.tools.pages;
  }

  private constructor(
    env: HostEnv,
    state: WorkspaceState,
    options: ConversationOptions,
    reports: Reports,
  ) {
    this.env = env;
    this.store = new WorkspaceStore(this, state);
    this.runs.activityLog = options.activity;
    this.#reports = reports;
    this.#merges = mergeRecovery(this, options);
    connectTools(this, options);
    if (options.machineHome !== undefined)
      this.changes.start(options.machineHome);
  }

  static async open(options: ConversationOptions): Promise<ConversationHost> {
    let host: ConversationHost | undefined;
    const reports = new Reports();
    const onReport = (report: Report) => {
      options.log.error(`durable reported ${report.kind}`, {
        error: report.error,
      });
      host?.warned(reports.add(report));
      host?.store.publish();
    };
    let close: (() => Promise<void>) | undefined;
    try {
      const engine = await openEngine(options, () => host, onReport);
      close = () => engine.harness.close(context);
      const state = await openWorkspace(engine.harness, options);
      const search = new SearchIndex(
        options.searchPath ??
          join(dirname(options.storagePath), "search.sqlite"),
        options.meaningPath,
      );
      const record = openRecord(options);
      const env = hostEnv(
        options,
        {
          ...engine,
          search,
          record,
          tasks: await openTasks(options),
          hooks: await openHooks(options, record),
          ...(await openMade(options, engine.tools, () => host, record)),
        },
        () => host?.store.state ?? state,
      );
      host = new ConversationHost(env, state, options, reports);
      await host.#start(options.resume !== false, options.machineHome);
      return host;
    } catch (error) {
      await close?.().catch(() => {});
      throw openingError(error, options.storagePath);
    }
  }

  async #start(resume: boolean, machineHome?: string): Promise<void> {
    this.places.start(machineHome);
    await this.sandboxes.start(machineHome);
    await this.coordinatorFiles.syncCoordinator();
    await this.coordinatorFiles.takeOldTexts();
    await this.runs.watchBusy();
    await this.work.reconcileStandalone();
    const ended = this.runs.readFailures(
      this.store.state.conversations
        .map((conversation) => conversation.id)
        .filter((id) => !this.runs.busy.has(id)),
    );
    await this.commands.start();
    // Before a call that the last process left unfinished looks for its tool.
    await this.making.readTools();
    // Continue whatever the last process left unfinished, such as an answer a crash cut off.
    if (resume) {
      this.env.harness.resume();
      this.#merges.start();
      this.offers.start();
      this.dailyBrief.start();
    }
    inBackground(
      ended.then((found) => this.work.closeEndedWorkers(found)),
      this.env.log,
      "close the work of ended workers",
    );
    void this.runs.fillActivity();
    this.answers.know();
    const note = settledQuestions(this);
    note();
    this.store.workspaceClients.add(note);
    this.history.start(machineHome);
  }

  /** Keeps a report where agents can look it up, also after the owner cleared it. */
  warned(report: CoreReport): void {
    this.env.record.warn({
      ...report,
      message: this.history.clean(report.message),
    });
  }

  /** The workspace as every client sees it. */
  workspace(): Workspace {
    const state = this.store.state;
    return {
      coordinator: this.store.coordinatorId,
      profile: state.profile,
      projects: state.projects,
      sections: state.sections,
      conversations: state.conversations.map((conversation) =>
        this.conversations.info(state, conversation),
      ),
      ...(this.runs.tasks.length === 0 ? {} : { tasks: this.runs.tasks }),
      ...(this.#reports.items.length === 0
        ? {}
        : { reports: [...this.#reports.items] }),
      ...(state.inbox === undefined || state.inbox.length === 0
        ? {}
        : { inbox: state.inbox.map(({ key: _key, ...item }) => item) }),
      ...(state.notes === undefined || state.notes.length === 0
        ? {}
        : { notes: state.notes }),
      ...given({ personalization: state.personalization }),
      ...this.questions.questionsShown(state),
      ...this.work.workShown(state),
      ...this.spending.shown(),
      ...this.env.claude?.plans?.shown(),
      ...this.proposals.shown(state),
    };
  }

  clearReports(): void {
    this.#reports.clear();
    this.store.publish();
  }

  async close(): Promise<void> {
    this.offers.stop();
    this.dailyBrief.stop();
    await this.#merges.stop();
    this.store.workspaceClients.clear();
    await this.runs.graph?.stop();
    await this.channels.closeAll();
    await this.store.queue;
    await this.changes.close();
    await this.history.close();
    this.env.search.close();
    this.places.stop();
    await this.sandboxes.stop();
    await this.env.hooks.close();
    await this.env.servers.close();
    this.env.tools.waits.close();
    await this.env.tools.commands.close();
    await this.env.tools.pages.closeAll();
    await this.env.harness.close(context);
    this.env.record.close();
  }
}
