import { useState } from "react";

/** The icon of a website, through our own Worker (`/<map>/icon/<host>`), so the site does not learn who reads the map. */
export function Favicon({ host }: { host: string }) {
  const [failed, setFailed] = useState(import.meta.env.VITE_STATIC_MODE !== "1");
  return (
    <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-md bg-ink/10 text-xs font-semibold uppercase text-ink/75">
      {failed ? (
        host[0]
      ) : (
        <img
          src={`${import.meta.env.BASE_URL}icon/${host}`}
          alt=""
          width={18}
          height={18}
          loading="lazy"
          onError={() => setFailed(true)}
          className="h-[18px] w-[18px] rounded-[3px]"
        />
      )}
    </span>
  );
}
