/**
 * What is left of every subscription, in the sidebar: one total, then each
 * account of each provider (named when a provider has several) with its windows on the same 0 to 100 scale. Each window says
 * when it refills and, from how fast it has gone so far, how long what is
 * left would last at that pace.
 */
import { useEffect, useState } from "react";
import { PROVIDERS, PROVIDER_LABELS, type Provider, type QuotaSnapshot, type UsageSnapshot, type UsageWindow } from "@thingmaker/contracts";
import { api } from "../ipc";
import { accountName } from "./ProviderAccounts";
import { useAccounts } from "./ModelProfile";
import { useStore } from "../store";
import { t } from "../i18n";
import { ProviderLogo } from "./ProviderLogo";
import { resetTime, untilText } from "./UsageMeter";
import { windowName } from "./UsageLine";

/** A window's name for a person: "5 hours", "Week", or the provider's own label. */
function windowTitle(window: UsageWindow): string {
  if (window.label) return window.label;
  if (window.windowSeconds === 18_000) return t("5 hours");
  if (window.windowSeconds === 604_800) return t("Week");
  return windowName(window.windowSeconds);
}

/**
 * How long what is left would last at the pace the window has been used so
 * far, in ms. Null when that cannot be told: no reset time, a window barely
 * started, or nothing used yet.
 */
export function lastsFor(window: UsageWindow, fetchedAtUnixMs: number, now: number): number | null {
  const reset = resetTime(window, fetchedAtUnixMs);
  if (reset === null || !window.windowSeconds) return null;
  const elapsed = window.windowSeconds * 1000 - (reset - now);
  // Under five minutes in, or under 1% used, the pace is noise.
  if (elapsed < 5 * 60_000 || window.usedPercent < 1) return null;
  const left = Math.max(0, 100 - window.usedPercent);
  return (left / window.usedPercent) * elapsed;
}

export function providerWindows(snapshot: UsageSnapshot): UsageWindow[] {
  return snapshot.windows ?? [snapshot.primary, snapshot.secondary].filter((window): window is UsageWindow => !!window);
}

/** A provider's own name for a window, for a person. */
function kindLabel(kind: string, minutes: number | undefined): string {
  const span = minutes === 300 ? t("5 hours") : minutes === 10_080 ? t("Week") : windowName((minutes ?? 0) * 60);
  // Claude: a week per model family beside the shared ones.
  const family = /^seven_day_(.+)$/.exec(kind)?.[1];
  if (family) return t("{model} week", { model: family.replace(/_/g, " ") });
  // Antigravity: Gemini models and the others (Claude, GPT) are counted apart.
  if (kind.startsWith("gemini-")) return `Gemini · ${span}`;
  if (kind.startsWith("3p-")) return `Claude/GPT · ${span}`;
  return span;
}

/** Every measured window of a provider's reading, shortest first. */
export function quotaWindows(quota: QuotaSnapshot): UsageWindow[] {
  return quota.windows
    .filter((window) => window.usedPercent !== undefined)
    .sort((a, b) => (a.windowMinutes ?? Number.MAX_SAFE_INTEGER) - (b.windowMinutes ?? Number.MAX_SAFE_INTEGER))
    .map((window) => ({ label: kindLabel(window.kind, window.windowMinutes), usedPercent: window.usedPercent ?? 0, windowSeconds: (window.windowMinutes ?? 0) * 60, ...(window.resetsAt !== undefined ? { resetAtUnix: window.resetsAt } : {}) }));
}

/** The least left among windows: what stops the account first. */
export function tightestLeft(windows: UsageWindow[]): number | null {
  if (windows.length === 0) return null;
  return Math.max(0, Math.min(...windows.map((window) => 100 - window.usedPercent)));
}

function Bar({ left }: { left: number }) {
  return (
    <span aria-hidden="true" className={`usage-bar ${left < 25 ? "low" : left < 50 ? "mid" : ""}`}>
      <i style={{ width: `${Math.max(0, Math.min(100, left))}%` }} />
    </span>
  );
}

function WindowRow({ window, fetchedAtUnixMs, now }: { window: UsageWindow; fetchedAtUnixMs: number; now: number }) {
  const left = Math.max(0, Math.round(100 - window.usedPercent));
  const reset = resetTime(window, fetchedAtUnixMs);
  const refill = reset !== null && reset > now ? reset - now : null;
  const lasts = lastsFor(window, fetchedAtUnixMs, now);
  // "Lasts" only matters when it is sooner than the refill.
  const short = lasts !== null && refill !== null && lasts < refill;
  const note = left === 0 ? (refill !== null ? t("back in {time}", { time: untilText(refill) }) : t("used up")) : short ? t("lasts {time} at this pace", { time: untilText(lasts) }) : refill !== null ? t("refills in {time}", { time: untilText(refill) }) : "";
  const title = [t("{percent}% left of 100", { percent: left }), refill !== null ? t("refills in {time}", { time: untilText(refill) }) : null, lasts !== null ? (short ? t("at the pace so far it runs out in {time}, before the refill", { time: untilText(lasts) }) : t("at the pace so far it lasts until the refill")) : null].filter(Boolean).join(" · ");
  return (
    <div className="usage-window" title={title}>
      <span className="usage-window-name">{windowTitle(window)}</span>
      <Bar left={left} />
      <b>{left}</b>
      <span className={`usage-window-note ${short || left === 0 ? "warn" : ""}`}>{note}</span>
    </div>
  );
}

