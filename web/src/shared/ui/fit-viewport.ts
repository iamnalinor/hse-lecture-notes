import { size } from "@floating-ui/react-dom";

/** Caps a floating card by the room left on its side of the anchor; its body scrolls. Goes after `flip` and `shift`. */
export const fitViewport = size({
  padding: 12,
  apply: ({ availableHeight, elements }) => {
    elements.floating.style.setProperty("max-height", `${Math.max(0, availableHeight)}px`);
  },
});
