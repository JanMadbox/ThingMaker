import { describe, expect, it } from "vitest";
import type { ProviderModel, QuotaSnapshot } from "@thingmaker/contracts";
import { allowedSources, autoSources, buildAutoTeam } from "./autoTeam";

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
    const tags = new Set(team.workers.flatMap((worker) => worker.capabilities));
    for (const tag of ["code", "review", "research", "fast", "image"]) expect(tags.has(tag), tag).toBe(true);
    expect(team.workers.length).toBeLessThanOrEqual(10);
    expect(new Set(team.workers.map((worker) => worker.name)).size).toBe(team.workers.length);
    expect(team.workers.every((worker) => worker.note)).toBe(true);
    // Pictures go to Codex, which has the image tool.
    expect(team.workers.find((worker) => worker.capabilities.includes("image"))?.provider).toBe("codex");
  });

  it("uses only what is allowed, and names the account a helper runs on", () => {
    const sources = allowedSources(autoSources(["claude", "codex"], { claude: [account("default", "Work", true), account("p1", "Personal", false)] }), ["codex", "claude:default"]);
    const team = buildAutoTeam({ catalogs, sources, quotas: {}, lead: { provider: "claude", model: "opus" } });
    expect(team.workers.length).toBeGreaterThan(0);
    expect(team.workers.every((worker) => worker.provider === "claude" && worker.account === "p1")).toBe(true);
    expect(team.workers[0]?.name).toContain("Personal");
  });

  it("leaves out a provider that is spent, and prefers the one with room", () => {
    const sources = autoSources(["claude", "codex"], {});
    const spent = buildAutoTeam({ catalogs, sources, quotas: { claude: quota("claude", 99) }, lead: { provider: "claude", model: "opus" } });
    expect(spent.workers.every((worker) => worker.provider === "codex")).toBe(true);
    const fresh = buildAutoTeam({ catalogs, sources, quotas: {}, lead: { provider: "claude", model: "opus" } });
    expect(fresh.workers.some((worker) => worker.provider === "claude")).toBe(true);
  });
});
