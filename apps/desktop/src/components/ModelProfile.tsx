/**
 * The parts of a model's box in the team editor: what the model is best at
 * with its scores (modelProfiles.ts), and which of its provider's accounts a
 * member runs on.
 */
import { useEffect } from "react";
import { ACCOUNT_PROVIDERS, type AccountView, type Provider, type ProviderModel } from "@thingmaker/contracts";
import { api } from "../ipc";
import { useStore } from "../store";
import { PROFILE_SOURCE, profileFor, scoreRows, type ProfileKind, type ScoreRow } from "../modelProfiles";
import { IconAgents, IconBolt, IconCheckCircle, IconCode, IconExternal, IconSpark, IconSummit, IconUndo } from "./icons";
import { t } from "../i18n";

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
      return t("Smarts");
    case "coding":
      return t("Coding");
    case "speed":
      return t("Speed");
    case "cost":
      return t("Low cost");
  }
}

function scoreHint(key: ScoreRow["key"]): string {
  switch (key) {
    case "intelligence":
      return t("Artificial Analysis Intelligence Index, 0 to 100");
    case "coding":
      return t("Terminal-Bench 4.1: agentic coding tasks solved, at its highest effort");
    case "speed":
      return t("Output speed, tokens per second");
    case "cost":
      return t("Dollars per benchmark task at its highest effort (API prices). A fuller bar is cheaper.");
  }
}

/**
 * What a model is best at and its scores. `effort` moves the Smarts score to
 * that effort where it was measured. Nothing when nobody measured the model.
 */
export function ModelScores({ model, effort, compact = false }: { model: ProviderModel | undefined; effort?: string | undefined; compact?: boolean }) {
  const found = profileFor(model);
  if (!found) return compact ? null : <span className="small muted model-unrated">{t("No independent scores for this model yet.")}</span>;
  const { profile, exact } = found;
  const { rows, atEffort } = scoreRows(profile, effort);
  return (
    <span className={`model-profile ${compact ? "compact" : ""}`}>
      <span className={`model-kind model-kind-${profile.kind}`}>
        <KindIcon kind={profile.kind} />
        {kindLabel(profile.kind)}
      </span>
      {!compact && <span className="small model-best">{profile.bestAt}</span>}
      <span className="model-scores">
        {rows.map((row) => (
          <span className="model-score" key={row.key} title={scoreHint(row.key)}>
            <span className="model-score-label">{scoreLabel(row.key)}</span>
            <span aria-hidden="true" className="model-score-bar">
              <i style={{ width: `${Math.round(row.fill * 100)}%` }} />
            </span>
            <span className="model-score-value">{row.value}</span>
          </span>
        ))}
      </span>
      {!compact && (atEffort || !exact) && (
        <span className="small muted model-score-note">
          {[atEffort ? t("Smarts at {effort} effort.", { effort: atEffort }) : null, exact ? null : t("Scores are {rated}'s: this version was not measured.", { rated: profile.rated })].filter(Boolean).join(" ")}
        </span>
      )}
    </span>
  );
}

/** Where the scores come from, as a link under the model boxes. */
export function ScoresSource() {
  return (
    <p className="small muted model-source">
      {t("Scores are independent measurements by {source}, read on {date}; not the providers' own claims. Coding and cost are at each model's highest effort.", { source: PROFILE_SOURCE.name, date: PROFILE_SOURCE.read })}{" "}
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
