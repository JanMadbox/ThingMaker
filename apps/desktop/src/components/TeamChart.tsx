/**
 * A team as an org chart: who leads on top, the helpers it may hand work to
 * underneath, joined by lines. "Add a helper" and a node's model open one
 * picker with every model, grouped by provider; a node opens its editor
 * below the chart. Controlled: it edits an orchestrator and a combo and
 * hands both back.
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type CSSProperties } from "react";
import { ACCOUNT_PROVIDERS, DEFAULT_AGENT_CHAT, ORCHESTRATOR_PROVIDERS, PROVIDERS, PROVIDER_LABELS, WORKER_CAPABILITIES, isLocalImageModel, withAgentChat, type AgentChat, type Combo, type OrchestratorChoice, type Provider, type ProviderModel, type WorkerSlot } from "@thingmaker/contracts";
import { api } from "../ipc";
import { useStore } from "../store";
import { MemberResources } from "./MemberResources";
import { workerFromPreset, type HelperPreset } from "../team";
import { ROLE_IDS, localArtistWorker, localImageModel, modelName, onModel, roleEffort, roleOf, roleWorker, suggestModel, usableProviders, withRole, type Catalogs, type RoleId } from "../teamRoles";
import { localFacts, localKindLabel, localKindNote } from "../localModels";
import { ProviderLogo } from "./ProviderLogo";
import { IconAgents, IconBolt, IconCode, IconDoc, IconExport, IconEyeCheck, IconPalette, IconPlus, IconSearch, IconX } from "./icons";
import { CatalogExport } from "./CatalogExport";
import { IS_REMOTE } from "../remote/mode";
import { FEATURES } from "../features";
import { AccountSelect, ModelScores, ScoresSource, accountChip, useAccounts, ArtScore, UsageLeftMeter, ModelDetails } from "./ModelProfile";
import { artFor, effortInId, groupEffortVariants, modelRank, profileFor, type EffortGroup, type ModelSort } from "../modelProfiles";
import { t } from "../i18n";

export function roleLabel(role: RoleId | null): string {
  switch (role) {
    case "coder":
      return t("Coder");
    case "artist":
      return t("Artist");
    case "reviewer":
      return t("Reviewer");
    case "researcher":
      return t("Researcher");
    case "quick":
      return t("Quick helper");
    default:
      return t("Custom");
  }
}

function roleDoes(role: RoleId | null, worker: WorkerSlot): string {
  if (isLocalImageModel(worker.model)) return t("makes pictures");
  switch (role) {
    case "coder":
      return t("writes code");
    case "artist":
      return t("makes images and UI");
    case "reviewer":
      return t("reviews the work");
    case "researcher":
      return t("researches");
    case "quick":
      return t("takes quick edits");
    default:
      return worker.capabilities.length > 0 ? t("helps with {tags}", { tags: worker.capabilities.join(", ") }) : t("helps");
  }
}

export function RoleIcon({ role, size = 13 }: { role: RoleId | null; size?: number }) {
  switch (role) {
    case "coder":
      return <IconCode size={size} />;
    case "artist":
      return <IconPalette size={size} />;
    case "reviewer":
      return <IconEyeCheck size={size} />;
    case "researcher":
      return <IconSearch size={size} />;
    case "quick":
      return <IconBolt size={size} />;
    default:
      return <IconAgents size={size} />;
  }
}

/** What a helper is, as its tag on the chart: its role, or Image when it is on a local image model. */
function HelperTag({ worker, role }: { worker: Pick<WorkerSlot, "model">; role: RoleId | null }) {
  const image = isLocalImageModel(worker.model);
  return (
    <span className="chart-role-tag">
      {image ? <IconPalette size={12} /> : <RoleIcon role={role} size={12} />}
      {image ? localKindLabel("image") : roleLabel(role)}
    </span>
  );
}

/** The role names a new helper takes, in the interface language. */
export function roleNames(): Record<RoleId, string> {
  return { coder: roleLabel("coder"), artist: roleLabel("artist"), reviewer: roleLabel("reviewer"), researcher: roleLabel("researcher"), quick: roleLabel("quick") };
}

/** Loads every provider's catalog once for any editor on screen. */
export function useCatalogs(): Catalogs {
  const loadProviderModels = useStore((s) => s.loadProviderModels);
  const providerModels = useStore((s) => s.providerModels);
  useEffect(() => {
    for (const provider of PROVIDERS) void loadProviderModels(provider);
  }, [loadProviderModels]);
  return providerModels;
}

function findModel(catalogs: Catalogs, provider: Provider, id: string | undefined): ProviderModel | undefined {
  const catalog = catalogs[provider];
  return id ? catalog?.find((model) => model.id === id) : (catalog?.find((model) => model.isDefault) ?? undefined);
}

function EffortBar({ model, effort }: { model: ProviderModel | undefined; effort: string | undefined }) {
  const efforts = model?.efforts ?? [];
  const index = effort ? efforts.indexOf(effort) : -1;
  return (
    <span className="chart-effort" title={t("Effort")}>
      {efforts.map((level, at) => (
        <i className={at <= index ? "on" : ""} key={level} />
      ))}
      <em>{effort ?? t("default")}</em>
    </span>
  );
}

