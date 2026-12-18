/**
 * What each model is good at, for the team editor's model boxes: a line on
 * what it is best at and a few scores.
 *
 * The numbers are not the providers' own. They are Artificial Analysis's
 * measurements (artificialanalysis.ai, independent; it runs every model
 * through the same harness), read on the date in `PROFILE_SOURCE`:
 *
 * - `intelligence`: its Intelligence Index (0 to 100), per effort level.
 * - `coding`: Terminal-Bench 4.1, the share of agentic terminal tasks solved,
 *   as Artificial Analysis ran it, at the model's highest effort.
 * - `speed`: output tokens per second.
 * - `cost`: dollars per benchmark task at the highest effort (API prices; a
 *   subscription does not bill this, but it tracks how fast a plan is spent).
 *
 * - `design` ("art" in the boxes) is the one number from elsewhere: arena.ai's
 *   WebDev leaderboard (blind human votes on which rendered result looks and
 *   works better), read 2026-12-18, at the effort arena.ai lists.
 *
 * Image models are rated apart (`artFor`): Artificial Analysis's text-to-image
 * arena, also blind votes.
 *
 * A model is matched by the words in its id and name, never by an exact id,
 * since each provider names the same model its own way (`opus`,
 * `claude-opus-5-5`, `gemini-4-neon-high`). A version that was not measured
 * shows its family's nearest measured one, and says which. A model nobody
 * measured has no profile and shows none.
 */

export const PROFILE_SOURCE = {
  name: "Artificial Analysis",
  url: "https://artificialanalysis.ai/leaderboards/models",
  /** When the numbers were read. */
  read: "2026-12-18",
} as const;

/** What a model's box says it is for; picks its icon. */
export type ProfileKind = "deep" | "allround" | "value" | "fast" | "web" | "facts" | "old";

export type ModelProfile = {
  /** The model as Artificial Analysis lists it: what the numbers are of. */
  rated: string;
  kind: ProfileKind;
  /** One line on what it is best at, from the numbers. Shown in English. */
  bestAt: string;
  /** Intelligence Index at the highest effort measured. */
  intelligence?: number;
  /** The same index per effort level, where it was measured. */
  byEffort?: Partial<Record<string, number>>;
  /** Terminal-Bench 4.1, percent solved. */
  coding?: number;
  /** Output tokens per second. */
  speed?: number;
  /** Dollars per task at the highest effort. */
  cost?: number;
  /** arena.ai WebDev score: how people rate the look of what it builds, in blind votes. Unset when not read. */
  design?: number;
  /** Superseded by a newer model of its family. */
  superseded?: boolean;
};

type Entry = ModelProfile & { family: RegExp; version?: RegExp };

