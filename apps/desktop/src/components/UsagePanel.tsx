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

/** Rings drawn together: one bucket of an account's limits, shortest window outermost. */
export type Cluster = { /** Whose bucket it is when it is not the account's shared one: "fable", "Others". */ caption: string | null; windows: UsageWindow[] };

function spanName(minutes: number | undefined): string {
  return minutes === 300 ? t("5 hours") : minutes === 10_080 ? t("Week") : windowName((minutes ?? 0) * 60);
}

/**
 * A provider's reading as clusters: the limits every model shares first, then
 * each bucket that counts apart. Claude has a week per model family beside
 * the shared ones (`seven_day_opus`, a newer model's); Antigravity counts
 * Gemini models and the others (`3p-…`) apart.
 */
export function quotaClusters(quota: QuotaSnapshot): Cluster[] {
  const shared: UsageWindow[] = [];
  const apart = new Map<string, UsageWindow[]>();
  const measured = quota.windows.filter((window) => window.usedPercent !== undefined).sort((a, b) => (a.windowMinutes ?? Number.MAX_SAFE_INTEGER) - (b.windowMinutes ?? Number.MAX_SAFE_INTEGER));
  for (const window of measured) {
    const family = /^seven_day_(.+)$/.exec(window.kind)?.[1];
    const caption = family ? family.replace(/_/g, " ") : window.kind.startsWith("3p-") ? t("Others") : null;
    const entry: UsageWindow = { label: spanName(window.windowMinutes), usedPercent: window.usedPercent ?? 0, windowSeconds: (window.windowMinutes ?? 0) * 60, ...(window.resetsAt !== undefined ? { resetAtUnix: window.resetsAt } : {}) };
    if (caption === null) shared.push(entry);
    else apart.set(caption, [...(apart.get(caption) ?? []), entry]);
  }
  return [...(shared.length > 0 ? [{ caption: null, windows: shared }] : []), ...[...apart].map(([caption, windows]) => ({ caption, windows }))];
}

/** Every measured window of a provider's reading, shortest first. */
export function quotaWindows(quota: QuotaSnapshot): UsageWindow[] {
  return quotaClusters(quota).flatMap((cluster) => cluster.windows);
}

/** The least left among windows: what stops the account first. */
export function tightestLeft(windows: UsageWindow[]): number | null {
  if (windows.length === 0) return null;
  return Math.max(0, Math.min(...windows.map((window) => 100 - window.usedPercent)));
}

const leftOf = (window: UsageWindow) => Math.max(0, Math.min(100, Math.round(100 - window.usedPercent)));
const tone = (left: number) => (left < 25 ? "low" : left < 50 ? "mid" : "");

/** What a window says in words: how much is left, when it refills, how long it lasts. */
function windowNote(window: UsageWindow, fetchedAtUnixMs: number, now: number): { text: string; warn: boolean } {
  const left = leftOf(window);
  const reset = resetTime(window, fetchedAtUnixMs);
  const refill = reset !== null && reset > now ? reset - now : null;
  const lasts = lastsFor(window, fetchedAtUnixMs, now);
  // "Lasts" only matters when it is sooner than the refill.
  const short = lasts !== null && refill !== null && lasts < refill;
  const text = left === 0 ? (refill !== null ? t("back in {time}", { time: untilText(refill) }) : t("used up")) : short ? t("lasts {time} at this pace", { time: untilText(lasts) }) : refill !== null ? t("refills in {time}", { time: untilText(refill) }) : "";
  return { text, warn: short || left === 0 };
}

/**
 * A cluster as concentric rings, the shortest window outermost, each filled
 * by what is left of 100. The middle holds the provider's logo, or for a
 * bucket of its own the least it has left.
 */
function Rings({ cluster, provider, fetchedAtUnixMs, now }: { cluster: Cluster; provider: Provider; fetchedAtUnixMs: number; now: number }) {
  const rings = cluster.windows.slice(0, 3);
  const least = tightestLeft(cluster.windows) ?? 0;
  const title = cluster.windows
    .map((window) => {
      const note = windowNote(window, fetchedAtUnixMs, now).text;
      return `${cluster.caption ? `${cluster.caption} · ` : ""}${windowTitle(window)}: ${t("{percent}% left of 100", { percent: leftOf(window) })}${note ? ` · ${note}` : ""}`;
    })
    .join("\n");
  return (
    <span aria-label={title} className="usage-rings" role="img" title={title}>
      <svg aria-hidden="true" height="46" viewBox="0 0 46 46" width="46">
        {rings.map((window, index) => {
          const r = 21 - index * 4.5;
          const around = 2 * Math.PI * r;
          const left = leftOf(window);
          return (
            <g key={index}>
              <circle className="usage-ring-track" cx="23" cy="23" fill="none" r={r} strokeWidth="3" />
              <circle className={`usage-ring-fill ${tone(left)}`} cx="23" cy="23" fill="none" r={r} strokeDasharray={`${(around * left) / 100} ${around}`} strokeLinecap="round" strokeWidth="3" transform="rotate(-90 23 23)" />
            </g>
          );
        })}
      </svg>
      <span aria-hidden="true" className="usage-rings-middle">{cluster.caption === null ? <ProviderLogo provider={provider} size={rings.length > 2 ? 14 : 18} /> : <b className={tone(least)}>{Math.round(least)}</b>}</span>
      {cluster.caption !== null && <span aria-hidden="true" className="usage-rings-caption">{cluster.caption}</span>}
    </span>
  );
}

