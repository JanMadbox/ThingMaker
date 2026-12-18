/**
 * The team as an org chart: roles read from tags, suggested models from the
 * catalogs, and the chart's own editing — add a helper by role and model,
 * change who leads, give a helper another role.
 */
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Combo, OrchestratorChoice, ProviderModel } from "@thingmaker/contracts";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async () => {
    throw new Error("invoke is not available in tests");
  }),
  Channel: class {
    onmessage: ((event: unknown) => void) | null = null;
  },
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => undefined) }));

import { useStore } from "./store";
import { TeamChart } from "./components/TeamChart";
import { roleOf, starterCombo, starterLead, suggestModel, withRole } from "./teamRoles";
import { effortInId, groupEffortVariants, profileFor, scoreRows } from "./modelProfiles";
import { helperPresetFrom, workerFromPreset, type HelperPreset } from "./team";

const model = (id: string, name: string, efforts: string[], extra: Partial<ProviderModel> = {}): ProviderModel => ({ id, name, needsCredits: false, efforts, inputImage: true, isDefault: false, ...extra });
const catalogs = {
  claude: [model("opus", "Opus 5.5", ["low", "medium", "high", "xhigh", "max"], { isDefault: true }), model("sonnet", "Sonnet 5.5", ["low", "medium", "high"]), model("haiku", "Haiku 5.5", ["low", "high"])],
  codex: [model("gpt-6.1-sol", "GPT-6.1 Sol", ["low", "medium", "high", "xhigh"], { isDefault: true }), model("gpt-6-astra", "GPT-6 Astra", ["low", "high"])],
  gemini: [model("gemini-3.1-pro", "Gemini 3.1 Pro", ["low", "high"])],
};
const providers = [
  { provider: "claude", label: "Claude Code", resolved: { program: "claude" }, auth: { loggedIn: true } },
  { provider: "codex", label: "Codex", resolved: { program: "codex" }, auth: { loggedIn: true } },
  { provider: "gemini", label: "Gemini", resolved: { program: "agy" }, auth: { loggedIn: false } },
];

describe("roles", () => {
  it("are read from a helper's tags, and a custom set stays custom", () => {
    expect(roleOf({ capabilities: ["image", "ui"] })).toBe("artist");
    expect(roleOf({ capabilities: ["review"] })).toBe("reviewer");
    expect(roleOf({ capabilities: ["image", "ui", "code"] })).toBe("artist");
    expect(roleOf({ capabilities: [] })).toBeNull();
  });

  it("suggest a model that fits, a review on another provider than the lead", () => {
    const usable = ["claude", "codex"] as const;
    expect(suggestModel("artist", catalogs, usable, "claude").model?.id).toBe("gpt-6-astra");
    expect(suggestModel("quick", catalogs, usable, "claude").model?.id).toBe("haiku");
    expect(suggestModel("reviewer", catalogs, usable, "claude").provider).toBe("codex");
    expect(suggestModel("reviewer", catalogs, usable, "codex").model?.id).toBe("opus");
    expect(suggestModel("coder", catalogs, usable, "claude").model?.id).toBe("sonnet");
  });

  it("start a team on Opus with the helpers the shape names", () => {
    const usable = ["claude", "codex"] as const;
    expect(starterLead(catalogs, usable)).toEqual({ provider: "claude", model: "opus", effort: "high" });
    const combo = starterCombo("coders", catalogs, usable, "claude", { coder: "Coder", artist: "Artist", reviewer: "Reviewer", researcher: "Researcher", quick: "Quick helper" });
    expect(combo.workers.map((worker) => worker.name)).toEqual(["Coder", "Coder-2", "Coder-3"]);
  });

  it("keep a note the person wrote when the role changes", () => {
    const worker = { name: "Astra", provider: "codex" as const, capabilities: ["image", "ui"], note: "All the icons" };
    expect(withRole(worker, "reviewer")).toMatchObject({ capabilities: ["review"], note: "All the icons" });
    expect(withRole({ ...worker, note: "Images, icons and UI art" }, "reviewer").note).toBe("Checks another worker's result before it counts as done");
  });
});

