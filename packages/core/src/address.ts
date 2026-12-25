// Where a map stands on the site. The one rule, for the Worker, the build and the app.
//   /<country>/<subject>/                    a public map: "brazil-culture" is /brazil/culture/
//   /<country>/<subject>/feeds/<name>        a released feed of it (+ /feed.xml for RSS 2.0)
//   /~/<map>/                                a private map, so the names of clients stay out of the root
//   /~/<map>/feeds/<name>                    a feed inside a private map (includes drafts/private feeds)
//   /open/<map>/feeds/<name>                 a released feed of a private map (+ /feed.xml for RSS 2.0)

/** The first part of the address of every private map */
export const PRIVATE = "~";

/** The address of a map, from "/" to "/". A country of two words needs one word in the name of the map. */
export const mapPath = (slug: string, isPublic: boolean): string => (isPublic ? `/${slug.replace("-", "/")}/` : `/${PRIVATE}/${slug}/`);

/** The address of a released feed, without a "/" at the end */
export const viewPath = (slug: string, name: string, isPublic: boolean): string => (isPublic ? `${mapPath(slug, true)}feeds/${name}` : `/open/${slug}/feeds/${name}`);

/** What the app and the Worker use under the address of a map. A view with such a name would hide it. */
export const TAKEN: ReadonlySet<string> = new Set(
  "radial stack isometric layers layer shelf group node overview map signals verify chat assets briefs views feeds icon photo seen saved updates invite event".split(" "),
);

/** The Worker's own addresses. No country has one of these names. */
export const SITE: ReadonlySet<string> = new Set("open door mcp internal starlings signin datacenter".split(" "));

export interface Place {
  slug: string;
  /** What follows the address of the map, as it was asked: "", "node/x", "sinais/" */
  rest: string;
  /** Asked at an address it had before */
  old: boolean;
}

/** Which map an address belongs to. `null`: none, and nobody has to sign in to hear that. */
export function placeOf(pathname: string, isPublic: (slug: string) => boolean): Place | null {
  const [, first = "", second = "", ...more] = pathname.split("/");
  const at = (slug: string, rest: string[], old = false): Place => ({ slug: slug.toLowerCase(), rest: rest.join("/"), old });
  // Some programs write "~" as "%7E".
  if (first === PRIVATE || first === "%7E") return second ? at(second, more, isPublic(second.toLowerCase())) : null;
  const joined = `${first}-${second}`.toLowerCase();
  // Only the first "-" is a "/": "/a-b/c" is not another address of "a-b-c".
  if (second && !first.includes("-") && isPublic(joined)) return at(joined, more);
  return first ? at(first, [second, ...more], true) : null;
}
