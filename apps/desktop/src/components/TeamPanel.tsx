/**
 * The Team panel: who works in this conversation, beside the conversation.
 *
 * It shows the lead, the helpers on the team now and the ones that could
 * join, and lets the person change all of it while the session runs: bring a
 * helper in, send one back, change its model, effort or role, choose where
 * helpers may run, and keep the result as a saved team for other
 * conversations.
 *
 * In auto mode the lead does the same by itself (the host's `add_worker` and
 * `remove_worker` tools): it starts alone, and what it brings in shows up
 * here as it happens. Every change is the session's team at once; the next
 * `delegate` reads it.
 */
import { useMemo, useState } from "react";
import { EMPTY_COMBO, PROVIDER_LABELS, asConfigOptions, isEffortOption, type AutoTeam, type Combo, type OrchestratorChoice, type WorkerSlot } from "@thingmaker/contracts";
import { useStore } from "../store";
import { autoSources, dismissHelper, filteredSources, hireHelper, refreshTeam, savedCombo, tidyFilter, type AutoContext, type AutoSource } from "../autoTeam";
import { isOpen, newPreset, presetMatches, tidyCombo, uniqueName } from "../team";
import { ROLE_IDS, closestRole, modelName, onModel, usableProviders, withRole, type RoleId } from "../teamRoles";
import { useAccounts } from "./ModelProfile";
import { ProviderLogo } from "./ProviderLogo";
import { RoleIcon, roleLabel } from "./TeamChart";
import { IconCheck, IconChevron, IconPlus, IconSpark, IconX } from "./icons";
import { t } from "../i18n";

/**
 * Where helpers may run: a tick per provider (per account, where a provider
 * has several) and one switch for this computer's models only. Shared by the
 * new-session composer's menu and the panel.
 */
export function SourceFilters({ sources, filter, onChange, inMenu = false }: { sources: AutoSource[]; filter: AutoTeam; onChange: (filter: AutoTeam) => void; /** Inside a menu its rows are menu items; in the panel, plain checkboxes. */ inMenu?: boolean }) {
  const role = inMenu ? "menuitemcheckbox" : "checkbox";
  const off = filter.off ?? [];
  const localOnly = filter.localOnly === true;
  const hasLocal = sources.some((source) => source.provider === "local");
  const toggle = (key: string) => onChange(tidyFilter({ ...filter, off: off.includes(key) ? off.filter((entry) => entry !== key) : [...off, key] }));
  return (
    <>
      {sources.map((source) => {
        // With only this computer's models, the others are out whatever their tick says.
        const ruledOut = localOnly && source.provider !== "local";
        const on = !off.includes(source.key) && !ruledOut;
        return (
          <button aria-checked={on} className="context-item context-item-row" disabled={ruledOut} key={source.key} onClick={() => toggle(source.key)} role={role} type="button">
            {on ? <IconCheck size={12} /> : <span className="home-choice-slot" />}
            <ProviderLogo provider={source.provider} size={14} />
            {PROVIDER_LABELS[source.provider]}
            {source.label && <span className="muted">· {source.label}</span>}
          </button>
        );
      })}
      <button
        aria-checked={localOnly}
        className="context-item context-item-row source-filter-local"
        disabled={!hasLocal && !localOnly}
        onClick={() => onChange(tidyFilter({ ...filter, localOnly: !localOnly }))}
        role={role}
        title={hasLocal ? t("Helpers run only on models on this computer: nothing leaves it and nothing is spent.") : t("No local models are set up on this computer.")}
        type="button"
      >
        {localOnly ? <IconCheck size={12} /> : <span className="home-choice-slot" />}
        {t("Local models only")}
      </button>
    </>
  );
}

