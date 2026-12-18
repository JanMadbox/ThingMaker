/**
 * The parts of a model's box in the team editor: what the model is best at
 * with its scores (modelProfiles.ts), and which of its provider's accounts a
 * member runs on.
 */
import { useEffect, type ReactNode } from "react";
import { ACCOUNT_PROVIDERS, type AccountView, type Provider, type ProviderModel } from "@thingmaker/contracts";
import { api } from "../ipc";
import { useStore } from "../store";
import { PROFILE_SOURCE, artFor, profileFor, usageLeft, scoreRows, type ProfileKind, type ScoreRow } from "../modelProfiles";
import { IconAgents, IconBolt, IconBrain, IconCheckCircle, IconCode, IconExternal, IconPalette, IconSpark, IconSummit, IconUndo } from "./icons";
import { t } from "../i18n";
import { untilText } from "./UsageMeter";

function KindIcon({ kind, size = 13 }: { kind: ProfileKind; size?: number }) {
  switch (kind) {
    case "deep":
      return <IconSummit size={size} />;
    case "allround":
      return <IconAgents size={size} />;
    case "value":
      return <IconCode size={size} />;
    case "fast":
      return <IconBolt size={size} />;
    case "web":
      return <IconSpark size={size} />;
    case "facts":
      return <IconCheckCircle size={size} />;
    case "old":
      return <IconUndo size={size} />;
  }
}

function kindLabel(kind: ProfileKind): string {
  switch (kind) {
    case "deep":
      return t("Deep work");
    case "allround":
      return t("All-rounder");
    case "value":
      return t("Coding value");
    case "fast":
      return t("Fast and cheap");
    case "web":
      return t("Web and UI");
    case "facts":
      return t("Reliable facts");
    case "old":
      return t("Older model");
  }
}

function scoreLabel(key: ScoreRow["key"]): string {
  switch (key) {
    case "intelligence":
      return t("Smart");
    case "coding":
      return t("Code");
    case "art":
      return t("Looks");
    case "speed":
      return t("Fast");
    case "cost":
      return t("Cost");
  }
}

function scoreHint(key: ScoreRow["key"]): string {
  switch (key) {
    case "intelligence":
      return t("Artificial Analysis Intelligence Index, 0 to 100");
    case "coding":
      return t("Terminal-Bench 4.1: agentic coding tasks solved, at its highest effort");
    case "art":
      return t("How people rate the look of what it builds: blind votes on arena.ai's WebDev board");
    case "speed":
      return t("Output speed, tokens per second");
    case "cost":
      return t("Dollars per benchmark task at its highest effort (API prices). One $ is cheap, three is expensive.");
  }
}

/** Dollars per benchmark task as one to three dollar signs: 1 cheap, 3 expensive. */
export function costLevel(cost: number): 1 | 2 | 3 {
  return cost <= 2 ? 1 : cost <= 8 ? 2 : 3;
}

/** Output tokens per second as one to three bolts. */
export function speedLevel(speed: number): 1 | 2 | 3 {
  return speed < 70 ? 1 : speed < 130 ? 2 : 3;
}

/** A round gauge with what it measures in the middle. */
function Ring({ fill, children }: { fill: number; children: ReactNode }) {
  const r = 16;
  const around = 2 * Math.PI * r;
  return (
    <span className="model-ring">
      <svg height="40" viewBox="0 0 40 40" width="40">
        <circle className="model-ring-track" cx="20" cy="20" fill="none" r={r} strokeWidth="4" />
        <circle className="model-ring-fill" cx="20" cy="20" fill="none" r={r} strokeDasharray={`${around * fill} ${around}`} strokeLinecap="round" strokeWidth="4" transform="rotate(-90 20 20)" />
      </svg>
      <span className="model-ring-icon">{children}</span>
    </span>
  );
}

