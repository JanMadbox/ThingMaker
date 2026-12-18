/**
 * The auto team: helpers picked for a session instead of a saved team. They
 * wait on the team's bench, and join when the lead (or the person) brings
 * them in: a question the lead can answer alone starts nobody.
 *
 * For each kind of work (code, review, research, quick edits, interface
 * design, pictures) it takes the models that measure best for it among the
 * providers and accounts the person allows, weighed down by how much of each
 * account's plan is already used. The lead is whatever model the session
 * starts on; it reads each helper's note (what it is for and how it scored)
 * and chooses per task, and the host still spreads work by usage left.
 */
import { isLocalImageModel, type AccountView, type AutoTeam, type Combo, type Provider, type ProviderModel, type QuotaSnapshot, type WorkerSlot } from "@thingmaker/contracts";
import { groupEffortVariants, modelRank, profileFor, scoreRows, usageLeft } from "./modelProfiles";
import { LOCAL_ARTIST_NOTE } from "./localModels";
import { shortName, uniqueName } from "./team";
import { ROLE_CAPABILITIES, ROLE_NOTES, roleEffort, type Catalogs, type RoleId } from "./teamRoles";

/** One place helpers may run: a provider, or one account of it when it has several. */
export type AutoSource = { key: string; provider: Provider; account?: string; label?: string; active: boolean };

/** Readings of accounts that are not the active one, as the usage panel last fetched them (`provider:account`). */
export const otherAccountQuotas = new Map<string, QuotaSnapshot>();

/** Every provider that can run, split by account where it has more than one. */
export function autoSources(usable: readonly Provider[], accounts: Partial<Record<Provider, AccountView[]>>): AutoSource[] {
  return usable.flatMap((provider): AutoSource[] => {
    const own = (accounts[provider] ?? []).filter((account) => account.auth?.loggedIn !== false);
    if (own.length < 2) return [{ key: provider, provider, active: true }];
    return own.map((account) => ({ key: `${provider}:${account.id}`, provider, account: account.id, label: account.label || "Main", active: account.active }));
  });
}

/** The sources left once the ones the person switched off are taken out. */
export function allowedSources(sources: AutoSource[], off: readonly string[] | undefined): AutoSource[] {
  return sources.filter((source) => !off?.includes(source.key));
}

type Pick = { source: AutoSource; model: ProviderModel; effort?: string; score: number };

/** The kinds of work a helper is picked for. "ui" is the Artist's design half: a chat model that builds good-looking interfaces. */
type Job = Exclude<RoleId, "artist"> | "ui";
const JOBS: readonly Job[] = ["coder", "reviewer", "researcher", "quick", "ui"];
const JOB_NAME: Record<Job, string> = { coder: "Coder", reviewer: "Reviewer", researcher: "Researcher", quick: "Quick", ui: "Designer" };
const JOB_TAGS: Record<Job, string[]> = { coder: ROLE_CAPABILITIES.coder, reviewer: ROLE_CAPABILITIES.reviewer, researcher: ROLE_CAPABILITIES.researcher, quick: ROLE_CAPABILITIES.quick, ui: ["ui"] };
const JOB_NOTE: Record<Job, string> = { coder: ROLE_NOTES.coder, reviewer: ROLE_NOTES.reviewer, researcher: ROLE_NOTES.researcher, quick: ROLE_NOTES.quick, ui: "Interface and visual design in code" };

/** How many helpers one kind of work gets, and the most a team holds. */
const PER_JOB = 2;
const MOST = 8;

/** A model's measured scores in a few words, for the lead. English: the agent reads it. */
function scoresNote(model: ProviderModel, effort: string | undefined): string {
  const profile = profileFor(model)?.profile;
  if (!profile) return "";
  const words: Record<string, (value: string) => string> = {
    intelligence: (value) => `intelligence ${value}`,
    coding: (value) => `terminal coding ${value}`,
    art: (value) => `design ${value}`,
    speed: (value) => `${value} tokens/s`,
    cost: (value) => `${value} per task`,
  };
  return scoreRows(profile, effort).rows.map((row) => words[row.key]?.(row.value)).filter(Boolean).join(", ");
}

/** What the helpers are picked from: the models on offer, where they may run, and how much each account has left. */
export type AutoContext = { catalogs: Catalogs; sources: AutoSource[]; quotas: Partial<Record<Provider, QuotaSnapshot>>; lead: { provider: Provider; model?: string | null } };

/** The sources a team's filters leave: none the person switched off, and only this computer's when they asked for that. */
export function filteredSources(sources: AutoSource[], filter: AutoTeam | undefined): AutoSource[] {
  return allowedSources(sources, filter?.off).filter((source) => !filter?.localOnly || source.provider === "local");
}

