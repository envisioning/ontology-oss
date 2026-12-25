import { useEffect, useState } from "react";
import { Dot } from "./Dot";
import { LAYER, NEUTRAL } from "./palette";
import { CopyLink } from "./CopyLink";
import { buzz } from "./haptics";
import { t } from "./i18n";
import { lightHandlers, lights } from "./light";
import { useSeen } from "./seen";
import {
  INLINE_CTA_MIN_OPENS,
  claimInlineCta,
  dismissInlineCta,
  inlineCtaClaimedBy,
  isInlineCtaDismissed,
  sessionOpenCount,
  trackEvent,
} from "./telemetry";
import { bookingHref, hasAsked, markAsked } from "./welcome-tour";
import { FoldCard } from "./FoldCard";
import { FromUs, OUR_BUTTON } from "./FromUs";

const BUTTON = "min-h-[44px] px-4 rounded-lg text-sm font-semibold transition-colors";

/** How to read the map: the six layers from the top down, in plain words. Same for every org. @words */
export const LAYER_GUIDE = [
  { id: "intent", color: LAYER.intent, title: "Strategic Intent", line: "Goals and open questions" },
  { id: "human", color: LAYER.human, title: "Human & Governance", line: "The people who decide" },
  { id: "capabilities", color: LAYER.capabilities, title: "Capabilities & Offerings", line: "Services and skills" },
  { id: "resources", color: LAYER.resources, title: "Resources, Systems & Stack", line: "Systems and resources" },
  { id: "customers", color: LAYER.customers, title: "Customers & Revenue", line: "The people served" },
  { id: "ecosystem", color: LAYER.ecosystem, title: "Market & Ecosystem", line: "The world outside" },
] as const;