/** A model's full details in words and numbers, for the card that opens over its row. */
export function ModelDetails({ model, effort }: { model: ProviderModel | undefined; effort?: string | undefined }) {
  const found = profileFor(model);
  if (!found) return <span className="small muted">{t("No independent scores yet")}</span>;
  const { profile, exact } = found;
  const { rows, atEffort } = scoreRows(profile, effort);
  return (
    <>
      <span className="small model-best">{profile.bestAt}</span>
      <span className="model-facts">
        {rows.map((row) => (
          <span className="model-fact" key={row.key}>
            <span className="small muted">{scoreLabel(row.key)}</span>
            <b>{row.value}</b>
          </span>
        ))}
      </span>
      {(atEffort || !exact) && (
        <span className="small muted">{[atEffort ? t("Smarts at {effort} effort.", { effort: atEffort }) : null, exact ? null : t("Scores are {rated}'s: this version was not measured.", { rated: profile.rated })].filter(Boolean).join(" ")}</span>
      )}
    </>
  );
}

/** An image model's box: one gauge for how good its pictures are. */
export function ArtScore({ model }: { model: ProviderModel | undefined }) {
  const art = artFor(model);
  if (!art) return null;
  return (
    <span className="model-profile">
      <span className="model-meters">
        <span aria-label={`${t("Pictures")}: ${art.elo} Elo`} className="model-meter" role="img" title={`${art.elo} Elo · ${t("How good its pictures are: blind votes in the Artificial Analysis image arena")}`}>
          <span aria-hidden="true" className="model-meter-graphic">
            <Ring fill={art.fill}>
              <IconPalette size={16} />
            </Ring>
          </span>
        </span>
      </span>
    </span>
  );
}

/** A score this close to the best of every model counts as standing out. */
const STANDS_OUT = 0.88;

/**
 * A model at a glance: what it stands out at, and four bars (smarts, coding,
 * speed, low cost) in the same place on every box so models compare by eye.
 * A bar near the best of all models is lit. The numbers sit in the tooltips.
 * `effort` moves the Smarts bar to that effort where it was measured.
 */
export function ModelScores({ model, effort, compact = false }: { model: ProviderModel | undefined; effort?: string | undefined; compact?: boolean }) {
  const found = profileFor(model);
  if (!found) return compact ? null : <span className="small muted model-unrated">{t("No independent scores yet")}</span>;
  const { profile, exact } = found;
  const { rows, atEffort } = scoreRows(profile, effort);
  const note = [profile.bestAt, atEffort ? t("Smarts at {effort} effort.", { effort: atEffort }) : null, exact ? null : t("Scores are {rated}'s: this version was not measured.", { rated: profile.rated })].filter(Boolean).join(" ");
  return (
    <span className={`model-profile ${compact ? "compact" : ""}`} title={note}>
      <span className={`model-kind model-kind-${profile.kind}`}>
        <KindIcon kind={profile.kind} />
        {kindLabel(profile.kind)}
      </span>
      <span className="model-meters">
        {rows.map((row) => (
          <span aria-label={`${scoreLabel(row.key)}: ${row.value}`} className={`model-meter model-meter-${row.key} ${row.fill >= STANDS_OUT ? "top" : ""}`} key={row.key} role="img" title={`${row.value} · ${scoreHint(row.key)}`}>
            <span aria-hidden="true" className="model-meter-graphic">
              {row.key === "intelligence" || row.key === "coding" || row.key === "art" ? (
                <Ring fill={row.fill}>{row.key === "intelligence" ? <IconBrain size={16} /> : row.key === "coding" ? <IconCode size={16} /> : <IconPalette size={16} />}</Ring>
              ) : row.key === "speed" ? (
                [1, 2, 3].map((step) => (
                  <span className={step <= speedLevel(profile.speed ?? 0) ? "on" : ""} key={step}>
                    <IconBolt size={15} />
                  </span>
                ))
              ) : (
                [1, 2, 3].map((step) => (
                  <span className={`model-dollar ${step <= costLevel(profile.cost ?? 0) ? "on" : ""}`} key={step}>
                    $
                  </span>
                ))
              )}
            </span>
          </span>
        ))}
      </span>
    </span>
  );
}

/**
 * How much of the subscription is left for a model: a small battery with the
 * percentage, the same unit on every row. Nothing when the provider gave no
 * reading (not signed in, an API key, a local model).
 */