/** How often the accounts that are not the active one are asked again. */
const OTHER_ACCOUNTS_EVERY_MS = 5 * 60_000;

type Entry = { key: string; provider: Provider; /** The account's name, when its provider has more than one. */ account: string | null; isDefault: boolean; plan?: string | undefined; limitReached: boolean; fetchedAtUnixMs: number; clusters: Cluster[] };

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
    const measured = quota ? quotaClusters(quota) : [];
    const clusters = measured.length > 0 ? measured : snapshot && providerWindows(snapshot).length > 0 ? [{ caption: null, windows: providerWindows(snapshot) }] : [];
    if (clusters.length > 0) {
      entries.push({ key: `${provider}:active`, provider, account: many && active ? accountName(active) : null, isDefault: true, plan: snapshot?.planType ?? quota?.plan, limitReached: snapshot?.limitReached ?? false, fetchedAtUnixMs: (measured.length > 0 ? quota?.observedAtUnixMs : snapshot?.fetchedAtUnixMs) ?? Date.now(), clusters });
    }
    for (const account of list) {
      if (account.active) continue;
      const reading = others[`${provider}:${account.id}`];
      const read = reading ? quotaClusters(reading) : [];
      if (reading && read.length > 0) entries.push({ key: `${provider}:${account.id}`, provider, account: accountName(account), isDefault: false, plan: reading.plan, limitReached: reading.status === "rejected", fetchedAtUnixMs: reading.observedAtUnixMs, clusters: read });
    }
  }
  if (entries.length === 0) return null;
  const now = Date.now();
  const all = (entry: Entry) => entry.clusters.flatMap((cluster) => cluster.windows);
  const each = entries.map((entry) => tightestLeft(all(entry)) ?? 0);
  const total = Math.round(each.reduce((sum, left) => sum + left, 0) / each.length);
  return (
    <section aria-label={t("Usage left")} className="usage-panel">
      {entries.length > 1 && (
        <div className="usage-total" title={t("The average of what each account has left before its tightest limit. 100 is everything, 0 is nothing.")}>
          <span className="usage-total-name">{t("Usage left")}</span>
          <span aria-hidden="true" className={`usage-bar ${tone(total)}`}>
            <i style={{ width: `${total}%` }} />
          </span>
          <b>{total}</b>
        </div>
      )}
      {entries.map((entry) => {
        const windows = all(entry);
        // The line under the name is the limit that stops this account first.
        const tightest = windows.reduce((least, window) => (window.usedPercent > least.usedPercent ? window : least), windows[0] as UsageWindow);
        const note = windowNote(tightest, entry.fetchedAtUnixMs, now);
        return (
          <div className={`usage-account ${entry.limitReached ? "limit" : ""}`} key={entry.key}>
            <span className="usage-account-rings">
              {entry.clusters.map((cluster, index) => (
                <Rings cluster={cluster} fetchedAtUnixMs={entry.fetchedAtUnixMs} key={cluster.caption ?? index} now={now} provider={entry.provider} />
              ))}
            </span>
            <span className="usage-account-text">
              <strong className="sidebar-meter-name">
                {entry.account ?? PROVIDER_LABELS[entry.provider]}
                {entry.account && entry.isDefault && <span className="usage-default" title={t("Default")} />}
              </strong>
              <span className="usage-account-figures">
                {entry.clusters[0]?.windows.map((window, index) => (
                  <span className="usage-figure" key={index}>
                    <b className={tone(leftOf(window))}>{leftOf(window)}</b> {windowTitle(window)}
                  </span>
                ))}
              </span>
              <span className={`usage-account-note ${note.warn || entry.limitReached ? "warn" : ""}`}>{entry.limitReached ? t("limit reached") : note.text}</span>
            </span>
          </div>
        );
      })}
    </section>
  );
}