/** One helper: who it is, and (open) what can be changed about it. */
function HelperRow({ worker, working, onTeam, open, onToggle, onMove, onChange }: { worker: WorkerSlot; working: boolean; onTeam: boolean; open: boolean; onToggle: () => void; onMove: () => void; onChange: (next: WorkerSlot) => void }) {
  const catalogs = useStore((s) => s.providerModels);
  const role = closestRole(worker);
  const models = catalogs[worker.provider] ?? [];
  const model = models.find((entry) => entry.id === worker.model);
  const shownModel = modelName(catalogs, worker.provider, worker.model) ?? t("Account default");
  return (
    <li className={`team-panel-helper ${onTeam ? "" : "team-panel-benched"} ${open ? "team-panel-helper-open" : ""}`}>
      <div className="team-panel-row">
        <button aria-expanded={open} className="team-panel-who" onClick={onToggle} title={worker.note} type="button">
          <ProviderLogo provider={worker.provider} size={22} />
          <span className="team-panel-text">
            <span className="team-panel-name">
              {worker.name}
              {working && <span className="team-panel-working">{t("working")}</span>}
            </span>
            <span className="small muted">
              <RoleIcon role={role} size={11} /> {roleLabel(role)} · {shownModel}
              {worker.effort ? ` · ${worker.effort}` : ""}
            </span>
          </span>
          <IconChevron open={open} size={11} />
        </button>
        <button
          aria-label={onTeam ? t("Remove {name} from the team", { name: worker.name }) : t("Add {name} to the team", { name: worker.name })}
          className="icon-button team-panel-move"
          onClick={onMove}
          title={onTeam ? t("Remove from the team") : t("Add to the team")}
          type="button"
        >
          {onTeam ? <IconX size={13} /> : <IconPlus size={13} />}
        </button>
      </div>
      {open && (
        <div className="team-panel-edit">
          {worker.note && <p className="small muted team-panel-note">{worker.note}</p>}
          <label className="team-panel-field">
            <span className="small muted">{t("Role")}</span>
            <select className="select" onChange={(event) => onChange(withRole(worker, event.target.value as RoleId))} value={role ?? ""}>
              {role === null && <option value="">{roleLabel(null)}</option>}
              {ROLE_IDS.map((id) => (
                <option key={id} value={id}>
                  {roleLabel(id)}
                </option>
              ))}
            </select>
          </label>
          {models.length > 0 && (
            <label className="team-panel-field">
              <span className="small muted">{t("Model")}</span>
              <select className="select" onChange={(event) => onChange(onModel(worker, worker.provider, models.find((entry) => entry.id === event.target.value)))} value={worker.model ?? ""}>
                {!model && <option value={worker.model ?? ""}>{shownModel}</option>}
                {models.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {model && model.efforts.length > 0 && (
            <label className="team-panel-field">
              <span className="small muted">{t("Effort")}</span>
              <select
                className="select"
                onChange={(event) => {
                  const { effort: _effort, ...rest } = worker;
                  onChange(event.target.value ? { ...rest, effort: event.target.value } : rest);
                }}
                value={worker.effort ?? ""}
              >
                <option value="">{t("Default")}</option>
                {model.efforts.map((effort) => (
                  <option key={effort} value={effort}>
                    {effort}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}
    </li>
  );
}

export function TeamPanel({ sessionId, onClose }: { sessionId: string; onClose: () => void }) {
  const session = useStore((s) => s.sessions[sessionId]);
  const stored = useStore((s) => s.teams[sessionId]);
  const pending = useStore((s) => s.pendingProvider[sessionId]);
  const jobs = useStore((s) => s.jobs[sessionId]);
  const providers = useStore((s) => s.providers);
  const catalogs = useStore((s) => s.providerModels);
  const quotas = useStore((s) => s.quotas);
  const presets = useStore((s) => s.teamPresets);
  const helperPresets = useStore((s) => s.helperPresets);
  const prefOff = useStore((s) => s.uiPrefs.autoTeamOff);
  const prefLocalOnly = useStore((s) => s.uiPrefs.autoTeamLocalOnly);
  const saveTeam = useStore((s) => s.saveTeam);
  const saveTeamPreset = useStore((s) => s.saveTeamPreset);
  const setView = useStore((s) => s.setView);
  const accounts = useAccounts();
  const [opened, setOpened] = useState<string | null>(null);
  const [naming, setNaming] = useState<string | null>(null);
  const [savedAs, setSavedAs] = useState<string | null>(null);
  // A team the person manages has no filters of its own: these are for its suggestions.
  const [ownFilter, setOwnFilter] = useState<AutoTeam>(() => tidyFilter({ ...(prefOff ? { off: prefOff } : {}), ...(prefLocalOnly ? { localOnly: true } : {}) }));

  const team: Combo = stored ?? EMPTY_COMBO;
  const auto = team.auto !== undefined;
  const filter = team.auto ?? ownFilter;
  const sources = useMemo(() => autoSources(usableProviders(providers), accounts), [providers, accounts]);

  const lead = useMemo((): OrchestratorChoice | null => {
    if (!session) return null;
    const options = asConfigOptions(session.projection.configOptions ?? session.snapshot.configOptions);
    const value = (option: { currentValue?: unknown } | undefined) => (typeof option?.currentValue === "string" && option.currentValue !== "default" ? option.currentValue : undefined);
    const model = pending ? pending.model : value(options.find((option) => option.configId === "model"));
    const effort = pending ? pending.effort : value(options.find((option) => isEffortOption(option.configId)));
    return { provider: pending?.provider ?? session.snapshot.provider, ...(model ? { model } : {}), ...(effort ? { effort } : {}) };
  }, [session, pending]);

  const context = useMemo((): AutoContext | null => (lead ? { catalogs, sources, quotas, lead: { provider: lead.provider, model: lead.model ?? null } } : null), [catalogs, sources, quotas, lead]);
  // A team without a bench (a saved one, or none) still gets suggestions, picked now.
  const full = useMemo(() => (team.bench?.length || !context ? team : refreshTeam(team, context, filter)), [team, context, filter]);

  if (!session || !lead || !context) return null;
  const bench = full.bench ?? [];
  const busy = new Set((jobs ?? []).filter((job) => isOpen(job) && !job.chat).map((job) => job.worker));
  const save = (next: Combo) => {
    setSavedAs(null);
    void saveTeam(sessionId, next);
  };
  const setAuto = (on: boolean) => {
    if (on) return save({ ...refreshTeam(team, context, filter), auto: tidyFilter(filter) });
    const { auto: _auto, ...rest } = full;
    save(rest);
  };
  const setFilter = (next: AutoTeam) => {
    setOwnFilter(next);
    const refreshed = refreshTeam(team, context, next);
    // Suggestions for a team the person manages are not worth a write, unless a helper just left under the filter.
    if (auto) save({ ...refreshed, auto: tidyFilter(next) });
    else if (refreshed.workers.length !== team.workers.length || team.bench?.length) save(refreshed);
  };
  const edit = (name: string, next: WorkerSlot, onTeam: boolean) =>
    save(onTeam ? { ...full, workers: full.workers.map((worker) => (worker.name === name ? next : worker)) } : { ...full, bench: bench.map((worker) => (worker.name === name ? next : worker)) });
  const addSaved = (id: string) => {
    const helper = helperPresets.find((entry) => entry.id === id);
    if (!helper) return;
    const name = uniqueName(helper.name, [...full.workers, ...bench].map((worker) => worker.name));
    save({ ...full, workers: [...full.workers, { ...helper.worker, name }] });
  };
  const current = presets.find((preset) => presetMatches(preset, lead.provider, team));
  const keep = async () => {
    const name = (naming ?? "").trim();
    if (!name) return;
    const preset = { ...newPreset(name, presets.map((entry) => entry.name)), orchestrator: lead, combo: savedCombo(tidyCombo(team)) };
    await saveTeamPreset(preset);
    setNaming(null);
    setSavedAs(preset.name);
  };
  const leadModel = modelName(catalogs, lead.provider, lead.model) ?? t("Account default");
  const allowed = filteredSources(sources, filter).length;

  return (
    <aside aria-label={t("Team")} className="team-panel">
      <header className="team-panel-head">
        <strong>{t("Team")}</strong>
        {current && <span className="chip small" title={t("This is the saved team “{name}”", { name: current.name })}>{current.name}</span>}
        <span className="composer-spacer" />
        <button aria-label={t("Close the Team panel")} className="icon-button" onClick={onClose} title={t("Close")} type="button">
          <IconX size={14} />
        </button>
      </header>

      <div className="team-panel-body">
        <div aria-label={t("Who decides the team")} className="team-panel-mode" role="radiogroup">
          <button aria-checked={auto} className={`team-panel-mode-item ${auto ? "team-panel-mode-on" : ""}`} onClick={() => !auto && setAuto(true)} role="radio" type="button">
            <IconSpark size={12} /> {t("Auto")}
          </button>
          <button aria-checked={!auto} className={`team-panel-mode-item ${auto ? "" : "team-panel-mode-on"}`} onClick={() => auto && setAuto(false)} role="radio" type="button">
            {t("Manual")}
          </button>
        </div>
        <p className="small muted team-panel-hint">
          {auto
            ? t("The lead works alone until the work calls for help, then brings helpers in and sends them back. You can change the team at any time.")
            : t("The team is exactly who you put on it. The lead hands work only to these helpers.")}
        </p>

        <section className="team-panel-section">
          <h3 className="team-panel-title">{t("Structure")}</h3>
          <div className="team-panel-lead">
            <ProviderLogo provider={lead.provider} size={28} />
            <span className="team-panel-text">
              <span className="team-panel-name">
                {leadModel} <span className="team-card-leads">{t("leads")}</span>
              </span>
              <span className="small muted">
                {PROVIDER_LABELS[lead.provider]}
                {lead.effort ? ` · ${lead.effort}` : ""}
              </span>
            </span>
          </div>
          {full.workers.length === 0 ? (
            <p className="small muted team-panel-empty">{auto ? t("No helpers yet: the lead is working alone.") : t("No helpers: the lead works alone.")}</p>
          ) : (
            <ul className="team-panel-list team-panel-tree">
              {full.workers.map((worker) => (
                <HelperRow
                  key={worker.name}
                  onChange={(next) => edit(worker.name, next, true)}
                  onMove={() => save(dismissHelper(full, worker.name))}
                  onTeam
                  onToggle={() => setOpened(opened === worker.name ? null : worker.name)}
                  open={opened === worker.name}
                  worker={worker}
                  working={busy.has(worker.name)}
                />
              ))}
            </ul>
          )}
        </section>

        <section className="team-panel-section">
          <h3 className="team-panel-title">
            {auto ? t("Available") : t("Suggested")} <span className="muted">{bench.length}</span>
          </h3>
          {bench.length === 0 ? (
            <p className="small muted team-panel-empty">{allowed === 0 ? t("No provider is allowed: tick one under Filters.") : t("Nobody else fits the filters.")}</p>
          ) : (
            <ul className="team-panel-list">
              {bench.map((worker) => (
                <HelperRow
                  key={worker.name}
                  onChange={(next) => edit(worker.name, next, false)}
                  onMove={() => save(hireHelper(full, worker.name))}
                  onTeam={false}
                  onToggle={() => setOpened(opened === worker.name ? null : worker.name)}
                  open={opened === worker.name}
                  worker={worker}
                  working={false}
                />
              ))}
            </ul>
          )}
          {helperPresets.length > 0 && (
            <select aria-label={t("Add a saved helper")} className="select team-panel-select" onChange={(event) => addSaved(event.target.value)} value="">
              <option value="">{t("Add a saved helper…")}</option>
              {helperPresets.map((helper) => (
                <option key={helper.id} value={helper.id}>
                  {helper.name}
                </option>
              ))}
            </select>
          )}
        </section>

        <section className="team-panel-section">
          <h3 className="team-panel-title">
            {t("Filters")} <span className="muted">{t("Helpers may run on")}</span>
          </h3>
          <div className="team-panel-filters" role="group">
            <SourceFilters filter={filter} onChange={setFilter} sources={sources} />
          </div>
        </section>

        <section className="team-panel-section">
          <h3 className="team-panel-title">{t("Reuse")}</h3>
          {naming === null ? (
            <div className="team-panel-actions">
              <button className="button" disabled={full.workers.length === 0} onClick={() => setNaming(current?.name ?? "")} title={full.workers.length === 0 ? t("Add a helper first: a team is a lead and its helpers.") : t("Keep these helpers as a team for other conversations")} type="button">
                {t("Save as a team…")}
              </button>
              <button className="link small" onClick={() => setView({ kind: "teams" })} type="button">
                {t("Go to Teams…")}
              </button>
            </div>
          ) : (
            <form
              className="team-panel-save"
              onSubmit={(event) => {
                event.preventDefault();
                void keep();
              }}
            >
              <input aria-label={t("Team name")} autoFocus className="input" onChange={(event) => setNaming(event.target.value)} placeholder={t("Team name")} value={naming} />
              <button className="button button-primary" disabled={!naming.trim()} type="submit">
                {t("Save")}
              </button>
              <button className="button" onClick={() => setNaming(null)} type="button">
                {t("Cancel")}
              </button>
            </form>
          )}
          {savedAs && <p className="small team-panel-saved" role="status">{t("Saved as “{name}”. Pick it when you start a conversation, or from the team chip.", { name: savedAs })}</p>}
          {presets.length > 0 && (
            <select
              aria-label={t("Use a saved team's helpers")}
              className="select team-panel-select"
              onChange={(event) => {
                const preset = presets.find((entry) => entry.id === event.target.value);
                if (preset) save(tidyCombo(preset.combo));
              }}
              value=""
            >
              <option value="">{t("Use a saved team's helpers…")}</option>
              {presets.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.name}
                </option>
              ))}
            </select>
          )}
        </section>
      </div>
    </aside>
  );
}
