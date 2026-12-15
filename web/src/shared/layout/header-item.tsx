import { type ElementType, type ReactNode, useLayoutEffect, useRef } from "react";

import { animateControl, controlDelay, type ControlName } from "./header-morph.ts";

/**
A control of the contests section in the header. It carries its name for the header's move (a copy of it
fades where it stood when the section is left) and comes in on the move's schedule, or at once on a direct visit.
*/
export const HeaderItem = ({
  as: Tag = "div",
  children,
  className,
  name,
}: {
  readonly as?: ElementType;
  readonly children: ReactNode;
  readonly className?: string;
  readonly name: ControlName;
}) => {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    const delay = controlDelay(name, performance.now());
    if (element !== null && delay !== undefined) {
      animateControl(element, delay);
    }
  }, [name]);
  return (
    <Tag className={className} data-morph={name} ref={ref}>
      {children}
    </Tag>
  );
};
