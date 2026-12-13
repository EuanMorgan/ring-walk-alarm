import { useEffect, useState } from "react";
import type { BootstrapResponse, CardBout, PublicCard } from "@ringwalk/shared";

type ClientState = BootstrapResponse & { notice?: string };

export function App() {
  const [data, setData] = useState<ClientState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let stopped = false;
    const pull = async () => {
      try {
        const next = await getJson("/api/bootstrap");
        if (!stopped) {
          setData(next);
          setLoadError(null);
        }
      } catch (error) {
        if (!stopped) setLoadError(error instanceof Error ? error.message : "The alarm service is not responding.");
      }
    };
    void pull();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void pull();
    }, 8000);
    const onVisible = () => {
      if (document.visibilityState === "visible") void pull();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  async function run(path: string, body?: unknown) {
    setBusy(true);
    setActionError(null);
    try {
      const next = await postJson(path, body);
      setData(next);
      setNotice(next.notice ?? null);
      setLoadError(null);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Request failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="wrap">
      <header className="mast">
        <div className="mark" aria-hidden="true" />
        <div>
          <p>UK fight night</p>
          <h1>Ring walk</h1>
        </div>
      </header>
      <p className="lede">
        US main events slip when the undercard ends early or goes the distance. Arm one, and this sends a single urgent ntfy alert about 15 minutes before the ring walk.
      </p>

      {loadError ? <p className="banner error" role="alert">{loadError}</p> : null}
      {actionError ? <p className="banner error" role="alert">{actionError}</p> : null}
      {data?.alarmError ? <p className="banner error" role="alert">{data.alarmError}</p> : null}
      {notice ? <p className="banner ok" role="status">{notice}</p> : null}

      {data ? (
        <Settings
          baseUrl={data.settings.ntfyBaseUrl}
          topic={data.settings.ntfyTopic}
          busy={busy}
          onSave={(ntfyBaseUrl, ntfyTopic) => void run("/api/settings", { ntfyBaseUrl, ntfyTopic })}
          onTest={() => void run("/api/alerts/test")}
        />
      ) : (
        <p className="banner">Checking the schedule…</p>
      )}

      {data?.schedule.error ? (
        <p className="banner error">
          <strong>Schedule unavailable</strong>
          {data.schedule.error}
          <button type="button" onClick={() => void run("/api/schedule/refresh")} disabled={busy}>Try Boxerbook again</button>
        </p>
      ) : null}

      {data?.schedule.empty ? (
        <p className="banner">
          No upcoming cards{data.schedule.from && data.schedule.to ? ` from ${data.schedule.from} to ${data.schedule.to}` : ""}. The simulator below is not a real fight.
        </p>
      ) : null}

      {data?.schedule.truncated ? (
        <p className="banner">Boxerbook capped this window, so some cards may be missing.</p>
      ) : null}

      {data?.cards.map((card) => (
        <FightCardView
          key={card.id}
          card={card}
          busy={busy}
          onToggle={(armed) => void run(`/api/alarms/${encodeURIComponent(card.id)}`, { armed })}
          onAdvance={() => void run("/api/simulator/advance")}
          onKnockout={() => void run("/api/simulator/ko")}
          onReset={() => void run("/api/simulator/reset")}
        />
      ))}

      <footer className="footnote">
        <p>
          Ring-walk windows are Europe/London. The early edge is a round-1 stoppage before the main; the late edge is every one of those fights going the distance. Rounds are 3 minutes, with a minute’s rest and 5 minutes between bouts.
        </p>
        {data?.schedule.attribution ? (
          <p>
            Schedule: <a href={data.schedule.attribution.url}>{data.schedule.attribution.source}</a>
            {data.schedule.attribution.terms ? <> · <a href={data.schedule.attribution.terms}>{data.schedule.attribution.license}</a></> : ` · ${data.schedule.attribution.license}`}
            {data.schedule.asOfLabel ? ` · as of ${data.schedule.asOfLabel}` : ""}
          </p>
        ) : (
          <p>Real cards are credited to Boxerbook when the schedule loads. The simulator is not a Boxerbook card.</p>
        )}
      </footer>
    </main>
  );
}

function Settings(props: {
  baseUrl: string;
  topic: string;
  busy: boolean;
  onSave: (baseUrl: string, topic: string) => void;
  onTest: () => void;
}) {
  const [baseUrl, setBaseUrl] = useState(props.baseUrl);
  const [topic, setTopic] = useState(props.topic);

  useEffect(() => {
    setBaseUrl(props.baseUrl);
    setTopic(props.topic);
  }, [props.baseUrl, props.topic]);

  return (
    <form
      className="settings"
      onSubmit={(event) => {
        event.preventDefault();
        props.onSave(baseUrl, topic);
      }}
    >
      <h2 className="kicker">Wake-up</h2>
      <label className="field">
        <span>ntfy server</span>
        <input value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} inputMode="url" />
      </label>
      <label className="field">
        <span>Private topic</span>
        <input value={topic} onChange={(event) => setTopic(event.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="your-topic" />
      </label>
      <div className="row">
        <button className="primary" type="submit" disabled={props.busy}>Save</button>
        <button className="ghost" type="button" disabled={props.busy} onClick={props.onTest}>Send test wake-up alert</button>
      </div>
      <p className="note">Subscribe to that topic in the ntfy app. Priority 5 is the urgent level, ready for an iPhone critical alert.</p>
    </form>
  );
}

function FightCardView(props: {
  card: PublicCard;
  busy: boolean;
  onToggle: (armed: boolean) => void;
  onAdvance: () => void;
  onKnockout: () => void;
  onReset: () => void;
}) {
  const { card } = props;
  const names = card.mainEvent.split(" vs ");
  const uk = card.ukBroadcasters;
  return (
    <article className={card.source === "simulator" ? "card simulator" : "card"}>
      <p className="kicker">{card.source === "simulator" ? "Simulator · not a real card" : card.eventTitle}</p>
      <h2 className="names">
        {names.length === 2 ? (
          <>
            <span>{names[0]}</span>
            <span className="vs">vs</span>
            <span>{names[1]}</span>
          </>
        ) : card.mainEvent}
      </h2>
      {card.titleText ? <p className="title">{card.titleText}</p> : null}
      {card.venue || card.city ? <p className="place">{[card.venue, card.city].filter(Boolean).join(" · ")}</p> : null}

      {card.source === "simulator" ? (
        <p className="note">Drive the undercard here any day of the week. Nothing on this card is from Boxerbook.</p>
      ) : (
        <p className="watch">
          {uk.length > 0 ? uk.map((row) => (
            row.url
              ? <a key={`${row.platform}-${row.region}`} href={row.url} target="_blank" rel="noreferrer">{row.platform}</a>
              : <span key={`${row.platform}-${row.region}`}>{row.platform}</span>
          )) : "No UK broadcaster listed"}
        </p>
      )}

      {card.ringWalk ? (
        <p className="window">
          <span className="label">Estimated UK ring walk</span>
          <strong>{card.ringWalk.label}</strong>
        </p>
      ) : card.source === "boxerbook" ? (
        <p className="window"><span className="label">Estimated UK ring walk</span><strong>Start time not listed yet</strong></p>
      ) : null}

      {card.source === "boxerbook" && card.armed && !card.live ? (
        <p className="note">Armed. No live round feed is connected yet, so this card will not wake you from the clock alone. The simulator runs the same trigger.</p>
      ) : null}

      {card.live ? (
        <p className="status" aria-live="polite">
          <span className="label">Fight night</span>
          <strong>{card.live.statusLine}</strong>
        </p>
      ) : null}

      {card.firedAt ? (
        <p className="sent">
          {card.source === "simulator"
            ? "Wake-up already triggered. Reset the simulator to try it again."
            : "Wake-up already triggered. It will not send again."}
        </p>
      ) : null}
      {card.live?.wakeDue && card.armed && !card.firedAt && !card.live.statusLine.includes("triggering") ? (
        <p className="sent">Inside the 15-minute window.</p>
      ) : null}

      {card.source === "simulator" ? (
        <div className="sim-actions">
          <button type="button" className="ghost" disabled={props.busy} onClick={props.onAdvance}>Advance round</button>
          <button type="button" className="ghost" disabled={props.busy} onClick={props.onKnockout}>Early co-main KO</button>
          <button type="button" className="ghost" disabled={props.busy} onClick={props.onReset}>Reset simulator</button>
        </div>
      ) : null}

      <div className="actions">
        <button
          type="button"
          className={card.armed ? "wake on" : "wake"}
          aria-pressed={card.armed}
          disabled={props.busy}
          onClick={() => props.onToggle(!card.armed)}
        >
          {card.armed ? "Alarm on · tap to cancel" : "Wake me for this main event"}
        </button>
      </div>

      <details>
        <summary>{card.bouts.length} {card.bouts.length === 1 ? "bout" : "bouts"} on the card</summary>
        <ol className="bouts">
          {card.bouts.map((bout) => (
            <li key={bout.id}>
              <span className="role">{roleLabel(bout.role)}</span>
              <span>{bout.fighters} <span className="rounds">· {roundsLabel(bout)}</span></span>
            </li>
          ))}
        </ol>
      </details>
    </article>
  );
}

function roleLabel(role: CardBout["role"]): string {
  if (role === "main") return "Main";
  if (role === "co-main") return "Co-main";
  return "Undercard";
}

function roundsLabel(bout: CardBout): string {
  return bout.roundsListed ? `${bout.scheduledRounds} rounds` : "rounds TBC";
}

async function getJson(path: string): Promise<ClientState> {
  const response = await fetch(path);
  const payload = await response.json() as ClientState & { error?: string };
  if (!response.ok) throw new Error(payload.error ?? "The alarm service is not responding.");
  return payload;
}

async function postJson(path: string, body?: unknown): Promise<ClientState> {
  const response = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });
  const payload = await response.json() as ClientState & { error?: string };
  if (!response.ok) throw new Error(payload.error ?? "Request failed.");
  return payload;
}
