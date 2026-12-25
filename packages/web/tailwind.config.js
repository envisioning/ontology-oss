import { THEME_VARS } from "./src/client/palette.ts";

/** The colours of the theme (styles.css), so that `text-ink/65` works in both. */
const themed = (name) => `rgb(var(--${name}) / <alpha-value>)`;

/** @type {import("tailwindcss").Config} */
export default {
  content: {
    relative: true,
    files: ["./src/client/**/*.{ts,tsx,html}", "./src/radial-atlas/**/*.{ts,tsx}"],
  },
  // Stuck: a lead that does not move, and nothing else. A soft pinkish red, as far from Market's pink as from Human's orange.
  theme: {
    extend: {
      colors: {
        accent: "#d6f249",
        ...Object.fromEntries(["ink", "on-ink", "ground", "raised", "card", "deep", "lift", "mark", "stuck"].map((c) => [c, themed(c)])),
      },
      transitionTimingFunction: { spring: "var(--spring)" },
      // `scale` is the press of a button (styles.css), which would jump back without it.
      transitionProperty: { colors: "color, background-color, border-color, text-decoration-color, fill, stroke, scale" },
    },
  },
  plugins: [
    ({ addBase }) => addBase({ ":root": THEME_VARS.dark, ":root.light": THEME_VARS.light }),
    ({ addVariant }) => {
      // Small text and tight rows, for a mouse and a sidebar. Touch, a phone and a page of cards alone get the roomy ones.
      addVariant("dense", "@media (min-width: 768px) and (pointer: fine) { :root:not([data-panels='cards']) & }");
      // A phone on its side. Not a screen in the theme: a raw one there turns `max-md` off.
      addVariant("short", "@media (max-height: 500px)");
    },
  ],
  // On a touch screen a hover would stay on after the finger has left.
  future: { hoverOnlyWhenSupported: true },
};
