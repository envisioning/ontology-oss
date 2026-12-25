import { PRIVATE, viewPath } from "@signals-ontology/core/address";

/** The address of a published map, from "/" to "/", and its name there. Null in the local dashboard. */
export const BASE = import.meta.env.BASE_URL;
export const MAP: string | null = (import.meta.env.VITE_STATIC_MODE === "1" && import.meta.env.VITE_MAP_SLUG) || null;
const IS_PUBLIC = !BASE.startsWith(`/${PRIVATE}/`);

// `nav.ts` knows a map as the first part of a path, "/<map>/node/x", as in the local dashboard.
export const toInner = (path: string): string => (MAP && `${path}/`.startsWith(BASE) ? `/${MAP}/${path.slice(BASE.length)}` : path);
export const toOuter = (path: string): string => {
  const [, map, rest = ""] = /^\/([^/?]*)\/?(.*)$/.exec(path) ?? [];
  return MAP && map === MAP ? `${BASE}${rest}` : path;
};

/** The address of a view of this map */
export const viewHref = (slug: string, name: string, draft = false): string =>
  MAP && !draft ? viewPath(MAP, name, IS_PUBLIC) : `${MAP ? BASE : `/${slug}/`}views/${name}`;