// Newest first within a family: a version nobody measured falls back to the first of its family.
const ENTRIES: Entry[] = [
  { family: /fable/, version: /5[-. ]2/, rated: "Claude Fable 5.2", kind: "deep", bestAt: "Hardest problems and long agentic work. Slowest and priciest.", intelligence: 65, byEffort: { low: 54, medium: 56, high: 62, xhigh: 62, max: 65 }, coding: 61.6, speed: 109, cost: 26.54, design: 1817 },
  { family: /fable/, version: /5[-. ]1/, rated: "Claude Fable 5.1", kind: "old", bestAt: "Older Fable: scores lower than 5.2 and costs more.", intelligence: 50, coding: 53.5, speed: 90, cost: 10.85, superseded: true, design: 1743 },
  { family: /opus/, version: /5[-. ]5/, rated: "Claude Opus 5.5", kind: "allround", bestAt: "Strong all-rounder for code and planning at well under half Fable's cost.", intelligence: 59, byEffort: { low: 35, medium: 48, high: 52, xhigh: 58, max: 59 }, coding: 59.1, speed: 116, cost: 10.04, design: 1818 },
  { family: /sonnet/, version: /5[-. ]5/, rated: "Claude Sonnet 5.5", kind: "value", bestAt: "Everyday coding: near the top on terminal tasks at a mid price.", intelligence: 55, byEffort: { low: 26, medium: 31, high: 41, xhigh: 50, max: 55 }, coding: 65.2, speed: 149, cost: 10.02, design: 1771 },
  { family: /haiku/, version: /5[-. ]5/, rated: "Claude Haiku 5.5", kind: "fast", bestAt: "Fastest and cheapest Claude. Small, simple jobs; weak on hard tasks.", intelligence: 37, byEffort: { low: 19, medium: 25, high: 30, xhigh: 35, max: 37 }, coding: 33.3, speed: 260, cost: 1.87, design: 1595 },
  { family: /astra/, version: /6[-. ]3/, rated: "GPT-6.3 Astra", kind: "web", bestAt: "Web and front-end work; near the top overall at a quarter of Fable's cost.", intelligence: 64, byEffort: { low: 43, medium: 57, high: 61, xhigh: 62, max: 64 }, coding: 63.6, speed: 58, cost: 6.13, design: 1949 },
  { family: /astra/, version: /6[-. ]2/, rated: "GPT-6.2 Astra", kind: "web", bestAt: "Web and front-end work. Replaced by 6.3 Astra.", intelligence: 62, coding: 64.6, speed: 55, cost: 4.0, superseded: true, design: 1776 },
  { family: /sol/, version: /6[-. ]2/, rated: "GPT-6.2 Sol", kind: "value", bestAt: "Best value for coding: solid results at about a dollar a task.", intelligence: 57, byEffort: { low: 41, medium: 52, high: 55, xhigh: 56, max: 57 }, coding: 60.1, speed: 63, cost: 1.01, design: 1755 },
  { family: /sol/, version: /6[-. ]1/, rated: "GPT-6.1 Sol", kind: "old", bestAt: "Older Sol: slower than 6.2 Sol for the same price.", intelligence: 55, coding: 56.6, speed: 38, cost: 1.46, superseded: true, design: 1750 },
  { family: /terra/, version: /6[-. ]1/, rated: "GPT-6.1 Terra", kind: "facts", bestAt: "Budget mid-tier that sticks to the facts. Slow at high effort.", intelligence: 51, byEffort: { low: 29, medium: 38, high: 43, xhigh: 45, max: 51 }, coding: 56.6, speed: 55, cost: 0.96, design: 1692 },
  { family: /luna/, version: /6(?![-. ]\d)/, rated: "GPT-6 Luna", kind: "fast", bestAt: "Cheapest and quickest for small edits. Not for hard coding.", intelligence: 28, byEffort: { low: 10, medium: 18, high: 21, xhigh: 23, max: 28 }, coding: 12.6, speed: 142, cost: 0.2, design: 1580 },
  { family: /neon/, version: /4/, rated: "Gemini 4 Neon", kind: "allround", bestAt: "Google's best for coding agents: fast, and rarely makes things up.", intelligence: 62, byEffort: { low: 44, medium: 55, high: 60, xhigh: 62 }, coding: 65.2, speed: 122, cost: 6.44, design: 1758 },
  { family: /carbon/, version: /4/, rated: "Gemini 4 Carbon", kind: "deep", bestAt: "Top score on terminal tasks; slower than Neon.", intelligence: 60, byEffort: { low: 54, medium: 58, high: 60 }, coding: 66.2, speed: 81, cost: 7.76, design: 1758 },
  { family: /hydrogen/, version: /4/, rated: "Gemini 4 Hydrogen", kind: "fast", bestAt: "Fast and cheap, and rarely makes things up.", intelligence: 54, byEffort: { low: 27, medium: 41, high: 51, xhigh: 54 }, coding: 55.1, speed: 188, cost: 3.16, design: 1701 },
  // Only its arena.ai WebDev votes exist so far: Artificial Analysis has not measured it.
  { family: /helium/, rated: "Gemini 4 Helium", kind: "web", bestAt: "New and barely measured: only its web-design votes exist so far, where it beats Hydrogen.", design: 1755 },
  { family: /argon/, version: /4/, rated: "Gemini 4 Argon", kind: "facts", bestAt: "Most factually reliable. Weak on hard coding.", intelligence: 51, coding: 58.1, speed: 85, cost: 7.06, design: 1684 },
  { family: /flash/, version: /3[-. ]8/, rated: "Gemini 3.8 Flash", kind: "old", bestAt: "Older quick model. Replaced by Hydrogen.", intelligence: 31, byEffort: { low: 22, medium: 30, high: 31 }, coding: 18.2, speed: 127, cost: 3.02, superseded: true },
];

/** The best value of each score among the measured models: what a full bar is. */
const measured = (pick: (entry: Entry) => number | undefined) => ENTRIES.map(pick).filter((value): value is number => value !== undefined);
export const PROFILE_BEST = {
  intelligence: Math.max(...measured((entry) => entry.intelligence)),
  coding: Math.max(...measured((entry) => entry.coding)),
  speed: Math.max(...measured((entry) => entry.speed)),
  cheapest: Math.min(...measured((entry) => entry.cost)),
  dearest: Math.max(...measured((entry) => entry.cost)),
} as const;

/** arena.ai WebDev, 172 models: the top score, and the lowest one read (not confirmed as the last place). */
export const DESIGN_RANGE = { top: 1949, bottom: 1193 } as const;

/** Artificial Analysis text-to-image arena (AA-Image-T2I v2.1, 86 models), read 2026-12-18. */
export const IMAGE_RANGE = { top: 1266, bottom: 743 } as const;
const IMAGE_ELO: [RegExp, string, number][] = [
  [/flux.?2.*klein.*9b/, "FLUX.2 [klein] 9B", 929],
  [/flux.?2.*klein/, "FLUX.2 [klein] 4B", 835],
  [/z-?image.*turbo/, "Z-Image Turbo", 935],
];