/** The layers as a list, in the order and the colours of the map. A row lights its layer. In the welcome (`watched`) the list only shows which one is lit now. */
export function LayerList({ lit, watched = false }: { lit?: string; watched?: boolean }) {
  return (
    <ol className="space-y-1" {...(watched ? {} : lightHandlers)}>
      {LAYER_GUIDE.map((l) => (
        <li
          key={l.id}
          {...(watched ? {} : lights({ ids: [], layerId: l.id }))}
          className={`-mx-2 flex items-start gap-2.5 rounded-lg px-2 py-1 max-md:py-0.5 transition-colors ${watched ? "" : "hover:bg-ink/10"} ${lit === l.id ? "bg-ink/10" : ""}`}
        >
          <Dot color={l.color} className="mt-[6px]" />
          <span className="min-w-0">
            <span className="block text-sm leading-snug text-ink">{t(l.line)}</span>
            <span className="block text-xs leading-snug text-ink/65">{t(l.title)}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

/** The one next step, with one name in the app and on www. It opens in a new tab, and the map stays. */
function WalkThrough({ href, place, target }: { href: string; place?: string; target?: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer noopener"
      onClick={() => {
        markAsked();
        trackEvent("cta_click", place, target);
      }}
      className={`${BUTTON} inline-flex items-center justify-center text-center ${OUR_BUTTON}`}
    >
      {t("Walk through your map with us")}
    </a>
  );
}

/**
 * At the foot of an open question: appears sparingly (only after genuine exploration, at most once per session)
 * as a calm inline strip, tailored to public radars vs private client-demos and hidden on active client maps.
 */
export function QuestionStep({
  id,
  orgName,
  question,
  publicOnly = true,
  fixHref = null,
}: {
  id: string;
  orgName: string;
  question: string;
  publicOnly?: boolean;
  fixHref?: string | null;
}) {
  const { subscribe } = useSeen();
  const [asked] = useState(hasAsked);
  const [dismissed, setDismissed] = useState(isInlineCtaDismissed);
  const isActiveClient = !subscribe && !publicOnly;
  const href = bookingHref(orgName, "question", question);
  const claimed = inlineCtaClaimedBy();
  const eligible =
    Boolean(href) &&
    !asked &&
    !dismissed &&
    !isActiveClient &&
    sessionOpenCount() >= INLINE_CTA_MIN_OPENS &&
    (!claimed || claimed === id);
  const place = subscribe ? "question_public" : "question_demo";

  useEffect(() => {
    if (!eligible) return;
    claimInlineCta(id);
    trackEvent("cta_view", place, id);
  }, [eligible, id, place]);

  if (!eligible || !href) return null;

  const heading = subscribe ? t("Want a private map for your organization?") : t("Spot something off?");
  return (
    <FromUs
      label={heading}
      onClose={() => {
        dismissInlineCta();
        setDismissed(true);
      }}
    >
      <h3 className="text-sm font-semibold leading-snug text-ink">{heading}</h3>
      <p className="text-sm leading-relaxed text-ink/85">
        {subscribe
          ? t("This public map updates weekly from live sources. Want a private one built around your organization's questions?")
          : t("Built from public pages. Spot something off or missing a priority?")}
      </p>
      <div className="flex flex-col gap-2">
        <WalkThrough href={href} place={place} target={id} />
        {!subscribe && fixHref && (
          <a
            href={fixHref}
            onClick={() => trackEvent("fix_click", place, id)}
            className="inline-flex min-h-[36px] items-center justify-center text-sm text-ink/85 underline decoration-ink/35 underline-offset-4 hover:text-ink"
          >
            {t("Send a correction")}
          </a>
        )}
      </div>
    </FromUs>
  );
}

/**
 * At the end of the Overview, after the visitor has read the map: what it is, what comes next, and a way to
 * bring a colleague. Never in the welcome. Adapts cleanly for public radars, private client-demos, and active clients.
 */
export function Feedback({
  orgName,
  publicOnly,
  fixHref,
  bookHref,
  share,
}: {
  /** Whether the map holds public knowledge only */
  publicOnly: boolean;
  orgName: string;
  fixHref: string | null;
  bookHref: string | null;
  /** Inviting a colleague, on a published map */
  share?: ShareProps;
}) {
  const { invitedBy, subscribe } = useSeen();
  // After an invitation the next step stands beside it, so this one steps back.
  const [invited, setInvited] = useState(false);
  const isActiveClient = !subscribe && !publicOnly;
  const place = subscribe ? "overview_public" : "overview_demo";

  useEffect(() => {
    if (isActiveClient || !bookHref) return;
    trackEvent("cta_view", place);
  }, [isActiveClient, bookHref, place]);

  if (isActiveClient) {
    if (!share) return null;
    return (
      <section aria-label={t("Share this map")} className="rounded-lg border border-ink/10 bg-raised p-4">
        <Invite {...share} onSent={() => { setInvited(true); trackEvent("invite_sent", "overview_client"); }} />
      </section>
    );
  }

  if (!fixHref && !bookHref && !share) return null;
  const heading = subscribe ? t("Want a private map for your organization?") : t("This is the view from outside");
  return (
    <FromUs label={heading}>
      <h3 className="text-sm font-semibold leading-snug text-ink">{heading}</h3>
      {invitedBy && bookHref && (
        <p className="break-words text-sm font-semibold leading-relaxed text-ink">
          {t("{inviter} invited you to this map. Go through it together.", { inviter: invitedBy })}
        </p>
      )}
      <p className="text-sm leading-relaxed text-ink/85">
        {subscribe
          ? t("This public map updates weekly from live sources. Want a private one built around your organization's questions?")
          : t("We built it only from public sources, so some of it will be wrong.")}
        {bookHref && ` ${t("In a 20-minute call we correct the map together, and it is yours to keep.")}`}
      </p>
      {bookHref && (
        <p className="text-sm leading-relaxed text-ink/85">
          {t("If you continue from there, it can hold your own plans, be read by your own AI and stay current.")}
        </p>
      )}
      <div className="flex flex-col gap-2">
        {bookHref && !invited && <WalkThrough href={bookHref} place={place} />}
        {share && (
          <Invite
            {...share}
            nextHref={bookHref ? bookingHref(orgName, "invite") : null}
            onSent={() => {
              setInvited(true);
              trackEvent("invite_sent", place);
            }}
          />
        )}
        {fixHref && (
          <a
            href={fixHref}
            onClick={() => trackEvent("fix_click", place)}
            className="inline-flex min-h-[44px] items-center justify-center text-sm text-ink/85 underline decoration-ink/35 underline-offset-4 hover:text-ink"
          >
            {t("Send a correction")}
          </a>
        )}
      </div>
    </FromUs>
  );
}

interface ShareProps {
  /** The address of the map */
  mapUrl: string;
  /** Where the Worker takes an invitation; null when nobody is signed in (a public map) */
  inviteUrl: string | null;
  /** The next step, for the two of them */
  nextHref?: string | null;
  onSent?: () => void;
}

/** Same check as the Worker: one address, no spaces, a dot in the domain. */
const EMAIL = /^[^\s@,;<>()"]{1,64}@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

/** "Invite a colleague": an inline form on a gated map, the link to copy on a public one. */
function Invite({ mapUrl, inviteUrl, nextHref, onSent }: ShareProps) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [state, setState] = useState<
    | { kind: "idle" }
    | { kind: "sending" }
    | { kind: "sent"; mailed: boolean; url: string; email: string }
    | { kind: "error"; text: string }
  >({ kind: "idle" });
  const ghost = `${BUTTON} inline-flex items-center justify-center border border-ink/15 text-ink hover:border-ink/40`;

  if (!open) {
    return (
      <button type="button" aria-expanded={false} onClick={() => setOpen(true)} className={ghost}>
        {t(inviteUrl ? "Invite a colleague" : "Share this map")}
      </button>
    );
  }
  if (!inviteUrl || state.kind === "sent") {
    const url = state.kind === "sent" ? state.url : mapUrl;
    return (
      <div className="space-y-2 pt-1" aria-live="polite">
        {state.kind === "sent" && (
          <h4 className="break-words text-sm font-semibold leading-snug text-ink">
            {t("{email} can open the map now", { email: state.email })}
          </h4>
        )}
        <div className="flex items-start gap-2">
          <p className="min-w-0 flex-1 text-sm leading-relaxed text-ink/85">
            {state.kind === "sent" && state.mailed && <>{t("We sent them an email.")} </>}
            {inviteUrl ? t("They can sign in with their email at") : t("Anyone with the link can open this map.")}{" "}
            <span className="break-all font-semibold text-ink">{url}</span>
          </p>
          <CopyLink href={url} />
        </div>
        {state.kind === "sent" && nextHref && (
          <div className="flex flex-col gap-3 pt-2">
            <p className="text-sm leading-relaxed text-ink/85">
              {t("Bring them to the call, and we correct the map with both of you.")}
            </p>
            <WalkThrough href={nextHref} />
          </div>
        )}
      </div>
    );
  }
  const send = async () => {
    const value = email.trim().toLowerCase();
    if (!EMAIL.test(value) || value.length > 254) {
      setState({ kind: "error", text: t("That email address does not look right.") });
      return;
    }
    setState({ kind: "sending" });
    try {
      const res = await fetch(inviteUrl, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: value }),
      });
      if (res.status === 400) {
        setState({ kind: "error", text: t("That email address does not look right.") });
        return;
      }
      if (res.status === 409) {
        setState({ kind: "error", text: t("This map is not shared outside Envisioning yet.") });
        return;
      }
      if (!res.ok) throw new Error(String(res.status));
      const body = (await res.json()) as { map_url?: string; mailed?: boolean };
      setState({ kind: "sent", mailed: Boolean(body.mailed), url: body.map_url ?? mapUrl, email: value });
      buzz("done");
      onSent?.();
    } catch {
      buzz("failed");
      setState({ kind: "error", text: t("The invitation did not go through. Try again.") });
    }
  };
  return (
    <form
      className="space-y-2 pt-1"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      <input
        type="email"
        required
        autoComplete="off"
        aria-label={t("Their email")}
        placeholder={t("Their email")}
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        className="w-full min-h-[44px] rounded-lg border border-ink/15 bg-ground px-3 text-sm text-ink placeholder:text-ink/65 focus:border-ink/40"
      />
      {state.kind === "error" && (
        <p role="alert" className="text-sm font-semibold text-ink">
          {state.text}
        </p>
      )}
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={state.kind === "sending"}
          className={`${BUTTON} flex-1 bg-ink text-on-ink hover:bg-ink/90 disabled:opacity-70`}
        >
          {t("Send")}
        </button>
        <button type="button" onClick={() => setOpen(false)} className={`${ghost} flex-1`}>
          {t("Cancel")}
        </button>
      </div>
    </form>
  );
}

/** How to read the map: a small card with the layer colours as its key. It opens into itself. */
export function MapGuide({ onWelcome }: { onWelcome?: () => void }) {
  return (
    <FoldCard
      className="mt-3"
      title={t("How to read this map")}
      note={t("The layers and what the marks mean")}
      mark={
        <span aria-hidden="true" className="grid shrink-0 grid-cols-3 gap-1">
          {LAYER_GUIDE.map((l) => (
            <span key={l.title} className="h-2 w-2 rounded-full" style={{ backgroundColor: l.color }} />
          ))}
        </span>
      }
    >
        <div className="space-y-3 px-3 pb-3 pt-1">
          <LayerList />
          <ul className="space-y-1.5 border-t border-ink/10 pt-3 text-xs text-ink/85">
            <li className="flex items-baseline gap-2">
              <Dot color={NEUTRAL} outside />
              {t("A change from outside, with a date and a source")}
            </li>
            <li className="flex items-baseline gap-2">
              <Dot color={NEUTRAL} hollow />
              {t("Not yet confirmed by a source")}
            </li>
          </ul>
          {onWelcome && (
            <button
              type="button"
              onClick={onWelcome}
              className="w-full rounded-lg border border-ink/15 px-3 text-xs font-semibold text-ink hover:border-ink/40"
            >
              {t("Play the welcome again")}
            </button>
          )}
        </div>
    </FoldCard>
  );
}
