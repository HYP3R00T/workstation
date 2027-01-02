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
import { ActiveAgents } from "./abilities/active-agent.ts";
import { connectAgents } from "./abilities/agent-tools.ts";
import { AgentCatalog } from "./abilities/agents.ts";
import { Making } from "./abilities/making.ts";
import { Skills } from "./abilities/skills.ts";
import { ToolSwitches } from "./abilities/tool-switches.ts";
import { Changes } from "./changes/changes.ts";
import { History } from "./changes/history.ts";
import { FolderVersions } from "./changes/versions.ts";
import { CoordinatorProfiles } from "./coordinators/coordinator-profile.ts";
import { Coordinators } from "./coordinators/coordinators.ts";
import { DailyBrief } from "./coordinators/daily-brief.ts";
import { EditTurns } from "./coordinators/edit-turns.ts";
import { Notes } from "./coordinators/notes.ts";
import { OwnerHooks } from "./hooks/owner-hooks.ts";
import { connectAdmin } from "./host/admin-ops.ts";
import { BackgroundModel } from "./host/background-model.ts";
import {
  type HostEnv,
  hostEnv,
  openHooks,
  openMade,
  openRecord,
  openTasks,
} from "./host/env.ts";
import { openEngine, openingError, openWorkspace } from "./host/open.ts";
import { context } from "./host/part.ts";
import type { HostParts } from "./host/parts.ts";
import { Reports } from "./host/reports.ts";
import { WorkspaceStore } from "./host/store.ts";
import { FolderRules } from "./instructions/folder-rules.ts";
import { Instructions } from "./instructions/instructions.ts";
import { Prompt } from "./instructions/prompt.ts";
import { Habits } from "./learning/habits.ts";
import { MemoryReview } from "./learning/memory-review.ts";
import { Offers } from "./learning/offers.ts";
import { Proposals } from "./learning/proposals.ts";
import { WorkReview } from "./learning/work-review.ts";
import { Channels } from "./messages/channels.ts";
import { Messages } from "./messages/messages.ts";
import { ConversationSearch } from "./messages/search.ts";
import { SearchIndex } from "./messages/search-index.ts";
import type { ConversationOptions } from "./options.ts";
import { Inbox } from "./questions/inbox.ts";
import { Questions } from "./questions/questions.ts";
import { AfterSummary } from "./runs/after-summary.ts";
import { ProgramChange } from "./runs/change-program.ts";
import { BackgroundCommands } from "./runs/commands.ts";
import { Extras } from "./runs/extras.ts";
import { RunFailures } from "./runs/failures.ts";
import { ModelChoices } from "./runs/models.ts";
import { settledQuestions } from "./runs/recording.ts";
import { RunConfig } from "./runs/run-config.ts";
import { Runs } from "./runs/runs.ts";
import { StopAll } from "./runs/stop-all.ts";
import { Traces } from "./runs/traces.ts";
import { AnswerLog } from "./usage/answer-log.ts";
import { Answers } from "./usage/answers.ts";
import { SpendingLimits } from "./usage/spending.ts";
import { UsageTotals } from "./usage/usage.ts";
import { WorkDone } from "./usage/work-done.ts";
import { Handoffs } from "./workers/handoffs.ts";
import type { MergeRecovery } from "./workers/merge-recovery.ts";
import { mergeRecovery } from "./workers/merges.ts";
import { StudioWork } from "./workers/studio-work.ts";
import { Subagents } from "./workers/subagents.ts";
import { Team } from "./workers/team.ts";
import { WorkLedger } from "./workers/work-ledger.ts";
import { WorkerPlaces } from "./workers/worker-places.ts";
import { WorkerRuns } from "./workers/worker-runs.ts";
import { connectWorkers } from "./workers/worker-tools.ts";
import { Conversations } from "./workspace/conversations.ts";
import { Folders } from "./workspace/folders.ts";
import { Places } from "./workspace/places.ts";
import { Projects } from "./workspace/projects.ts";
import { Sandboxes } from "./workspace/sandboxes.ts";
import { Switches } from "./workspace/switches.ts";
import type { WorkspaceState } from "./workspace/workspace.ts";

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
  readonly team = new Team(this);
  readonly studioWork = new StudioWork(this);
  readonly questions = new Questions(this);
  readonly inbox = new Inbox(this);
  readonly runs = new Runs(this);
  readonly failures = new RunFailures(this);
  readonly answerLog = new AnswerLog(this);
  readonly editTurns = new EditTurns(this);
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
  readonly extras = new Extras(this);
  readonly afterSummary = new AfterSummary(this);
  readonly folderRules = new FolderRules(this);
  readonly program = new ProgramChange(this);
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
  readonly workDone = new WorkDone(this);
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
    this.answerLog.activity = options.activity;
    this.#reports = reports;
    this.#merges = mergeRecovery(this, options);
    // Tools are registered before there is a host and know nothing of it, so each offers a place that is filled here.
    connectAdmin(this, options);
    connectWorkers(this);
    connectAgents(this);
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
    const ended = this.failures.read(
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
    void this.answerLog.fill();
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
      ...this.models.startsShown(state),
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
