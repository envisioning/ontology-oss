/** @type {import("tailwindcss").Config} */
export default {
  content: {
    relative: true,
    files: ["./src/client/**/*.{ts,tsx,html}", "./src/radial-atlas/**/*.{ts,tsx}"],
  },
  // Stuck: a lead that does not move, and nothing else. A pinkish red, as far from Market's pink as from Human's orange.
  theme: { extend: { colors: { accent: "#d6f249", stuck: "#ff4757" } } },
};