export function UsageLeftMeter({ provider, model }: { provider: Provider; model: ProviderModel | undefined }) {
  const quota = useStore((s) => s.quotas[provider]);
  const left = usageLeft(provider, model, quota?.windows);
  if (!left) return <span aria-hidden="true" className="model-usage empty" />;
  // The same scale as the sidebar: 0 is nothing used, 100 is all of it.
  const used = 100 - Math.round(left.percent);
  const reset = left.resetsAt !== undefined ? left.resetsAt * 1000 - Date.now() : null;
  const title = [t("{percent} of 100 used of your plan for this model ({window})", { percent: used, window: left.kind.replace(/[_-]/g, " ") }), reset !== null && reset > 0 ? t("refills in {time}", { time: untilText(reset) }) : null].filter(Boolean).join(" · ");
  return (
    <span aria-label={title} className={`model-usage ${used > 75 ? "low" : ""}`} role="img" title={title}>
      <span aria-hidden="true" className="model-usage-bar">
        <i style={{ width: `${used}%` }} />
      </span>
      <span aria-hidden="true">{used}</span>
    </span>
  );
}

/** Where the scores come from, as a link under the model boxes. */
export function ScoresSource() {
  return (
    <p className="small muted model-source">
      {t("Measured by {source}, {date}.", { source: PROFILE_SOURCE.name, date: PROFILE_SOURCE.read })}{" "}
      <button className="link small" onClick={() => void api.openExternal(PROFILE_SOURCE.url).catch(() => undefined)} type="button">
        <IconExternal size={11} /> {t("See the source")}
      </button>
    </p>
  );
}

/** Every provider's accounts, loaded once for the editor on screen. */
export function useAccounts(): Partial<Record<Provider, AccountView[]>> {
  const accounts = useStore((s) => s.accounts);
  const loadAccounts = useStore((s) => s.loadAccounts);
  useEffect(() => {
    for (const provider of ACCOUNT_PROVIDERS) void loadAccounts(provider);
  }, [loadAccounts]);
  return accounts;
}

/** `Work`, or `Main · me@example.com` for the person's own. */
export function accountLabel(account: AccountView): string {
  const name = account.label || t("Main");
  return account.auth?.account ? `${name} · ${account.auth.account}` : name;
}

/** A member's account by its id, for its chip on the chart; null when it follows the active one. */
export function accountChip(accounts: Partial<Record<Provider, AccountView[]>>, provider: Provider, id: string | undefined): { label: string; gone: boolean } | null {
  if (!id) return null;
  const found = accounts[provider]?.find((account) => account.id === id);
  if (found) return { label: found.label || t("Main"), gone: false };
  // Not loaded yet is not gone.
  return accounts[provider] ? { label: t("removed account"), gone: true } : { label: id, gone: false };
}

/**
 * Which of a provider's accounts a member runs on. Shown once the provider
 * has more than one; "the active account" follows whichever is active when
 * the work starts.
 */
export function AccountSelect({ provider, value, onChange, label }: { provider: Provider; value: string | undefined; onChange: (account: string | undefined) => void; label?: string }) {
  const accounts = useStore((s) => s.accounts[provider]);
  if (!ACCOUNT_PROVIDERS.includes(provider)) return null;
  const list = accounts ?? [];
  const gone = value !== undefined && accounts !== undefined && !list.some((account) => account.id === value);
  if (list.length < 2 && !value) return null;
  const active = list.find((account) => account.active);
  return (
    <select aria-label={label ?? t("Account")} className={`input model-account ${gone ? "warn" : ""}`} onChange={(event) => onChange(event.target.value || undefined)} title={t("The account this one signs in with and spends from")} value={value ?? ""}>
      <option value="">{active ? t("Default account ({name})", { name: active.label || t("Main") }) : t("Default account")}</option>
      {list.map((account) => (
        <option disabled={account.auth?.loggedIn === false} key={account.id} value={account.id}>
          {accountLabel(account)}
          {account.auth?.loggedIn === false ? ` · ${t("not signed in")}` : ""}
        </option>
      ))}
      {gone && <option value={value}>{t("removed account")}</option>}
    </select>
  );
}