/** Whether a helper may run under the filters: its provider, and its account when the provider has several. */
export function helperAllowed(worker: WorkerSlot, sources: AutoSource[], filter: AutoTeam | undefined): boolean {
  if (filter?.localOnly && worker.provider !== "local") return false;
  const own = sources.filter((source) => source.provider === worker.provider);
  // A provider that is not listed (signed out since) is not ruled out by a filter.
  if (own.length === 0) return true;
  const allowed = filteredSources(own, filter);
  return worker.account ? allowed.some((source) => !source.account || source.account === worker.account) : allowed.some((source) => source.active);
}

/** Two helpers that are the same seat: one model at one effort on one account. */
const seat = (worker: WorkerSlot) => `${worker.provider}|${worker.account ?? ""}|${worker.model ?? ""}|${worker.effort ?? ""}`;

/**
 * A team in auto mode: nobody on it yet, and the best helper for each kind of
 * work waiting on the bench. The lead answers alone until the work calls for
 * a helper, then brings one in; the person can too, from the Team panel.
 */
export function buildAutoTeam(context: AutoContext, filter: AutoTeam = {}): Combo {
  const bench = pickHelpers({ ...context, sources: filteredSources(context.sources, filter) }, filter.localOnly === true);
  return { workers: [], bench, nativeSubagents: true, auto: tidyFilter(filter) };
}

/** A filter as it is stored: nothing that is off left in. */
export function tidyFilter(filter: AutoTeam): AutoTeam {
  return { ...(filter.off?.length ? { off: [...filter.off] } : {}), ...(filter.localOnly ? { localOnly: true } : {}) };
}

/**
 * A session's team under new filters (or newer usage readings): helpers the
 * filters rule out leave the team, and the bench is picked again, without the
 * ones already on it. `auto` stays as the team has it.
 */
export function refreshTeam(combo: Combo, context: AutoContext, filter: AutoTeam): Combo {
  const workers = combo.workers.filter((worker) => helperAllowed(worker, context.sources, filter));
  const taken = new Set(workers.map(seat));
  const names = workers.map((worker) => worker.name);
  const bench: WorkerSlot[] = [];
  for (const candidate of pickHelpers({ ...context, sources: filteredSources(context.sources, filter) }, filter.localOnly === true)) {
    if (taken.has(seat(candidate))) continue;
    const name = uniqueName(candidate.name, names);
    names.push(name);
    bench.push({ ...candidate, name });
  }
  const { bench: _bench, ...rest } = combo;
  return { ...rest, workers, ...(bench.length ? { bench } : {}) };
}

/** A helper moved from the bench onto the team. */
export function hireHelper(combo: Combo, name: string): Combo {
  const helper = combo.bench?.find((entry) => entry.name === name);
  if (!helper) return combo;
  return { ...combo, workers: [...combo.workers, helper], bench: (combo.bench ?? []).filter((entry) => entry.name !== name) };
}

/** A helper taken off the team: back to the front of the bench, to be brought in again. */
export function dismissHelper(combo: Combo, name: string): Combo {
  const helper = combo.workers.find((entry) => entry.name === name);
  if (!helper) return combo;
  return { ...combo, workers: combo.workers.filter((entry) => entry.name !== name), bench: [helper, ...(combo.bench ?? [])] };
}

/** A team as it is saved for other conversations: its helpers, without the bench or the mode of this one. */
export function savedCombo(combo: Combo): Combo {
  const { bench: _bench, auto: _auto, ...rest } = combo;
  return rest;
}

