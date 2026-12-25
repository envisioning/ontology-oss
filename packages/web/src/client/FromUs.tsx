import { OUR_NAME, SYMBOL, WORDMARK } from "@signals-ontology/core/signature";
import type { ReactNode } from "react";
import { t } from "./i18n";

/** Our symbol and our wordmark, as on www and on the public pages */
function Signature() {
  return (
    <div role="img" aria-label={OUR_NAME} className="flex items-center gap-2.5 text-ink">
      <span
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-accent text-black [&>svg]:h-4 [&>svg]:w-4"
        dangerouslySetInnerHTML={{ __html: SYMBOL }}
      />
      <span className="[&>svg]:h-2.5 [&>svg]:w-auto" dangerouslySetInnerHTML={{ __html: WORDMARK }} />
    </div>
  );
}

/** Where we speak ourselves, not the map: signed and in our lime, so it never reads as a part of the app. */
export function FromUs({
  label,
  onClose,
  children,
}: {
  label: string;
  onClose?: () => void;
  children: ReactNode;
}) {
  return (
    <section aria-label={label} className="space-y-3 rounded-lg border border-mark/50 bg-mark/[0.07] p-4">
      <div className="flex items-center justify-between gap-2">
        <Signature />
        {onClose && (
          <button
            type="button"
            aria-label={t("Close")}
            onClick={onClose}
            className="-mr-1 -mt-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded text-ink/65 hover:text-ink"
          >
            ×
          </button>
        )}
      </div>
      {children}
    </section>
  );
}

/** The look of the one next step */
export const OUR_BUTTON = "bg-accent text-black hover:bg-accent/90";