/** How good an image model's pictures are, by blind votes; null when it was not rated. */
export function artFor(model: { id: string; name: string } | undefined): { rated: string; elo: number; fill: number } | null {
  if (!model) return null;
  const text = `${model.id} ${model.name}`.toLowerCase();
  const found = IMAGE_ELO.find(([pattern]) => pattern.test(text));
  if (!found) return null;
  return { rated: found[1], elo: found[2], fill: Math.max(0.04, (found[2] - IMAGE_RANGE.bottom) / (IMAGE_RANGE.top - IMAGE_RANGE.bottom)) };
}

/** What a model is good at; null when nobody measured it or its family. `exact` is false when the numbers are a sibling version's. */
export function profileFor(model: { id: string; name: string } | undefined): { profile: ModelProfile; exact: boolean } | null {
  if (!model) return null;
  // A local model is this computer's own, whatever its name resembles.
  if (model.id.startsWith("@")) return null;
  const text = `${model.id} ${model.name}`.toLowerCase();
  const family = ENTRIES.filter((entry) => entry.family.test(text));
  if (family.length === 0) return null;
  // The version is read after the family's word when it is there (`gpt-6.2-sol`
  // reads its own number, not another's), else anywhere in the text.
  const exact = family.find((entry) => entry.version?.test(text));
  const numbered = /\d/.test(text);
  if (exact) return { profile: exact, exact: true };
  // An alias with no number (`opus`, `sonnet`) is the provider's current one.
  return { profile: family[0] as Entry, exact: !numbered };
}

/** The effort a catalog entry is fixed to, when its id says so (`gemini-4-neon-high`). */
export function effortInId(id: string | undefined): string | undefined {
  return id ? /-(low|medium|high|xhigh|max)(?:\[.*\])?$/i.exec(id)?.[1]?.toLowerCase() : undefined;
}

export type ScoreRow = { key: "intelligence" | "coding" | "art" | "speed" | "cost"; value: string; /** 0 to 1: how full its bar is. For cost, fuller is cheaper. */ fill: number };

/** A profile as four scores, the intelligence one at `effort` when that effort was measured. */
export function scoreRows(profile: ModelProfile, effort?: string): { rows: ScoreRow[]; atEffort: string | null } {
  const at = effort ? profile.byEffort?.[effort.toLowerCase()] : undefined;
  const intelligence = at ?? profile.intelligence;
  const span = Math.log(PROFILE_BEST.dearest) - Math.log(PROFILE_BEST.cheapest);
  const clamp = (value: number) => Math.max(0.04, Math.min(1, value));
  const rows: ScoreRow[] = [];
  // Only what was measured: a model with one number shows one meter.
  if (intelligence !== undefined) rows.push({ key: "intelligence", value: String(intelligence), fill: clamp(intelligence / PROFILE_BEST.intelligence) });
  if (profile.coding !== undefined) rows.push({ key: "coding", value: `${Math.round(profile.coding)}%`, fill: clamp(profile.coding / PROFILE_BEST.coding) });
  if (profile.design !== undefined) rows.push({ key: "art", value: `${profile.design} Elo`, fill: clamp((profile.design - DESIGN_RANGE.bottom) / (DESIGN_RANGE.top - DESIGN_RANGE.bottom)) });
  if (profile.speed !== undefined) rows.push({ key: "speed", value: `${profile.speed} t/s`, fill: clamp(profile.speed / PROFILE_BEST.speed) });
  if (profile.cost !== undefined) rows.push({ key: "cost", value: `$${profile.cost < 10 ? profile.cost.toFixed(2) : Math.round(profile.cost)}`, fill: clamp((Math.log(PROFILE_BEST.dearest) - Math.log(profile.cost)) / span) });
  return { atEffort: at !== undefined && effort ? effort.toLowerCase() : null, rows };
}

const EFFORT_ORDER = ["low", "medium", "high", "xhigh", "max"];

/** One model a provider lists once per effort (`gemini-helium-low`, `gemini-helium-high`, …). */
export type EffortGroup<M> = { /** The model without its effort: what the box shows. */ model: M; /** Its catalog entry per effort, lowest first. Empty when the provider lists it once. */ variants: { effort: string; model: M }[] };

/**
 * A catalog with the entries that are one model at several efforts folded
 * into one, in the catalog's order. Only ids that end in an effort fold, and
 * only when at least two share what comes before it.
 */