/** The best helper for each kind of work among the sources, best of every kind first. */
export function pickHelpers({ catalogs, sources, quotas, lead }: AutoContext, unmeasuredLocal = false): WorkerSlot[] {
  /** 0 to 1: how much of the plan a model on this source still has; 1 when nobody has said. */
  const room = (source: AutoSource, model: ProviderModel): number => {
    const quota = source.active ? quotas[source.provider] : otherAccountQuotas.get(source.key);
    if (!quota) return 1;
    if (quota.status === "rejected") return 0;
    const left = usageLeft(source.provider, model, quota.windows);
    return left ? left.percent / 100 : 1;
  };
  const candidates = (job: Job): Pick[] =>
    sources.flatMap((source) => {
      // Helpers run as agents: no local chat-only or image models here, and nothing that bills beyond the plan.
      const offered = (catalogs[source.provider] ?? []).filter((model) => !model.needsCredits && (source.provider !== "local" || model.id.startsWith("@agent/")));
      return groupEffortVariants(offered).flatMap((group): Pick[] => {
        const profile = profileFor(group.model)?.profile;
        const rank = modelRank(profile, "best", job === "ui" ? "artist" : job);
        // A team of this computer's models only takes the ones nobody measured too: they are all it has.
        const known = rank ?? (unmeasuredLocal && source.provider === "local" ? 0.3 : null);
        if (known === null || profile?.kind === "old") return [];
        // A provider that lists one entry per effort: the lowest for quick work, else the highest but one.
        const variant = group.variants.length ? group.variants[job === "quick" ? 0 : Math.max(0, group.variants.length - 2)] : undefined;
        const model = variant?.model ?? group.model;
        const effort = variant ? undefined : roleEffort(job === "quick" ? "quick" : null, model);
        const left = room(source, model);
        // Nearly spent accounts are left out; the rest lose up to half their score as they empty.
        if (left < 0.05) return [];
        // A review reads best from another provider than the lead's.
        const other = job === "reviewer" && source.provider !== lead.provider ? 1.1 : 1;
        return [{ source, model, ...(effort ? { effort } : {}), score: known * (0.5 + 0.5 * left) * other }];
      });
    });

  const workers: WorkerSlot[] = [];
  const slotOf = new Map<string, WorkerSlot>();
  const add = (job: Job, pick: Pick) => {
    const key = `${pick.source.key}|${pick.model.id}|${pick.effort ?? ""}`;
    const tags = JOB_TAGS[job];
    const existing = slotOf.get(key);
    if (existing) {
      // One model picked for two kinds of work is one helper that does both.
      existing.capabilities = [...new Set([...existing.capabilities, ...tags])];
      existing.note = `${JOB_NOTE[job]}. ${existing.note ?? ""}`.trim();
      return;
    }
    if (workers.length >= MOST) return;
    const scores = scoresNote(pick.model, pick.effort);
    const worker: WorkerSlot = {
      name: uniqueName([JOB_NAME[job], shortName(pick.model), pick.source.label].filter(Boolean).join(" · "), workers.map((entry) => entry.name)),
      provider: pick.source.provider,
      model: pick.model.id,
      ...(pick.effort ? { effort: pick.effort } : {}),
      ...(pick.source.account ? { account: pick.source.account } : {}),
      capabilities: [...tags],
      note: `${JOB_NOTE[job]}.${scores ? ` Measured: ${scores}.` : ""}`,
    };
    slotOf.set(key, worker);
    workers.push(worker);
  };

  // The best of every kind first, then the runners-up, so a full team still covers everything.
  const ranked = JOBS.map((job) => {
    const all = candidates(job).sort((a, b) => b.score - a.score);
    const picked: Pick[] = [];
    for (const pick of all) {
      if (picked.length >= PER_JOB) break;
      // The second of a kind comes from somewhere else, so work can move when one account runs low.
      if (picked.some((before) => before.source.key === pick.source.key)) continue;
      picked.push(pick);
    }
    return { job, picked };
  });
  for (let round = 0; round < PER_JOB; round++) {
    for (const { job, picked } of ranked) {
      const pick = picked[round];
      if (pick) add(job, pick);
    }
  }

  // Pictures: Codex draws with its own image tool; a local image model is the free fallback.
  const codex = sources.find((source) => source.provider === "codex" && room(source, { id: "", name: "" } as ProviderModel) >= 0.05);
  if (codex) {
    const drawer = workers.find((worker) => worker.provider === "codex" && (worker.account ?? "") === (codex.account ?? ""));
    const model = (catalogs.codex ?? []).find((entry) => /luna/i.test(`${entry.id} ${entry.name}`) && !entry.needsCredits) ?? (catalogs.codex ?? []).find((entry) => entry.isDefault);
    if (drawer) {
      drawer.capabilities = [...new Set([...drawer.capabilities, "image"])];
      drawer.note = `${ROLE_NOTES.artist}. ${drawer.note ?? ""}`.trim();
    } else if (model) {
      const effort = roleEffort("artist", model);
      workers.push({ name: uniqueName(["Artist", shortName(model), codex.label].filter(Boolean).join(" · "), workers.map((entry) => entry.name)), provider: "codex", model: model.id, ...(effort ? { effort } : {}), ...(codex.account ? { account: codex.account } : {}), capabilities: ["image"], note: ROLE_NOTES.artist });
    }
  }
  const image = sources.some((source) => source.provider === "local") ? catalogs.local?.find((model) => isLocalImageModel(model.id)) : undefined;
  if (image) workers.push({ name: uniqueName(`Local Artist · ${image.name}`, workers.map((entry) => entry.name)), provider: "local", model: image.id, capabilities: ["image"], note: LOCAL_ARTIST_NOTE });

  return workers;
}
