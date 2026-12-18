/**
 * The Team panel: a session's team beside the conversation. An auto team
 * starts with nobody on it and its helpers waiting; the person brings one in,
 * sends it back, filters where helpers may run, and saves the result.
 */
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Combo, ProviderModel, Snapshot, TeamPreset } from "@thingmaker/contracts";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async () => []),
  Channel: class {
    onmessage: ((event: unknown) => void) | null = null;
  },
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => undefined) }));

import { EMPTY_SESSION_USAGE, useStore, type LiveSession } from "./store";
import { emptyProjection } from "./projection";
import { TeamPanel } from "./components/TeamPanel";
import { autoSources, buildAutoTeam } from "./autoTeam";

const model = (id: string, name: string): ProviderModel => ({ id, name, needsCredits: false, efforts: ["low", "medium", "high"], inputImage: true, isDefault: false });
const catalogs = {
  claude: [model("opus", "Opus 5.5"), model("sonnet", "Sonnet 5.5"), model("haiku", "Haiku 5.5")],
  codex: [model("gpt-6.1-sol", "GPT-6.1 Sol"), model("gpt-6-luna", "GPT-6 Luna")],
};
const providers = [
  { provider: "claude", label: "Claude Code", resolved: { program: "claude" }, auth: { loggedIn: true } },
  { provider: "codex", label: "Codex", resolved: { program: "codex" }, auth: { loggedIn: true } },
];

let saved: Combo[] = [];
let presets: TeamPreset[] = [];

function seed(team?: Combo) {
  const handle = { id: "sess-1", attachmentGeneration: "1" };
  const projection = emptyProjection();
  projection.attachment = "attached";
  projection.process = "ready";
  const session = {
    handle,
    workspaceId: "w1",
    snapshot: { handle, agentSessionId: "kw-1", provider: "claude", configOptions: [{ configId: "model", currentValue: "opus" }] } as unknown as Snapshot,
    projection,
    inFlightRequestId: null,
    steerInFlight: false,
    attention: "none",
    openedAt: 0,
    turnStartedAt: null,
    lastEventAt: Date.now(),
    usage: EMPTY_SESSION_USAGE,
  } as unknown as LiveSession;
  saved = [];
  presets = [];
  useStore.setState({
    sessions: { "sess-1": session },
    teams: team ? { "sess-1": team } : {},
    jobs: {},
    providers,
    providerModels: catalogs,
    quotas: {},
    teamPresets: [],
    helperPresets: [],
    saveTeam: vi.fn(async (_id: string, combo: Combo) => {
      saved.push(combo);
      useStore.setState({ teams: { "sess-1": combo } });
    }),
    saveTeamPreset: vi.fn(async (preset: TeamPreset) => {
      presets.push(preset);
    }),
  } as never);
}

const autoTeam = () => buildAutoTeam({ catalogs, sources: autoSources(["claude", "codex"], {}), quotas: {}, lead: { provider: "claude", model: "opus" } });

describe("the Team panel", () => {
  beforeEach(() => seed(autoTeam()));
  afterEach(cleanup);

  it("shows an auto team with nobody on it and its helpers waiting", () => {
    render(<TeamPanel onClose={() => undefined} sessionId="sess-1" />);
    expect(screen.getByRole("radio", { name: "Auto" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText("No helpers yet: the lead is working alone.")).toBeTruthy();
    expect(screen.getByText("Opus 5.5")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /^Add .* to the team$/ }).length).toBe(autoTeam().bench!.length);
  });

  it("brings a helper in and sends it back", () => {
    render(<TeamPanel onClose={() => undefined} sessionId="sess-1" />);
    const first = autoTeam().bench![0]!.name;
    fireEvent.click(screen.getByRole("button", { name: `Add ${first} to the team` }));
    expect(saved.at(-1)?.workers.map((worker) => worker.name)).toEqual([first]);
    expect(saved.at(-1)?.auto).toEqual({});
    fireEvent.click(screen.getByRole("button", { name: `Remove ${first} from the team` }));
    expect(saved.at(-1)?.workers).toEqual([]);
    expect(saved.at(-1)?.bench?.[0]?.name).toBe(first);
  });

  it("filters where helpers may run: a provider switched off leaves the team and the bench", () => {
    render(<TeamPanel onClose={() => undefined} sessionId="sess-1" />);
    const codex = autoTeam().bench!.find((worker) => worker.provider === "codex")!.name;
    fireEvent.click(screen.getByRole("button", { name: `Add ${codex} to the team` }));
    fireEvent.click(screen.getByRole("checkbox", { name: /Codex$/ }));
    const last = saved.at(-1)!;
    expect(last.auto).toEqual({ off: ["codex"] });
    expect(last.workers).toEqual([]);
    expect(last.bench!.length).toBeGreaterThan(0);
    expect(last.bench!.every((worker) => worker.provider === "claude")).toBe(true);
  });

  it("hands the team to the person and back", () => {
    render(<TeamPanel onClose={() => undefined} sessionId="sess-1" />);
    fireEvent.click(screen.getByRole("radio", { name: "Manual" }));
    expect(saved.at(-1)?.auto).toBeUndefined();
    expect(screen.getByText("Suggested")).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "Auto" }));
    expect(saved.at(-1)?.auto).toEqual({});
  });

  it("saves the helpers as a team for other conversations, without the bench", async () => {
    render(<TeamPanel onClose={() => undefined} sessionId="sess-1" />);
    expect((screen.getByRole("button", { name: "Save as a team…" }) as HTMLButtonElement).disabled).toBe(true);
    const first = autoTeam().bench![0]!.name;
    fireEvent.click(screen.getByRole("button", { name: `Add ${first} to the team` }));
    fireEvent.click(screen.getByRole("button", { name: "Save as a team…" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Team name" }), { target: { value: "Night shift" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByRole("status");
    expect(presets[0]?.name).toBe("Night shift");
    expect(presets[0]?.orchestrator).toEqual({ provider: "claude", model: "opus" });
    expect(presets[0]?.combo.workers.map((worker) => worker.name)).toEqual([first]);
    expect(presets[0]?.combo.bench).toBeUndefined();
    expect(presets[0]?.combo.auto).toBeUndefined();
  });

  it("suggests helpers for a session that has no team, and edits one on the team", () => {
    seed();
    render(<TeamPanel onClose={() => undefined} sessionId="sess-1" />);
    expect(screen.getByRole("radio", { name: "Manual" }).getAttribute("aria-checked")).toBe("true");
    const first = autoTeam().bench![0]!;
    fireEvent.click(screen.getByRole("button", { name: `Add ${first.name} to the team` }));
    expect(saved.at(-1)?.workers.map((worker) => worker.name)).toEqual([first.name]);
    const row = screen.getByRole("button", { name: `Remove ${first.name} from the team` }).closest("li")!;
    fireEvent.click(within(row).getAllByRole("button")[0]!);
    fireEvent.change(within(row).getByRole("combobox", { name: "Effort" }), { target: { value: "low" } });
    expect(saved.at(-1)?.workers[0]?.effort).toBe("low");
  });
});
