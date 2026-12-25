import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { SectionTitle } from "./SidebarLists";
import { t } from "./i18n";
import { paint, useTheme } from "./theme";
import type { TechnologyResearch } from "./payload";

const WWW = "https://www.envisioning.com";

/**
 * One explainer of www, as high as its drawing, always with its labels. Without `full` its headline and text stand on the page.
 * The frame paints a white ground until its own colours load, so it stays out of sight until then.
 */
function Frame({ file, title, color, full }: { file: string; title: string; color: string; full?: boolean }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState(false);
  const [height, setHeight] = useState(full ? 400 : 120);
  useEffect(() => {
    const read = (e: MessageEvent) => {
      if (e.origin !== WWW || e.source !== frame.current?.contentWindow) return;
      const h = e.data?.type === "envisioning-explainer-height" ? Number(e.data.height) : Number.NaN;
      if (Number.isFinite(h)) setHeight(Math.min(760, Math.max(60, Math.ceil(h))));
    };
    window.addEventListener("message", read);
    return () => window.removeEventListener("message", read);
  }, []);
  const theme = useTheme();
  const query = new URLSearchParams({ theme, embed: "1", flat: "1" });
  const accent = paint(color);
  if (/^#[0-9a-f]{6}$/i.test(accent)) query.set("accent", accent.slice(1));
  if (!full) query.set("text", "0");
  return (
    <iframe
      ref={frame}
      src={`${WWW}/explainers/${file}.html?${query}`}
      title={`${t("How it works")}: ${title}`}
      loading="lazy"
      tabIndex={-1}
      onLoad={() => setReady(true)}
      className={`pointer-events-none block w-full border-0 transition-opacity duration-300 ${ready ? "" : "opacity-0"}`}
      style={{ height, colorScheme: theme }}
    />
  );
}

/** How a technology works, in words and as a moving drawing that stands on the page like the text. A press shows it large. */
export function Explainer({
  file,
  text,
  title,
  color,
}: {
  file: string;
  text?: TechnologyResearch["explainer_text"];
  title: string;
  color: string;
}) {
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!open) return;
    const el = dialog.current;
    el?.showModal();
    return () => el?.close();
  }, [open]);
  return (
    <>
      <section aria-label={t("How it works")}>
        <SectionTitle label={t("How it works")} />
        {text && (
          <div className="mb-3 space-y-1 text-[13px] leading-relaxed break-words">
            <p className="text-ink/90">{text.headline}</p>
            {text.caption && <p className="text-ink/75">{text.caption}</p>}
          </div>
        )}
        <div className="relative">
        <div aria-hidden="true">
          <Frame file={file} title={title} color={color} />
        </div>
        {/* Over the drawing: a frame takes the press for itself. */}
        <button
          type="button"
          aria-haspopup="dialog"
          aria-label={`${t("How it works")}: ${title}`}
          onClick={() => setOpen(true)}
          className="absolute inset-0 rounded-lg transition-colors hover:bg-ink/5"
        />
        </div>
      </section>
      {open && (
        <dialog
          ref={dialog}
          aria-label={`${t("How it works")}: ${title}`}
          // Escape closes this one only, not the card behind it.
          onKeyDown={(e) => e.key === "Escape" && e.stopPropagation()}
          onCancel={(e) => {
            e.preventDefault();
            setOpen(false);
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpen(false);
          }}
          className="pop m-auto w-[calc(100vw-1.5rem)] max-w-[760px] rounded-xl border border-ink/15 bg-raised p-0 text-ink shadow-2xl backdrop:bg-black/60"
        >
          <div className="p-4 sm:p-6">
            <div className="mb-3 flex items-start justify-between gap-3">
              <h2 className="text-sm font-semibold leading-snug">{title}</h2>
              <button
                type="button"
                aria-label={t("Close")}
                onClick={() => setOpen(false)}
                className="-m-2 rounded-full p-2 text-ink/75 hover:bg-ink/10 hover:text-ink"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
            <Frame file={file} title={title} color={color} full />
          </div>
        </dialog>
      )}
    </>
  );
}