export function groupEffortVariants<M extends { id: string; name: string }>(catalog: M[]): EffortGroup<M>[] {
  const base = (model: M) => {
    const effort = effortInId(model.id);
    return effort ? { key: model.id.slice(0, model.id.toLowerCase().lastIndexOf(`-${effort}`)), effort } : null;
  };
  const count = new Map<string, number>();
  for (const model of catalog) {
    const found = base(model);
    if (found) count.set(found.key, (count.get(found.key) ?? 0) + 1);
  }
  const groups = new Map<string, EffortGroup<M>>();
  const out: EffortGroup<M>[] = [];
  for (const model of catalog) {
    const found = base(model);
    if (!found || (count.get(found.key) ?? 0) < 2) {
      out.push({ model, variants: [] });
      continue;
    }
    let group = groups.get(found.key);
    if (!group) {
      group = { model: { ...model, id: found.key, name: model.name.replace(/\s*\((low|medium|high|xhigh|max)\)\s*$/i, "") }, variants: [] };
      groups.set(found.key, group);
      out.push(group);
    }
    group.variants.push({ effort: found.effort, model });
  }
  for (const group of groups.values()) group.variants.sort((a, b) => EFFORT_ORDER.indexOf(a.effort) - EFFORT_ORDER.indexOf(b.effort));
  return out;
}

/** One window of a provider's quota, as the provider names it. */
type Window = { kind: string; usedPercent?: number; windowMinutes?: number; resetsAt?: number };

/** How much of the plan is left for one model: the tightest of the windows that count against it. */
export type UsageLeft = { /** 0 to 100. */ percent: number; /** The window that binds, as the provider names it. */ kind: string; /** Unix seconds. */ resetsAt?: number };

/**
 * What is left of the subscription for `model`, from the provider's last
 * reading. A provider's windows do not all count against every model:
 * Claude has a week per model family beside the shared 5 hours and week
 * (`seven_day_opus`, …), and Antigravity keeps Gemini models and the others
 * (`3p-…`) apart. Null when there is no reading with percentages.
 */
export function usageLeft(provider: string, model: { id: string; name: string } | undefined, windows: Window[] | undefined): UsageLeft | null {
  if (!windows) return null;
  const text = `${model?.id ?? ""} ${model?.name ?? ""}`.toLowerCase();
  const counts = (kind: string) => {
    if (provider === "claude") {
      const family = /^seven_day_(.+)$/.exec(kind)?.[1];
      return family ? text.includes(family.replace(/_/g, " ")) || text.includes(family.replace(/_/g, "-")) : true;
    }
    if (provider === "gemini") return kind.startsWith("gemini-") === text.includes("gemini");
    return true;
  };
  let tightest: UsageLeft | null = null;
  for (const window of windows) {
    if (window.usedPercent === undefined || !counts(window.kind)) continue;
    const percent = Math.max(0, Math.min(100, 100 - window.usedPercent));
    if (!tightest || percent < tightest.percent) tightest = { percent, kind: window.kind, ...(window.resetsAt !== undefined ? { resetsAt: window.resetsAt } : {}) };
  }
  return tightest;
}

/** How the model list is ordered. */
export type ModelSort = "best" | "smart" | "fast" | "cheap";

/**
 * How well a model suits a sort, 0 to 1; null when what the sort needs was
 * not measured, which lists it last. "best" weighs the scores by what the
 * helper does (`role`: coder, artist, reviewer, researcher, quick; none for a lead).
 */
export function modelRank(profile: ModelProfile | undefined, sort: ModelSort, role: string | null): number | null {
  if (!profile) return null;
  const fills = Object.fromEntries(scoreRows(profile).rows.map((row) => [row.key, row.fill])) as Partial<Record<ScoreRow["key"], number>>;
  const mix = (weights: Partial<Record<ScoreRow["key"], number>>) => {
    let sum = 0;
    let total = 0;
    for (const [key, weight] of Object.entries(weights) as [ScoreRow["key"], number][]) {
      const fill = fills[key];
      if (fill === undefined) continue;
      sum += fill * weight;
      total += weight;
    }
    // A model missing most of what counts is not ranked on the little it has.
    const all = Object.values(weights).reduce((a, b) => a + (b ?? 0), 0);
    return total >= all / 2 ? sum / total : null;
  };
  if (sort === "smart") return fills.intelligence ?? null;
  if (sort === "fast") return fills.speed ?? null;
  if (sort === "cheap") return fills.cost ?? null;
  switch (role) {
    case "coder":
      return mix({ coding: 0.6, intelligence: 0.4 });
    case "artist":
      return mix({ art: 1 });
    case "reviewer":
      return mix({ intelligence: 0.7, coding: 0.3 });
    case "researcher":
      return mix({ intelligence: 0.7, speed: 0.3 });
    case "quick":
      return mix({ speed: 0.5, cost: 0.5 });
    default:
      return mix({ intelligence: 0.6, coding: 0.4 });
  }
}