/** How often the accounts that are not the active one are asked again. */
const OTHER_ACCOUNTS_EVERY_MS = 5 * 60_000;

type Entry = { key: string; provider: Provider; /** The account's name, when its provider has more than one. */ account: string | null; isDefault: boolean; plan?: string | undefined; limitReached: boolean; fetchedAtUnixMs: number; windows: UsageWindow[] };

export function UsagePanel() {
  const usage = useStore((s) => s.usage);
  const quotas = useStore((s) => s.quotas);
  const accounts = useAccounts();
  // Readings of the accounts that are not the active one, by provider and account.
  const [others, setOthers] = useState<Record<string, QuotaSnapshot>>({});
  const wanted = PROVIDERS.flatMap((provider) => (accounts[provider] ?? []).filter((account) => !account.active && account.auth?.loggedIn !== false).map((account) => `${provider}:${account.id}`)).join(",");
  useEffect(() => {
    if (!wanted) return;
    let stopped = false;
    const ask = () => {
      for (const key of wanted.split(",")) {
        const [provider, id] = key.split(":") as [Provider, string];
        // The main account is asked for by naming none.
        void api.providerQuota(provider, id)
          .then((quota) => {
            if (quota && !stopped) setOthers((before) => ({ ...before, [key]: quota }));
          })
          .catch(() => undefined);
      }
    };
    ask();
    const timer = setInterval(ask, OTHER_ACCOUNTS_EVERY_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [wanted]);

  const entries: Entry[] = [];
  for (const provider of PROVIDERS) {
    const list = accounts[provider] ?? [];
    const many = list.length > 1;
    const active = list.find((account) => account.active);
    const snapshot = usage[provider];
    const quota = quotas[provider];
    // The active account: every measured window when there is a reading, else what a refusal said.
    const measured = quota ? quotaWindows(quota) : [];
    const windows = measured.length > 0 ? measured : snapshot ? providerWindows(snapshot) : [];
    if (windows.length > 0) {
      entries.push({ key: `${provider}:active`, provider, account: many && active ? accountName(active) : null, isDefault: true, plan: snapshot?.planType ?? quota?.plan, limitReached: snapshot?.limitReached ?? false, fetchedAtUnixMs: (measured.length > 0 ? quota?.observedAtUnixMs : snapshot?.fetchedAtUnixMs) ?? Date.now(), windows });
    }
    for (const account of list) {
      if (account.active) continue;
      const reading = others[`${provider}:${account.id}`];
      const read = reading ? quotaWindows(reading) : [];
      if (reading && read.length > 0) entries.push({ key: `${provider}:${account.id}`, provider, account: accountName(account), isDefault: false, plan: reading.plan, limitReached: reading.status === "rejected", fetchedAtUnixMs: reading.observedAtUnixMs, windows: read });
    }
  }
  if (entries.length === 0) return null;
  const now = Date.now();
  const each = entries.map((entry) => tightestLeft(entry.windows) ?? 0);
  const total = Math.round(each.reduce((sum, left) => sum + left, 0) / each.length);
  return (
    <section aria-label={t("Usage left")} className="usage-panel">
      {entries.length > 1 && (
        <div className="usage-total" title={t("The average of what each account has left before its tightest limit. 100 is everything, 0 is nothing.")}>
          <span className="usage-total-name">{t("Usage left")}</span>
          <Bar left={total} />
          <b>{total}</b>
        </div>
      )}
      {entries.map((entry) => (
        <div className={`usage-provider ${entry.limitReached ? "limit" : ""}`} key={entry.key}>
          <div className="usage-provider-head sidebar-meter-name" title={t("{provider}, account-wide. Details in a session's Context tab.", { provider: PROVIDER_LABELS[entry.provider] })}>
            <ProviderLogo provider={entry.provider} size={16} />
            <strong>{entry.account ?? PROVIDER_LABELS[entry.provider]}</strong>
            {entry.account && entry.isDefault && <span className="chip small chip-accent">{t("Default")}</span>}
            {entry.limitReached ? <span className="usage-plan warn">{t("limit reached")}</span> : entry.plan && <span className="usage-plan">{entry.plan}</span>}
          </div>
          {entry.windows.map((window, index) => (
            <WindowRow fetchedAtUnixMs={entry.fetchedAtUnixMs} key={`${window.label ?? ""}-${window.windowSeconds}-${index}`} now={now} window={window} />
          ))}
        </div>
      ))}
    </section>
  );
}
