import type { KeyboardEvent, SyntheticEvent } from "react";

/** Button semantics for SVG shapes, which cannot contain a real <button>. */
export function pressable(label: string, onPress: () => void) {
  const press = (e: SyntheticEvent) => {
    e.stopPropagation();
    onPress();
  };
  return {
    role: "button" as const,
    tabIndex: 0,
    "aria-label": label,
    // A mouse click must not leave a focus mark behind; keyboard focus still shows one.
    onMouseDown: (e: SyntheticEvent) => e.preventDefault(),
    onClick: press,
    onKeyDown: (e: KeyboardEvent) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault();
      press(e);
    },
  };
}