function EffortSwitch({ model, value, onChange, noDefault = false }: { model: ProviderModel | undefined; value: string | undefined; onChange: (effort: string | undefined) => void; /** Every step is an effort: there is no provider default to fall back to. */ noDefault?: boolean }) {
  const efforts = model?.efforts ?? [];
  if (!model) return <span className="small muted">{value ? t("{effort}, kept as it was: the provider does not list this model now.", { effort: value }) : t("The provider does not list this model now.")}</span>;
  if (efforts.length === 0) return <span className="small muted">{t("This model has one effort.")}</span>;
  // A slider: leftmost is the provider's default, then each effort, low to high.
  const steps: (string | undefined)[] = noDefault ? efforts : [undefined, ...efforts];
  const at = Math.max(0, steps.indexOf(value));
  const name = value ?? t("Default");
  return (
    <span className="effort-slider">
      <input aria-label={t("Effort")} aria-valuetext={name} max={Math.max(1, steps.length - 1)} min={0} onChange={(event) => onChange(steps[Number(event.target.value)])} step={1} style={{ "--at": `${(at / Math.max(1, steps.length - 1)) * 100}%` } as CSSProperties} type="range" value={at} />
      <span className="effort-slider-value">{name}</span>
    </span>
  );
}

/**
 * Who on the team may message the others directly. Local models are left out
 * unless everyone is let in: a message to a cloud agent is a way out of the
 * sandbox a local model runs in.
 */
function AgentChatSwitch({ value, onChange }: { value: AgentChat; onChange: (value: AgentChat) => void }) {
  const choices: [AgentChat, string][] = [
    ["off", t("Nobody")],
    ["cloud", t("Cloud agents")],
    ["all", t("Everyone")],
  ];
  return (
    <div className="field">
      {t("Agent chat")}
      <div aria-label={t("Agent chat")} className="chart-seg" role="group">
        {choices.map(([choice, label]) => (
          <button aria-pressed={value === choice} className={value === choice ? "on" : ""} key={choice} onClick={() => onChange(choice)} type="button">
            {label}
          </button>
        ))}
      </div>
      <span className="small muted">
        {value === "off"
          ? t("Helpers only report to the lead.")
          : value === "all"
            ? t("Everyone on the team may message the others, local models too. A local model can then ask a cloud agent for something from the internet.")
            : t("Agents on cloud providers may message each other. Local models are left out, so they stay offline.")}
      </span>
    </div>
  );
}

type Picking = { kind: "add" } | { kind: "lead" } | { kind: "worker"; index: number };

/** What a model's box was set to before it was picked. */
export type PickChoice = { effort?: string | undefined; account?: string | undefined };

/**
 * Every model as a box, by provider: what it is best at with its scores, and
 * its effort and account to set before it joins the team. The box's button
 * adds it as a helper, makes it the lead, or moves a member onto it.
 */
