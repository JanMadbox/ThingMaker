/**
 * How much of every subscription is used, in the sidebar: one total, then a
 * tile per account (named when a provider has several). Everything is on one
 * scale: 0 is nothing used, 100 is all of it. A tile's ring and number are the
 * limit that stops the account first; small bars show every limit, a model's
 * own week included. The line under them says when that limit refills or, when
 * sooner, how long it lasts at the pace so far.
 */
import { otherAccountQuotas } from "../autoTeam";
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
/** The scale every gauge uses: 0 is nothing used, 100 is all of it. */
const usedOf = (window: UsageWindow) => 100 - leftOf(window);
const tone = (used: number) => (used > 75 ? "low" : used > 50 ? "mid" : "");

/** What a window says in words: when it refills, or how long it lasts when that is sooner. */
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

/** A limit's short name under its small bar: "5h", "Wk", or the bucket it belongs to. */
function shortName(cluster: Cluster, window: UsageWindow): string {
  const span = window.windowSeconds === 18_000 ? t("5h") : window.windowSeconds === 604_800 ? t("Wk") : windowName(window.windowSeconds);
  if (cluster.caption === null) return span;
  // A bucket with one window is named by whose it is ("fable"); with several, both.
  return cluster.windows.length === 1 ? cluster.caption : `${cluster.caption} ${span}`;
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
            if (!quota) return;
            // The auto team weighs these accounts by the same readings.
            otherAccountQuotas.set(key, quota);
            if (!stopped) setOthers((before) => ({ ...before, [key]: quota }));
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
  const limits = (entry: Entry) => entry.clusters.flatMap((cluster) => cluster.windows.map((window) => ({ cluster, window })));
  // The limit that stops an account first: the one used the most.
  const most = (entry: Entry) => limits(entry).reduce((worst, limit) => (limit.window.usedPercent > worst.window.usedPercent ? limit : worst));
  const each = entries.map((entry) => usedOf(most(entry).window));
  const total = Math.round(each.reduce((sum, used) => sum + used, 0) / each.length);
  const around = 2 * Math.PI * 25;
  return (
    <section aria-label={t("Usage")} className="usage-panel">
      {entries.length > 1 && (
        <div className="usage-total" title={t("The average of how much each account has used of its tightest limit. 0 is nothing used, 100 is all of it.")}>
          <span className="usage-total-name">{t("Usage")}</span>
          <span aria-hidden="true" className={`usage-bar ${tone(total)}`}>
            <i style={{ width: `${total}%` }} />
          </span>
          <b>{total}</b>
        </div>
      )}
      <div className="usage-tiles">
        {entries.map((entry) => {
          const worst = most(entry);
          const used = entry.limitReached ? 100 : usedOf(worst.window);
          const note = windowNote(worst.window, entry.fetchedAtUnixMs, now);
          const title = limits(entry)
            .map(({ cluster, window }) => {
              const words = windowNote(window, entry.fetchedAtUnixMs, now).text;
              return `${cluster.caption ? `${cluster.caption} · ` : ""}${windowTitle(window)}: ${t("{percent} of 100 used", { percent: usedOf(window) })}${words ? ` · ${words}` : ""}`;
            })
            .join("\n");
          return (
            <div className={`usage-tile ${entry.limitReached ? "limit" : ""}`} key={entry.key} title={`${PROVIDER_LABELS[entry.provider]}${entry.plan ? ` (${entry.plan})` : ""}\n${title}`}>
              <span className="usage-dial">
                <svg aria-hidden="true" height="58" viewBox="0 0 58 58" width="58">
                  <circle className="usage-ring-track" cx="29" cy="29" fill="none" r="25" strokeWidth="5" />
                  {used > 0 && <circle className={`usage-ring-fill ${tone(used)}`} cx="29" cy="29" fill="none" r="25" strokeDasharray={`${(around * used) / 100} ${around}`} strokeLinecap="round" strokeWidth="5" transform="rotate(-90 29 29)" />}
                </svg>
                <b className={`usage-dial-number ${tone(used)}`}>{used}</b>
                <span className="usage-dial-logo">
                  <ProviderLogo provider={entry.provider} size={16} />
                </span>
              </span>
              <strong className="sidebar-meter-name">
                {entry.account ?? PROVIDER_LABELS[entry.provider]}
                {entry.account && entry.isDefault && <span className="usage-default" title={t("Default")} />}
              </strong>
              <span className="usage-limits">
                {limits(entry).map(({ cluster, window }, index) => (
                  <span className="usage-limit" key={index}>
                    <span aria-hidden="true" className={`usage-bar ${tone(usedOf(window))}`}>
                      <i style={{ width: `${usedOf(window)}%` }} />
                    </span>
                    <span className="usage-limit-name">{shortName(cluster, window)}</span>
                    <b className="usage-figure">{usedOf(window)}</b>
                  </span>
                ))}
              </span>
              <span className={`usage-account-note ${note.warn || entry.limitReached ? "warn" : ""}`}>{entry.limitReached ? t("limit reached") : note.text}</span>
            </div>
          );
        })}
      </div>
    </section>
  );
}