describe("the team chart", () => {
  let orchestrator: OrchestratorChoice;
  let combo: Combo;
  const onChange = vi.fn((next: OrchestratorChoice, nextCombo: Combo) => {
    orchestrator = next;
    combo = nextCombo;
  });
  const draw = () => render(<TeamChart combo={combo} onChange={onChange} orchestrator={orchestrator} />);

  beforeEach(() => {
    orchestrator = { provider: "claude", model: "opus", effort: "xhigh" };
    combo = { workers: [{ name: "Sonnet", provider: "claude", model: "sonnet", effort: "high", capabilities: ["research"], note: "Reads docs and code, and answers questions" }], nativeSubagents: false };
    onChange.mockClear();
    useStore.setState({ providerModels: catalogs, providers, quotas: {}, loadProviderModels: vi.fn(async () => []), helperPresets: [], loadHelperPresets: vi.fn(async () => undefined) } as never);
  });
  afterEach(cleanup);

  it("reads the team back in a sentence", () => {
    draw();
    expect(screen.getByText(/researches/)).toBeTruthy();
    expect(screen.getByText("Leads")).toBeTruthy();
  });

  it("adds a helper by what it does and the model picked for it", () => {
    draw();
    fireEvent.click(screen.getByRole("button", { name: /Add a helper/ }));
    const picker = screen.getByRole("region", { name: "Add a helper" });
    fireEvent.click(within(picker).getByRole("button", { name: /Artist/ }));
    const astra = within(picker).getByRole("button", { name: /GPT-6 Astra/ });
    expect(astra.textContent).toContain("suggested");
    expect((within(picker).getByRole("button", { name: /Gemini 3.1 Pro/ }) as HTMLButtonElement).getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(astra);
    expect(combo.workers[1]).toMatchObject({ name: "Artist", provider: "codex", model: "gpt-6-astra", capabilities: ["image", "ui"], note: "Images, icons and UI art" });
  });

  it("sets who may use agent chat, leaving the default out of what is saved", () => {
    const { rerender } = draw();
    fireEvent.click(screen.getByRole("button", { name: /Leads/ }));
    const chat = screen.getByRole("group", { name: "Agent chat" });
    expect(within(chat).getByRole("button", { name: "Cloud agents" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText(/Local models are left out/)).toBeTruthy();
    fireEvent.click(within(chat).getByRole("button", { name: "Everyone" }));
    expect(combo.agentChat).toBe("all");
    rerender(<TeamChart combo={combo} onChange={onChange} orchestrator={orchestrator} />);
    expect(screen.getByText(/local models too/)).toBeTruthy();
    fireEvent.click(within(screen.getByRole("group", { name: "Agent chat" })).getByRole("button", { name: "Nobody" }));
    expect(combo.agentChat).toBe("off");
    rerender(<TeamChart combo={combo} onChange={onChange} orchestrator={orchestrator} />);
    fireEvent.click(within(screen.getByRole("group", { name: "Agent chat" })).getByRole("button", { name: "Cloud agents" }));
    expect("agentChat" in combo).toBe(false);
  });

  it("changes who leads from the same picker and keeps signed-out Gemini unavailable", () => {
    draw();
    fireEvent.click(screen.getByRole("button", { name: /Leads/ }));
    fireEvent.click(screen.getByRole("button", { name: /Opus 5.5 · Claude Code/ }));
    const picker = screen.getByRole("region", { name: "Who leads this team" });
    const gemini = within(picker).getByRole("button", { name: /Gemini 3.1 Pro/ });
    expect(gemini.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(gemini);
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(within(picker).getByRole("button", { name: /GPT-6.1 Sol/ }));
    expect(orchestrator).toEqual({ provider: "codex", model: "gpt-6.1-sol", effort: "xhigh" });
  });

  it("lets signed-in Gemini lead while preserving the chosen helpers", () => {
    useStore.setState({ providers: providers.map((entry) => entry.provider === "gemini" ? { ...entry, auth: { loggedIn: true } } : entry) } as never);
    const helpers = combo;
    draw();
    fireEvent.click(screen.getByRole("button", { name: /Leads/ }));
    fireEvent.click(screen.getByRole("button", { name: /Opus 5.5 · Claude Code/ }));
    const picker = screen.getByRole("region", { name: "Who leads this team" });
    const gemini = within(picker).getByRole("button", { name: /Gemini 3.1 Pro/ });
    expect(gemini.getAttribute("aria-disabled")).toBe("false");
    fireEvent.click(gemini);
    expect(orchestrator).toMatchObject({ provider: "gemini", model: "gemini-3.1-pro" });
    expect(orchestrator.effort).not.toBe("xhigh");
    expect(combo).toEqual(helpers);
  });

  it("keeps a helper's own instructions, sent with every task it gets", () => {
    draw();
    fireEvent.click(within(screen.getByRole("group", { name: "Team" })).getByRole("button", { name: /Sonnet 5.5/ }));
    fireEvent.change(screen.getByRole("textbox", { name: "Its own instructions" }), { target: { value: "Cite the files you read." } });
    expect(combo.workers[0]?.prompt).toBe("Cite the files you read.");
    cleanup();
    draw();
    expect(screen.getByText("instructions")).toBeTruthy();
  });

  it("says when a helper's model is no longer in its provider's list", () => {
    combo = { ...combo, workers: [{ ...combo.workers[0]!, model: "sonnet-4" }] };
    draw();
    expect(screen.getByText("Not in Claude Code's model list now")).toBeTruthy();
  });

  it("gives a helper another role, and removes it", () => {
    draw();
    fireEvent.click(within(screen.getByRole("group", { name: "Team" })).getByRole("button", { name: /Sonnet 5.5/ }));
    const editor = screen.getByRole("region", { name: "Sonnet" });
    fireEvent.click(within(editor).getByRole("button", { name: /Reviewer/ }));
    expect(combo.workers[0]?.capabilities).toEqual(["review"]);
    fireEvent.click(within(editor).getByRole("button", { name: "Remove helper" }));
    expect(combo.workers).toEqual([]);
  });

  it("saves a helper as a preset, with everything it is", async () => {
    const saveHelperPreset = vi.fn(async () => null);
    useStore.setState({ saveHelperPreset } as never);
    combo = { ...combo, workers: [{ ...combo.workers[0]!, prompt: "Cite the files you read." }] };
    draw();
    fireEvent.click(within(screen.getByRole("group", { name: "Team" })).getByRole("button", { name: /Sonnet 5.5/ }));
    fireEvent.click(screen.getByRole("button", { name: "Save as helper preset" }));
    expect(saveHelperPreset).toHaveBeenCalledWith(combo.workers[0]);
  });

  it("shows every model as a box from the start, with what it is best at and its scores", () => {
    draw();
    const picker = screen.getByRole("region", { name: "Add a helper" });
    const opus = within(picker).getByRole("button", { name: /Opus 5.5/ }).closest(".model-card") as HTMLElement;
    expect(within(opus).getByText("All-rounder")).toBeTruthy();
    expect(within(opus).getByRole("img", { name: /^Smart:/ })).toBeTruthy();
    expect(within(picker).getByText(/Measured by Artificial Analysis/)).toBeTruthy();
  });

  it("orders every provider's models in one list by what is asked for", () => {
    draw();
    const picker = screen.getByRole("region", { name: "Add a helper" });
    const names = () => [...picker.querySelectorAll(".model-card .chart-pick-name")].map((node) => node.textContent?.replace(/suggested|current|credits/g, "").trim());
    // A coder: terminal-task score first, so Sonnet leads Opus.
    expect(names().indexOf("Sonnet 5.5")).toBeLessThan(names().indexOf("Opus 5.5"));
    fireEvent.click(within(picker).getByRole("button", { name: "Smartest" }));
    expect(names().indexOf("Opus 5.5")).toBeLessThan(names().indexOf("Sonnet 5.5"));
    fireEvent.click(within(picker).getByRole("button", { name: "Fastest" }));
    expect(names()[0]).toBe("Haiku 5.5");
  });

  it("adds a helper on the effort set on its box, and keeps the boxes for the next one", () => {
    draw();
    const picker = screen.getByRole("region", { name: "Add a helper" });
    const card = within(picker).getByRole("button", { name: /Haiku 5.5/ }).closest(".model-card") as HTMLElement;
    fireEvent.change(within(card).getByRole("slider", { name: "Effort" }), { target: { value: "2" } });
    fireEvent.click(within(card).getByRole("button", { name: /Add to the team/ }));
    expect(combo.workers[1]).toMatchObject({ provider: "claude", model: "haiku", effort: "high", capabilities: ["code"] });
    expect("account" in combo.workers[1]!).toBe(false);
    expect(screen.getByRole("region", { name: "Add a helper" })).toBeTruthy();
  });

  it("puts two helpers on the same model on different accounts", () => {
    const account = (id: string, label: string, active: boolean) => ({ id, provider: "claude" as const, label, isDefault: id === "default", active });
    useStore.setState({ accounts: { claude: [account("default", "", true), account("acct-work", "Work", false)] }, loadAccounts: vi.fn(async () => undefined) } as never);
    const { rerender } = draw();
    const add = (value: string) => {
      const card = within(screen.getByRole("region", { name: "Add a helper" })).getByRole("button", { name: /Sonnet 5.5/ }).closest(".model-card") as HTMLElement;
      fireEvent.change(within(card).getByRole("combobox", { name: "Account for Sonnet 5.5" }), { target: { value } });
      fireEvent.click(within(card).getByRole("button", { name: /Add to the team/ }));
      rerender(<TeamChart combo={combo} onChange={onChange} orchestrator={orchestrator} />);
    };
    add("acct-work");
    add("default");
    expect(combo.workers.slice(1).map((worker) => [worker.model, worker.account])).toEqual([["sonnet", "acct-work"], ["sonnet", "default"]]);
    expect(within(screen.getByRole("group", { name: "Team" })).getByText("Work")).toBeTruthy();
    // Codex has one account here: its boxes offer none.
    expect(within(screen.getByRole("region", { name: "Add a helper" })).queryByRole("combobox", { name: /GPT-6.1 Sol/ })).toBeNull();
  });

  it("gives the lead an account of its own", () => {
    useStore.setState({ accounts: { claude: [{ id: "default", provider: "claude", label: "", isDefault: true, active: true }, { id: "acct-work", provider: "claude", label: "Work", isDefault: false, active: false }] }, loadAccounts: vi.fn(async () => undefined) } as never);
    draw();
    fireEvent.click(screen.getByRole("button", { name: /Leads/ }));
    fireEvent.change(within(screen.getByRole("region", { name: "Who leads" })).getByRole("combobox", { name: "Account" }), { target: { value: "acct-work" } });
    expect(orchestrator).toEqual({ provider: "claude", model: "opus", effort: "xhigh", account: "acct-work" });
  });

  it("offers saved helpers first when adding one, and adds one as saved", () => {
    const fixer: HelperPreset = { id: "h1", name: "Artist Fixer", worker: { name: "Artist Fixer", provider: "codex", model: "gpt-6.1-sol", effort: "high", capabilities: ["image", "ui"], note: "All icon work", prompt: "Flat pastel style" }, updatedAt: 0 };
    useStore.setState({ helperPresets: [fixer] } as never);
    combo = { ...combo, workers: [...combo.workers, { ...fixer.worker }] };
    draw();
    fireEvent.click(screen.getByRole("button", { name: /Add a helper/ }));
    const picker = screen.getByRole("region", { name: "Add a helper" });
    const presets = within(picker).getByRole("group", { name: "Helper presets" });
    fireEvent.click(within(presets).getByRole("button", { name: /^Artist Fixer/ }));
    expect(combo.workers[2]).toEqual({ ...fixer.worker, name: "Artist Fixer-2" });
  });
});

describe("model profiles", () => {
  it("match a model by the words in its id and name, and say when the version was not measured", () => {
    expect(profileFor({ id: "opus", name: "Opus 5.5" })).toMatchObject({ exact: true, profile: { rated: "Claude Opus 5.5" } });
    expect(profileFor({ id: "claude-fable-5-2[1m]", name: "Fable 5.2" })?.profile.rated).toBe("Claude Fable 5.2");
    expect(profileFor({ id: "gpt-6.2-sol", name: "GPT-6.2 Sol" })?.profile.rated).toBe("GPT-6.2 Sol");
    expect(profileFor({ id: "gpt-6.1-sol", name: "GPT-6.1 Sol" })?.profile.rated).toBe("GPT-6.1 Sol");
    expect(profileFor({ id: "gemini-4-neon-high", name: "Gemini 4 Neon" })?.profile.rated).toBe("Gemini 4 Neon");
    expect(profileFor({ id: "gpt-7-sol", name: "GPT-7 Sol" })).toMatchObject({ exact: false, profile: { rated: "GPT-6.2 Sol" } });
    expect(profileFor({ id: "gemini-3.1-pro", name: "Gemini 3.1 Pro" })).toBeNull();
    expect(profileFor({ id: "@agent/qwen3-sol:8b", name: "qwen3-sol" })).toBeNull();
  });

  it("fold a model listed once per effort into one, lowest effort first", () => {
    const list = ["gemini-helium-high", "gemini-helium-low", "gemini-4-hydrogen-high", "gemini-4-hydrogen-medium", "gemini-3.1-pro-high", "opus"].map((id) => ({ id, name: `${id} (High)` }));
    const groups = groupEffortVariants(list);
    expect(groups.map((group) => group.model.id)).toEqual(["gemini-helium", "gemini-4-hydrogen", "gemini-3.1-pro-high", "opus"]);
    expect(groups[0]?.variants.map((variant) => variant.effort)).toEqual(["low", "high"]);
    expect(groups[0]?.model.name).toBe("gemini-helium-high");
    expect(groups[2]?.variants).toEqual([]);
  });

  it("move the smarts score with the effort, where that effort was measured", () => {
    const opus = profileFor({ id: "opus", name: "Opus 5.5" })!.profile;
    expect(scoreRows(opus, "low")).toMatchObject({ atEffort: "low", rows: [{ key: "intelligence", value: "35" }, {}, { key: "art", value: "1818 Elo" }, {}, {}] });
    expect(scoreRows(opus).rows[0]?.value).toBe("59");
    expect(effortInId("gemini-4-neon-high")).toBe("high");
    expect(effortInId("opus")).toBeUndefined();
  });
});

describe("helper presets", () => {
  it("update the preset with the same name, and rename on a team that has it", () => {
    const worker = { name: "Artist Fixer", provider: "codex" as const, capabilities: ["image", "ui"] };
    const first = helperPresetFrom(worker, []);
    const again = helperPresetFrom({ ...worker, name: "artist fixer", effort: "high" }, [first]);
    expect(again.id).toBe(first.id);
    expect(again.worker.effort).toBe("high");
    expect(workerFromPreset(first, ["Artist Fixer"]).name).toBe("Artist Fixer-2");
    expect(workerFromPreset(first, []).name).toBe("Artist Fixer");
  });
});