function ModelPicker({
  picking,
  catalogs,
  usable,
  lead,
  current,
  role,
  standing,
  onRole,
  onPick,
  onCancel,
  onPreset,
  onArtist,
}: {
  picking: Picking;
  catalogs: Catalogs;
  usable: Provider[];
  lead: Provider;
  current: { provider: Provider; model?: string; effort?: string; account?: string } | null;
  role: RoleId | null;
  /** Shown without being asked for: nothing to cancel. */
  standing: boolean;
  onRole: (role: RoleId) => void;
  onPick: (provider: Provider, model: ProviderModel | undefined, choice: PickChoice) => void;
  onCancel: () => void;
  onPreset: (preset: HelperPreset) => void;
  onArtist: (model: ProviderModel) => void;
}) {
  const providers = picking.kind === "lead" ? ORCHESTRATOR_PROVIDERS : PROVIDERS;
  const suggested = role ? suggestModel(role, catalogs, usable, lead) : null;
  const title = picking.kind === "add" ? t("Add a helper") : picking.kind === "lead" ? t("Who leads this team") : t("Pick its model");
  const action = picking.kind === "add" ? t("Add to the team") : picking.kind === "lead" ? t("Make it the lead") : t("Use this model");
  // What each box was set to, by provider and model; a box nobody touched keeps its default.
  const [choices, setChoices] = useState<Record<string, PickChoice>>({});
  // Another member or another role is another set of defaults.
  const scope = `${picking.kind}:${picking.kind === "worker" ? picking.index : ""}:${picking.kind === "add" ? role : ""}`;
  useEffect(() => setChoices({}), [scope]);
  // One list for every provider, in the order asked for: models that suit the
  // job first, then those nobody measured, then the ones that cannot be used now.
  const [sort, setSort] = useState<ModelSort>("best");
  const ranked = providers
    .flatMap((provider) => {
      // A local lead only hires local helpers, so its work stays on this computer.
      const privateLead = picking.kind !== "lead" && lead === "local" && provider !== "local";
      const ready = usable.includes(provider) && !privateLead;
      // Leads and helpers run as agents; a local model that only chats is
      // not offered. A local image model may be a helper, never the lead,
      // and it needs no Ollama: it is ready whenever it is installed.
      const catalog = (catalogs[provider] ?? []).filter((model) => provider !== "local" || model.id.startsWith("@agent/") || (picking.kind !== "lead" && isLocalImageModel(model.id)));
      // A model the provider lists once per effort (Gemini) is one row with an effort slider.
      const options: Array<EffortGroup<ProviderModel> | undefined> = catalog.length > 0 ? groupEffortVariants(catalog) : provider === "local" ? [] : [undefined];
      return options.map((option) => {
        const image = isLocalImageModel(option?.model.id);
        // An image model is only ever the best at pictures.
        const art = image ? artFor(option?.model) : null;
        const rank = image ? (sort === "best" && role === "artist" && picking.kind === "add" ? (art?.fill ?? null) : null) : modelRank(profileFor(option?.variants[0]?.model ?? option?.model)?.profile, sort, picking.kind === "add" ? role : null);
        return { provider, option, ready: ready || image, privateLead, rank };
      });
    })
    .map((item, index) => ({ ...item, index }))
    .sort((a, b) => Number(b.ready) - Number(a.ready) || Number(b.rank !== null) - Number(a.rank !== null) || (b.rank ?? 0) - (a.rank ?? 0) || a.index - b.index);
  const firstUsable = ranked.findIndex((item) => item.ready && item.rank !== null);
  return (
    <section aria-label={title} className="chart-picker">
      <header className="row wrap">
        <strong>{title}</strong>
        <span className="small muted">{picking.kind === "add" ? t("Pick what it does, then set a model's effort and add it. Add as many as you like.") : t("Set its effort, then choose it. Its provider comes with the model.")}</span>
        <span className="composer-spacer" />
        {!standing && (
          <button className="button button-small" onClick={onCancel} type="button">
            {t("Cancel")}
          </button>
        )}
      </header>
      {picking.kind === "add" && <HelperPresets catalogs={catalogs} onArtist={onArtist} onPick={onPreset} usable={usable} />}
      {picking.kind === "add" && (
        <div aria-label={t("What it does")} className="chart-roles" role="group">
          {ROLE_IDS.map((id) => (
            <button aria-pressed={role === id} className={`chart-role ${role === id ? "on" : ""}`} key={id} onClick={() => onRole(id)} type="button">
              <RoleIcon role={id} />
              {roleLabel(id)}
            </button>
          ))}
        </div>
      )}
      <div aria-label={t("Order")} className="model-sort" role="group">
        {(
          [
            ["best", picking.kind === "add" && role ? t("Best for a {role}", { role: roleLabel(role).toLowerCase() }) : t("Best for this")],
            ["smart", t("Smartest")],
            ["fast", t("Fastest")],
            ["cheap", t("Cheapest")],
          ] as [ModelSort, string][]
        ).map(([id, label]) => (
          <button aria-pressed={sort === id} className={sort === id ? "on" : ""} key={id} onClick={() => setSort(id)} type="button">
            {label}
          </button>
        ))}
      </div>
      <div className="model-cards">
        {ranked.map(({ provider, option, ready, privateLead, rank }, place) => {
          const variants = option?.variants ?? [];
          const folded = variants.length > 0;
          const shownModel = option?.model;
          const efforts = folded ? variants.map((variant) => variant.effort) : (shownModel?.efforts ?? []);
          const currentVariant = current?.provider === provider ? variants.find((variant) => variant.model.id === current.model) : undefined;
          const isCurrent = current?.provider === provider && (folded ? !!currentVariant : (current.model ?? undefined) === shownModel?.id);
          const image = isLocalImageModel(shownModel?.id);
          const on = image || ready;
          // The first usable model of the order is the pick.
          const isSuggested = !isCurrent && on && rank !== null && place === firstUsable;
          const key = `${provider}:${shownModel?.id ?? ""}`;
          const touched = choices[key];
          // A row starts on what the member has now (its effort when this model
          // offers it, its account on the same provider), else the role's effort.
          const kept = folded ? currentVariant?.effort : current?.effort && efforts.includes(current.effort) ? current.effort : undefined;
          const sliderModel = shownModel && folded ? { ...shownModel, efforts } : shownModel;
          const wanted = touched && "effort" in touched ? touched.effort : (kept ?? roleEffort(picking.kind === "lead" ? null : role, sliderModel));
          // A folded model always runs at one of its listed efforts.
          const effort = folded ? (wanted && efforts.includes(wanted) ? wanted : efforts.includes("high") ? "high" : efforts[0]) : wanted;
          // What joins the team: the catalog entry for that effort, or the model with the effort beside it.
          const model = folded ? variants.find((variant) => variant.effort === effort)?.model : shownModel;
          const account = touched && "account" in touched ? touched.account : current?.provider === provider ? current.account : undefined;
          const choose = () => on && onPick(provider, model, { effort: folded ? undefined : effort, account });
          const set = (next: PickChoice) => setChoices((before) => ({ ...before, [key]: { effort, account, ...next } }));
          const why = privateLead ? t("not with a local lead") : !on ? (provider === "local" ? t("Ollama is not running") : t("not signed in")) : null;
          return (
            <div className={`model-card ${isCurrent ? "current" : ""} ${isSuggested ? "suggested" : ""} ${on ? "" : "off"}`} key={key}>
              <button aria-disabled={!on} className={`chart-pick model-card-main ${isCurrent ? "current" : ""} ${on ? "" : "off"}`} onClick={choose} title={model?.description} type="button">
                <ProviderLogo provider={provider} size={18} />
                <span className="chart-pick-name">
                  {shownModel?.name ?? t("{provider} default", { provider: PROVIDER_LABELS[provider] })}
                  {isCurrent && <span className="chart-badge current">{t("current")}</span>}
                  {isSuggested && <span className="chart-badge suggested">{t("suggested")}</span>}
                  {model?.needsCredits && <span className="chart-badge credits">{t("credits")}</span>}
                  {why && <span className="chart-badge">{why}</span>}
                  {provider === "local" && on && <span className="chart-badge free">{t("free")}</span>}
                </span>
                <span aria-hidden="true" className="model-rank">
                  {rank !== null && <i style={{ width: `${Math.round(rank * 100)}%` }} />}
                </span>
              </button>
              {!image && <UsageLeftMeter model={model} provider={provider} />}
              {on && !image && (
                <div className="model-card-controls">
                  {efforts.length > 0 && (
                    <div className="field model-card-field">
                      <EffortSwitch model={sliderModel} noDefault={folded} onChange={(next) => set({ effort: next })} value={effort} />
                    </div>
                  )}
                  <AccountSelect label={t("Account for {model}", { model: shownModel?.name ?? PROVIDER_LABELS[provider] })} onChange={(next) => set({ account: next })} provider={provider} value={account} />
                  <button className={`button button-small ${isSuggested ? "button-primary" : ""}`} onClick={choose} type="button">
                    {picking.kind === "add" && <IconPlus size={12} />} {action}
                  </button>
                </div>
              )}
              {/* Everything about the model, over the list while the pointer is on its row. */}
              <div className="model-details" role="tooltip">
                <strong>{shownModel?.name ?? PROVIDER_LABELS[provider]}</strong>
                {image ? (
                  <>
                    <span className="small muted">{[localKindLabel("image"), localFacts(model?.description)].filter(Boolean).join(" · ")}</span>
                    <ArtScore model={model} />
                  </>
                ) : model ? (
                  <>
                    <ModelScores effort={effort ?? effortInId(model.id)} model={model} />
                    <ModelDetails effort={effort ?? effortInId(model.id)} model={model} />
                  </>
                ) : (
                  <span className="small muted">{t("the account's choice")}</span>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {ranked.length === 0 && <span className="small muted">{t("No model to pick yet. Sign in to a provider in Providers.")}</span>}
      <ScoresSource />
    </section>
  );
}

/**
 * The saved helpers, first in "Add a helper": one click adds one as it was
 * saved. The built-in Local Artist leads them whenever a local image model
 * is installed.
 */
function HelperPresets({ catalogs, usable, onPick, onArtist }: { catalogs: Catalogs; usable: Provider[]; onPick: (preset: HelperPreset) => void; onArtist: (model: ProviderModel) => void }) {
  const presets = useStore((s) => s.helperPresets);
  const deleteHelperPreset = useStore((s) => s.deleteHelperPreset);
  const [exporting, setExporting] = useState<HelperPreset | null>(null);
  const artist = localImageModel(catalogs);
  if (presets.length === 0 && !artist) return null;
  const remove = async (preset: HelperPreset) => {
    const confirmed = await api.confirmDialog({
      title: t("Delete the helper preset “{name}”?", { name: preset.name }),
      message: t("Teams that already have this helper keep it."),
      okLabel: t("Delete"),
      cancelLabel: t("Keep it"),
      warning: true,
    });
    if (confirmed) await deleteHelperPreset(preset.id);
  };
  return (
    <div aria-label={t("Helper presets")} className="chart-presets" role="group">
      <span className="chart-presets-cap">{t("Helper presets")}</span>
      <div className="chart-presets-grid">
        {artist && (
          <div className="chart-preset">
            <button aria-label={`${t("Local Artist")} · ${artist.name} · ${t("free")}`} className="chart-pick" onClick={() => onArtist(artist)} title={localKindNote("image")} type="button">
              <span className="chart-pick-name">
                <ProviderLogo provider="local" size={16} />
                {t("Local Artist")}
                <span className="chip small chip-private">{t("free")}</span>
              </span>
              <span className="small muted">{artist.name}</span>
              <span className="chart-tags-row">
                <HelperTag role={null} worker={{ model: artist.id }} />
              </span>
            </button>
          </div>
        )}
        {presets.map((preset) => {
          const { worker } = preset;
          // A preset on a local image model needs that model, not Ollama.
          const image = isLocalImageModel(worker.model);
          const ready = image ? Boolean(catalogs.local?.some((model) => model.id === worker.model)) : usable.includes(worker.provider);
          const role = roleOf(worker);
          const model = modelName(catalogs, worker.provider, worker.model) ?? t("Account default");
          return (
            <div className="chart-preset" key={preset.id}>
              <button aria-disabled={!ready} aria-label={`${preset.name} · ${model}${worker.effort ? ` · ${worker.effort}` : ""} · ${image ? localKindLabel("image") : roleLabel(role)}`} className={`chart-pick ${ready ? "" : "off"}`} onClick={() => ready && onPick(preset)} title={worker.prompt ?? worker.note} type="button">
                <span className="chart-pick-name">
                  <ProviderLogo provider={worker.provider} size={16} />
                  {preset.name}
                  {!ready && <span className="chip small chip-warn">{image ? t("not downloaded") : t("not signed in")}</span>}
                </span>
                <span className="small muted">
                  {model}
                  {worker.effort ? ` · ${worker.effort}` : ""}
                </span>
                <span className="chart-tags-row">
                  <HelperTag role={role} worker={worker} />
                  {worker.prompt && (
                    <span className="chart-role-tag">
                      <IconDoc size={12} />
                      {t("instructions")}
                    </span>
                  )}
                </span>
              </button>
              {!IS_REMOTE && FEATURES.catalogs && (
                <button aria-label={t("Export the helper preset “{name}” for a catalog", { name: preset.name })} className="icon-button chart-preset-export" onClick={() => setExporting(preset)} title={t("Export for a catalog…")} type="button">
                  <IconExport size={12} />
                </button>
              )}
              <button aria-label={t("Delete the helper preset “{name}”", { name: preset.name })} className="icon-button chart-preset-delete" onClick={() => void remove(preset)} title={t("Delete preset")} type="button">
                <IconX size={12} />
              </button>
            </div>
          );
        })}
      </div>
      {exporting && <CatalogExport helper={exporting} onClose={() => setExporting(null)} />}
    </div>
  );
}

/** Saves the selected helper as a preset under its name. */
function SaveHelperPreset({ worker }: { worker: WorkerSlot }) {
  const presets = useStore((s) => s.helperPresets);
  const saveHelperPreset = useStore((s) => s.saveHelperPreset);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (!saved) return;
    const timer = window.setTimeout(() => setSaved(false), 3000);
    return () => window.clearTimeout(timer);
  }, [saved]);
  const name = worker.name.trim();
  const exists = presets.some((preset) => preset.name.toLowerCase() === name.toLowerCase());
  return (
    <>
      {saved && <span className="small muted">{t("Saved. It is in “Add a helper” on every team.")}</span>}
      <button
        className="button button-small"
        onClick={async () => {
          if (await saveHelperPreset(worker)) setSaved(true);
        }}
        title={t("Keeps its model, effort, what it does, when to use it and its own instructions")}
        type="button"
      >
        {exists ? t("Update helper preset") : t("Save as helper preset")}
      </button>
    </>
  );
}

/** A member's account, once its provider has more than one to choose from. */
function AccountField({ provider, value, note, onChange }: { provider: Provider; value: string | undefined; note: string; onChange: (account: string | undefined) => void }) {
  const count = useStore((s) => s.accounts[provider]?.length ?? 0);
  if (!ACCOUNT_PROVIDERS.includes(provider) || (count < 2 && !value)) return null;
  return (
    <div className="field">
      {t("Account")}
      <AccountSelect onChange={onChange} provider={provider} value={value} />
      <span className="small muted">{note}</span>
    </div>
  );
}

function ModelButton({ provider, name, onClick }: { provider: Provider; name: string; onClick: () => void }) {
  return (
    <button className="chart-model-button" onClick={onClick} type="button">
      <ProviderLogo provider={provider} size={18} />
      <span className="chart-grow">
        {name} <span className="muted">· {PROVIDER_LABELS[provider]}</span>
      </span>
      <span className="small muted">{t("Change")}</span>
    </button>
  );
}

export function TeamChart({ orchestrator, combo, onChange }: { orchestrator: OrchestratorChoice; combo: Combo; onChange: (orchestrator: OrchestratorChoice, combo: Combo) => void }) {
  const catalogs = useCatalogs();
  const accounts = useAccounts();
  const providers = useStore((s) => s.providers);
  const quotas = useStore((s) => s.quotas);
  const usable = usableProviders(providers);
  const [selected, setSelected] = useState<"lead" | number | null>(null);
  const [picking, setPicking] = useState<Picking | null>(null);
  const [pickRole, setPickRole] = useState<RoleId>("coder");
  const canvas = useRef<HTMLDivElement>(null);
  const [wires, setWires] = useState<string[]>([]);
  const loadHelperPresets = useStore((s) => s.loadHelperPresets);

  useEffect(() => {
    void loadHelperPresets();
  }, [loadHelperPresets]);

  const leadModel = findModel(catalogs, orchestrator.provider, orchestrator.model);
  const leadName = modelName(catalogs, orchestrator.provider, orchestrator.model) ?? leadModel?.name ?? t("Account default");
  const workers = combo.workers;
  const setWorkers = (next: WorkerSlot[]) => onChange(orchestrator, { ...combo, workers: next });
  const setWorker = (index: number, next: WorkerSlot) => setWorkers(workers.map((worker, at) => (at === index ? next : worker)));

  // The lines from the lead to each helper, drawn from where the nodes are.
  useLayoutEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const draw = () => {
      const box = element.getBoundingClientRect();
      const lead = element.querySelector<HTMLElement>("[data-chart='lead']");
      if (!lead) return;
      const from = lead.getBoundingClientRect();
      const x0 = from.left + from.width / 2 - box.left;
      const y0 = from.bottom - box.top;
      setWires(
        Array.from(element.querySelectorAll<HTMLElement>("[data-chart='helper']")).map((node) => {
          const to = node.getBoundingClientRect();
          const x1 = to.left + to.width / 2 - box.left;
          const y1 = to.top - box.top;
          const bend = y0 + Math.min(26, (y1 - y0) / 2);
          return `M${x0} ${y0} V${bend} H${x1} V${y1}`;
        }),
      );
    };
    draw();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(draw);
    observer?.observe(element);
    return () => observer?.disconnect();
  }, [workers.length, orchestrator.provider, orchestrator.model]);

  const hintFor = (worker: WorkerSlot): string | null => {
    if (orchestrator.provider === "local" && worker.provider !== "local") return t("A local lead does not hire it: its work would leave this computer");
    // A local image model needs no Ollama, only its own download.
    if (isLocalImageModel(worker.model)) return catalogs.local && !findModel(catalogs, "local", worker.model) ? t("This image model is not downloaded. Get it in Providers.") : null;
    if (!usable.includes(worker.provider)) return worker.provider === "local" ? t("Ollama is not running") : t("{provider} is not signed in", { provider: PROVIDER_LABELS[worker.provider] });
    if (accountChip(accounts, worker.provider, worker.account)?.gone) return t("Its account was removed. Pick another.");
    if (quotas[worker.provider]?.status === "rejected") return t("{provider} is out of quota", { provider: PROVIDER_LABELS[worker.provider] });
    if (worker.model && (catalogs[worker.provider]?.length ?? 0) > 0 && !findModel(catalogs, worker.provider, worker.model)) return t("Not in {provider}'s model list now", { provider: PROVIDER_LABELS[worker.provider] });
    if (findModel(catalogs, worker.provider, worker.model)?.needsCredits) return t("Uses credits beyond the plan");
    if (roleOf(worker) === "reviewer") {
      const others = [orchestrator.provider, ...workers.filter((other) => other !== worker).map((other) => other.provider)];
      if (others.every((provider) => provider === worker.provider)) return t("Reviews best on another provider");
    }
    return null;
  };

  // With nobody selected the model boxes stay on screen, ready to add a helper.
  const shown: Picking | null = picking ?? (selected === null ? { kind: "add" } : null);

  const pick = (provider: Provider, model: ProviderModel | undefined, choice: PickChoice) => {
    if (!shown) return;
    // An account belongs to its provider: one for another provider is dropped.
    const account = ACCOUNT_PROVIDERS.includes(provider) && choice.account ? { account: choice.account } : {};
    if (shown.kind === "lead") {
      const effort = choice.effort && model?.efforts.includes(choice.effort) ? choice.effort : undefined;
      onChange({ provider, ...(provider === "local" && orchestrator.resources ? { resources: orchestrator.resources } : {}), ...(model ? { model: model.id } : {}), ...(effort ? { effort } : {}), ...account }, combo);
      setSelected("lead");
    } else if (shown.kind === "add") {
      // An image model only makes pictures, whatever role was picked: it joins as a Local Artist.
      const taken = workers.map((entry) => entry.name);
      if (model && isLocalImageModel(model.id)) setWorkers([...workers, localArtistWorker(model.id, taken, t("Local Artist"))]);
      else {
        const { effort: _effort, ...worker } = roleWorker(pickRole, provider, model, taken, roleLabel(pickRole));
        const effort = choice.effort && model?.efforts.includes(choice.effort) ? choice.effort : undefined;
        setWorkers([...workers, { ...worker, ...(effort ? { effort } : {}), ...account }]);
      }
      // The boxes stay, so the next helper is one more click.
      setSelected(null);
    } else {
      const worker = workers[shown.index];
      if (worker) {
        const { effort: _effort, account: _account, ...moved } = onModel(worker, provider, model);
        const effort = choice.effort && model?.efforts.includes(choice.effort) ? choice.effort : undefined;
        setWorker(shown.index, isLocalImageModel(model?.id) ? moved : { ...moved, ...(effort ? { effort } : {}), ...account });
      }
      setSelected(shown.index);
    }
    setPicking(null);
  };

  const addArtist = (model: ProviderModel) => {
    setWorkers([...workers, localArtistWorker(model.id, workers.map((entry) => entry.name), t("Local Artist"))]);
    setSelected(null);
    setPicking(null);
  };

  const addPreset = (preset: HelperPreset) => {
    setWorkers([...workers, workerFromPreset(preset, workers.map((entry) => entry.name))]);
    setSelected(null);
    setPicking(null);
  };

  const sentence: ReactNode[] = [];
  sentence.push(<b key="lead">{leadName}</b>, " ", combo.nativeSubagents ? t("leads, and may start its own subagents") : t("leads"));
  if (workers.length === 0) sentence.push(t(", on its own."));
  else {
    sentence.push(". ");
    workers.forEach((worker, index) => {
      if (index > 0) sentence.push(index === workers.length - 1 ? t(" and ") : ", ");
      sentence.push(<b key={`w${index}`}>{worker.name || roleLabel(roleOf(worker))}</b>, ` ${roleDoes(roleOf(worker), worker)}`);
    });
    sentence.push(".");
  }

  const selectedWorker = typeof selected === "number" ? workers[selected] : undefined;
  const pickingMember = shown?.kind === "lead" ? orchestrator : shown?.kind === "worker" ? workers[shown.index] : undefined;
  const pickingCurrent = pickingMember
    ? { provider: pickingMember.provider, ...(pickingMember.model ? { model: pickingMember.model } : {}), ...(pickingMember.effort ? { effort: pickingMember.effort } : {}), ...(pickingMember.account ? { account: pickingMember.account } : {}) }
    : null;
  const leadAccount = accountChip(accounts, orchestrator.provider, orchestrator.account);

  return (
    <div className="team-chart">
      <p className="team-readout">{sentence}</p>
      <div aria-label={t("Team")} className="chart-canvas" ref={canvas} role="group">
        <svg aria-hidden="true" className="chart-wires">
          {wires.map((path, index) => (
            <path d={path} key={index} strokeDasharray={index === wires.length - 1 ? "4 4" : undefined} />
          ))}
        </svg>
        <div className="chart-lead-row">
          <button
            aria-pressed={selected === "lead"}
            className={`chart-node chart-lead ${selected === "lead" ? "selected" : ""}`}
            data-chart="lead"
            onClick={() => {
              setPicking(null);
              setSelected(selected === "lead" ? null : "lead");
            }}
            type="button"
          >
            <span className="chart-kicker">{t("Leads")}</span>
            <span className="chart-who">
              <ProviderLogo provider={orchestrator.provider} size={34} />
              <span className="chart-text">
                <span className="chart-name">{leadName}</span>
                <span className="chart-sub">{PROVIDER_LABELS[orchestrator.provider]}{combo.nativeSubagents ? ` · ${t("own subagents")}` : ""}</span>
              </span>
            </span>
            <EffortBar effort={orchestrator.effort} model={leadModel} />
            {leadAccount && <span className={`chart-account ${leadAccount.gone ? "gone" : ""}`}>{leadAccount.label}</span>}
            {leadAccount?.gone && <span className="chart-hint">{t("Its account was removed. Pick another.")}</span>}
            {!usable.includes(orchestrator.provider) && <span className="chart-hint">{t("{provider} is not signed in", { provider: PROVIDER_LABELS[orchestrator.provider] })}</span>}
            {leadModel?.needsCredits && <span className="chart-hint">{t("Uses credits beyond the plan")}</span>}
          </button>
        </div>
        <div className="chart-helpers">
          {workers.map((worker, index) => {
            const role = roleOf(worker);
            const model = findModel(catalogs, worker.provider, worker.model);
            const hint = hintFor(worker);
            const own = accountChip(accounts, worker.provider, worker.account);
            return (
              <button
                aria-pressed={selected === index}
                className={`chart-node ${selected === index ? "selected" : ""}`}
                data-chart="helper"
                key={index}
                onClick={() => {
                  setPicking(null);
                  setSelected(selected === index ? null : index);
                }}
                type="button"
              >
                <span className="chart-who">
                  <ProviderLogo provider={worker.provider} size={28} />
                  <span className="chart-text">
                    <span className="chart-name">{worker.name || roleLabel(role)}</span>
                    <span className="chart-sub">{modelName(catalogs, worker.provider, worker.model) ?? t("Account default")}</span>
                  </span>
                </span>
                <span className="chart-tags-row">
                  <HelperTag role={role} worker={worker} />
                  {worker.prompt && (
                    <span className="chart-role-tag" title={worker.prompt}>
                      <IconDoc size={12} />
                      {t("instructions")}
                    </span>
                  )}
                </span>
                {!isLocalImageModel(worker.model) && <EffortBar effort={worker.effort} model={model} />}
                {own && <span className={`chart-account ${own.gone ? "gone" : ""}`}>{own.label}</span>}
                {hint && <span className="chart-hint">{hint}</span>}
              </button>
            );
          })}
          <button
            className={`chart-slot ${shown?.kind === "add" ? "selected" : ""}`}
            data-chart="helper"
            onClick={() => {
              setSelected(null);
              setPickRole("coder");
              setPicking({ kind: "add" });
            }}
            type="button"
          >
            <IconPlus size={18} />
            {t("Add a helper")}
          </button>
        </div>
      </div>

      <p className="small muted chart-help">{t("Click someone on the team to change them. Below, every model you can add.")}</p>
      {shown ? (
        <ModelPicker
          standing={picking === null}
          catalogs={catalogs}
          current={pickingCurrent}
          lead={orchestrator.provider}
          onArtist={addArtist}
          onCancel={() => setPicking(null)}
          onPick={pick}
          onPreset={addPreset}
          onRole={setPickRole}
          picking={shown}
          role={shown.kind === "add" ? pickRole : shown.kind === "worker" ? roleOf(workers[shown.index] ?? { capabilities: [] }) : null}
          usable={usable}
        />
      ) : selected === "lead" ? (
        <section aria-label={t("Who leads")} className="chart-inspector">
          <div className="chart-inspector-grid">
            <div className="field">
              {t("Model")}
              <ModelButton name={leadName} onClick={() => setPicking({ kind: "lead" })} provider={orchestrator.provider} />
            </div>
            <div className="field">
              {t("Effort")}
              <EffortSwitch
                model={leadModel}
                onChange={(effort) => {
                  const { effort: _effort, ...rest } = orchestrator;
                  onChange({ ...rest, ...(effort ? { effort } : {}) }, combo);
                }}
                value={orchestrator.effort}
              />
            </div>
            <AccountField
              onChange={(account) => {
                const { account: _account, ...rest } = orchestrator;
                onChange({ ...rest, ...(account ? { account } : {}) }, combo);
              }}
              provider={orchestrator.provider}
              note={t("A session started from this team opens on it.")}
              value={orchestrator.account}
            />
          </div>
          <ModelScores effort={orchestrator.effort ?? effortInId(orchestrator.model)} model={leadModel} />
          {orchestrator.provider === "local" && orchestrator.model?.startsWith("@agent/") && <MemberResources
            worker={{ ...orchestrator, name: "", capabilities: [] }} onChange={({ name: _name, capabilities: _capabilities, ...choice }) => onChange(choice, combo)} />}
          <label className="small row">
            <input checked={combo.nativeSubagents} onChange={(event) => onChange(orchestrator, { ...combo, nativeSubagents: event.target.checked })} type="checkbox" />
            {t("It may also start its own {provider} subagents", { provider: PROVIDER_LABELS[orchestrator.provider] })}
          </label>
          <AgentChatSwitch onChange={(agentChat) => onChange(orchestrator, withAgentChat(combo, agentChat))} value={combo.agentChat ?? DEFAULT_AGENT_CHAT} />
        </section>
      ) : selectedWorker && typeof selected === "number" ? (
        <section aria-label={selectedWorker.name} className="chart-inspector">
          <div className="row">
            <input aria-label={t("Helper name")} className="input chart-name-input" onChange={(event) => setWorker(selected, { ...selectedWorker, name: event.target.value })} value={selectedWorker.name} />
            <span className="composer-spacer" />
            <SaveHelperPreset worker={selectedWorker} />
            <button
              className="button button-small"
              onClick={() => {
                setWorkers(workers.filter((_, at) => at !== selected));
                setSelected(null);
              }}
              type="button"
            >
              {t("Remove helper")}
            </button>
          </div>
          <div className="chart-inspector-grid">
            <div className="field">
              {t("Model")}
              <ModelButton name={modelName(catalogs, selectedWorker.provider, selectedWorker.model) ?? t("Account default")} onClick={() => setPicking({ kind: "worker", index: selected })} provider={selectedWorker.provider} />
            </div>
            {isLocalImageModel(selectedWorker.model) ? (
              // An image model has no effort, and no role but making pictures.
              <div className="field">
                {localKindLabel("image")}
                <span className="small muted">{localKindNote("image")}</span>
              </div>
            ) : (
              <div className="field">
                {t("Effort")}
                <EffortSwitch
                  model={findModel(catalogs, selectedWorker.provider, selectedWorker.model)}
                  onChange={(effort) => {
                    const { effort: _effort, ...rest } = selectedWorker;
                    setWorker(selected, { ...rest, ...(effort ? { effort } : {}) });
                  }}
                  value={selectedWorker.effort}
                />
              </div>
            )}
            <AccountField
              onChange={(account) => {
                const { account: _account, ...rest } = selectedWorker;
                setWorker(selected, { ...rest, ...(account ? { account } : {}) });
              }}
              provider={selectedWorker.provider}
              note={t("Two helpers on the same provider can use different accounts.")}
              value={selectedWorker.account}
            />
          </div>
          {!isLocalImageModel(selectedWorker.model) && <ModelScores effort={selectedWorker.effort ?? effortInId(selectedWorker.model)} model={findModel(catalogs, selectedWorker.provider, selectedWorker.model)} />}
          {!isLocalImageModel(selectedWorker.model) && (
            <div className="field">
              {t("What it does")}
              <div className="chart-roles" role="group">
                {ROLE_IDS.map((id) => (
                  <button aria-pressed={roleOf(selectedWorker) === id} className={`chart-role ${roleOf(selectedWorker) === id ? "on" : ""}`} key={id} onClick={() => setWorker(selected, withRole(selectedWorker, id))} type="button">
                    <RoleIcon role={id} />
                    {roleLabel(id)}
                  </button>
                ))}
              </div>
            </div>
          )}
          <label className="field">
            {t("When to use it")}
            <input
              aria-label={t("When to use this helper")}
              className="input"
              onChange={(event) => {
                const { note: _note, ...rest } = selectedWorker;
                setWorker(selected, { ...rest, ...(event.target.value ? { note: event.target.value } : {}) });
              }}
              placeholder={t("Read by the lead, for example “all image and icon work”")}
              value={selectedWorker.note ?? ""}
            />
          </label>
          <MemberResources key={selected} worker={selectedWorker} onChange={(worker) => setWorker(selected, worker)} />
          <label className="field">
            {t("Its own instructions")}
            <textarea
              aria-label={t("Its own instructions")}
              className="input chart-prompt"
              maxLength={4000}
              onChange={(event) => {
                const { prompt: _prompt, ...rest } = selectedWorker;
                setWorker(selected, { ...rest, ...(event.target.value ? { prompt: event.target.value } : {}) });
              }}
              placeholder={t("Sent with every task it gets, for example “Write tests with Vitest” or “Flat pastel art style, no gradients”")}
              rows={3}
              value={selectedWorker.prompt ?? ""}
            />
          </label>
          <details className="chart-tags">
            <summary className="small muted">{t("Fine-tune what it is good at")}</summary>
            <div className="row wrap">
              {WORKER_CAPABILITIES.map((capability) => {
                const on = selectedWorker.capabilities.includes(capability);
                return (
                  <button
                    aria-pressed={on}
                    className={`chip chip-button small ${on ? "chip-on" : ""}`}
                    key={capability}
                    onClick={() => setWorker(selected, { ...selectedWorker, capabilities: on ? selectedWorker.capabilities.filter((own) => own !== capability) : [...selectedWorker.capabilities, capability] })}
                    type="button"
                  >
                    {capability}
                  </button>
                );
              })}
            </div>
          </details>
        </section>
      ) : null}
    </div>
  );
}
