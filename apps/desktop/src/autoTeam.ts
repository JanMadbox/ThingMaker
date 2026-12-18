/**
 * The auto team: helpers picked for a session instead of a saved team.
 *
 * For each kind of work (code, review, research, quick edits, interface
 * design, pictures) it takes the models that measure best for it among the
 * providers and accounts the person allows, weighed down by how much of each
 * account's plan is already used. The lead is whatever model the session
 * starts on; it reads each helper's note (what it is for and how it scored)
 * and chooses per task, and the host still spreads work by usage left.
 */
import { isLocalImageModel, type AccountView, type Combo, type Provider, type ProviderModel, type QuotaSnapshot, type WorkerSlot } from "@thingmaker/contracts";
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

export function buildAutoTeam({ catalogs, sources, quotas, lead }: { catalogs: Catalogs; sources: AutoSource[]; quotas: Partial<Record<Provider, QuotaSnapshot>>; lead: { provider: Provider; model?: string | null } }): Combo {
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
        if (rank === null || profile?.kind === "old") return [];
        // A provider that lists one entry per effort: the lowest for quick work, else the highest but one.
        const variant = group.variants.length ? group.variants[job === "quick" ? 0 : Math.max(0, group.variants.length - 2)] : undefined;
        const model = variant?.model ?? group.model;
        const effort = variant ? undefined : roleEffort(job === "quick" ? "quick" : null, model);
        const left = room(source, model);
        // Nearly spent accounts are left out; the rest lose up to half their score as they empty.
        if (left < 0.05) return [];
        // A review reads best from another provider than the lead's.
        const other = job === "reviewer" && source.provider !== lead.provider ? 1.1 : 1;
        return [{ source, model, ...(effort ? { effort } : {}), score: rank * (0.5 + 0.5 * left) * other }];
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

  return { workers, nativeSubagents: true };
}
