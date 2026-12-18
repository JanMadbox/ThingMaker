import { describe, expect, it } from "vitest";
import type { ProviderModel, QuotaSnapshot } from "@thingmaker/contracts";
import { allowedSources, autoSources, buildAutoTeam, dismissHelper, helperAllowed, hireHelper, refreshTeam, savedCombo } from "./autoTeam";

const model = (id: string, name: string, efforts: string[] = ["low", "medium", "high"]): ProviderModel => ({ id, name, needsCredits: false, efforts, inputImage: true, isDefault: false });
const catalogs = {
  claude: [model("opus", "Opus 5.5"), model("sonnet", "Sonnet 5.5"), model("haiku", "Haiku 5.5")],
  codex: [model("gpt-6.1-sol", "GPT-6.1 Sol"), model("gpt-6-luna", "GPT-6 Luna")],
};
const account = (id: string, label: string, active: boolean) => ({ id, provider: "claude" as const, label, isDefault: active, active });
const quota = (provider: "claude" | "codex", used: number): QuotaSnapshot => ({ provider, status: "allowed", windows: [{ kind: "seven_day", usedPercent: used }], plan: null, observedAtUnixMs: 1 }) as unknown as QuotaSnapshot;

describe("the auto team", () => {
  it("lists a provider once, or once per account when it has several", () => {
    const sources = autoSources(["claude", "codex"], { claude: [account("default", "Work", true), account("p1", "Personal", false)] });
    expect(sources.map((source) => source.key)).toEqual(["claude:default", "claude:p1", "codex"]);
    expect(allowedSources(sources, ["claude:p1"]).map((source) => source.key)).toEqual(["claude:default", "codex"]);
  });

  it("covers every kind of work from the allowed providers, with what each helper is for", () => {
    const sources = autoSources(["claude", "codex"], {});
    const team = buildAutoTeam({ catalogs, sources, quotas: {}, lead: { provider: "claude", model: "opus" } });
    const tags = new Set(team.bench!.flatMap((worker) => worker.capabilities));
    for (const tag of ["code", "review", "research", "fast", "image"]) expect(tags.has(tag), tag).toBe(true);
    expect(team.bench!.length).toBeLessThanOrEqual(10);
    expect(new Set(team.bench!.map((worker) => worker.name)).size).toBe(team.bench!.length);
    expect(team.bench!.every((worker) => worker.note)).toBe(true);
    // Pictures go to Codex, which has the image tool.
    expect(team.bench!.find((worker) => worker.capabilities.includes("image"))?.provider).toBe("codex");
  });

  it("uses only what is allowed, and names the account a helper runs on", () => {
    const sources = autoSources(["claude", "codex"], { claude: [account("default", "Work", true), account("p1", "Personal", false)] });
    const team = buildAutoTeam({ catalogs, sources, quotas: {}, lead: { provider: "claude", model: "opus" } }, { off: ["codex", "claude:default"] });
    expect(team.auto).toEqual({ off: ["codex", "claude:default"] });
    expect(team.bench!.length).toBeGreaterThan(0);
    expect(team.bench!.every((worker) => worker.provider === "claude" && worker.account === "p1")).toBe(true);
    expect(team.bench![0]?.name).toContain("Personal");
  });

  it("leaves out a provider that is spent, and prefers the one with room", () => {
    const sources = autoSources(["claude", "codex"], {});
    const spent = buildAutoTeam({ catalogs, sources, quotas: { claude: quota("claude", 99) }, lead: { provider: "claude", model: "opus" } });
    expect(spent.bench!.every((worker) => worker.provider === "codex")).toBe(true);
    const fresh = buildAutoTeam({ catalogs, sources, quotas: {}, lead: { provider: "claude", model: "opus" } });
    expect(fresh.bench!.some((worker) => worker.provider === "claude")).toBe(true);
  });

  it("starts with nobody on the team: the helpers wait on the bench until one is brought in", () => {
    const sources = autoSources(["claude", "codex"], {});
    const context = { catalogs, sources, quotas: {}, lead: { provider: "claude" as const, model: "opus" } };
    const team = buildAutoTeam(context);
    expect(team.workers).toEqual([]);
    expect(team.auto).toEqual({});
    const first = team.bench![0]!;
    const hired = hireHelper(team, first.name);
    expect(hired.workers.map((worker) => worker.name)).toEqual([first.name]);
    expect(hired.bench!.some((worker) => worker.name === first.name)).toBe(false);
    // Sent back, it is the first to be offered again.
    const back = dismissHelper(hired, first.name);
    expect(back.workers).toEqual([]);
    expect(back.bench![0]!.name).toBe(first.name);
    expect(hireHelper(team, "nobody")).toBe(team);
  });

  it("applies new filters to a running team: ruled-out helpers leave, the bench is picked again without the ones on it", () => {
    const sources = autoSources(["claude", "codex"], {});
    const context = { catalogs, sources, quotas: {}, lead: { provider: "claude" as const, model: "opus" } };
    let team = buildAutoTeam(context);
    const claude = team.bench!.find((worker) => worker.provider === "claude")!;
    const codex = team.bench!.find((worker) => worker.provider === "codex")!;
    team = hireHelper(hireHelper(team, claude.name), codex.name);
    const filtered = refreshTeam(team, context, { off: ["codex"] });
    expect(filtered.workers.map((worker) => worker.name)).toEqual([claude.name]);
    expect(filtered.bench!.every((worker) => worker.provider === "claude")).toBe(true);
    expect(filtered.bench!.some((worker) => worker.model === claude.model && worker.effort === claude.effort)).toBe(false);
    expect(filtered.auto).toEqual({});
    const names = [...filtered.workers, ...filtered.bench!].map((worker) => worker.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it("keeps only this computer's models when asked to", () => {
    const local = { ...catalogs, local: [model("@agent/opencode/qwen3-coder", "Qwen3 Coder", [])] };
    const sources = autoSources(["claude", "codex", "local"], {});
    const context = { catalogs: local, sources, quotas: {}, lead: { provider: "claude" as const, model: "opus" } };
    const team = buildAutoTeam(context, { localOnly: true });
    expect(team.auto).toEqual({ localOnly: true });
    expect(team.bench!.length).toBeGreaterThan(0);
    expect(team.bench!.every((worker) => worker.provider === "local")).toBe(true);
    const cloud = buildAutoTeam(context).bench!.find((worker) => worker.provider === "codex")!;
    expect(helperAllowed(cloud, sources, { localOnly: true })).toBe(false);
    expect(helperAllowed(cloud, sources, { off: ["claude"] })).toBe(true);
  });

  it("saves a team without this conversation's bench or mode", () => {
    const sources = autoSources(["claude", "codex"], {});
    const team = buildAutoTeam({ catalogs, sources, quotas: {}, lead: { provider: "claude", model: "opus" } });
    const saved = savedCombo(hireHelper(team, team.bench![0]!.name));
    expect(Object.keys(saved).sort()).toEqual(["nativeSubagents", "workers"]);
    expect(saved.workers).toHaveLength(1);
  });
});
