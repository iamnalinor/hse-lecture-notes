import { Link } from "react-router";

/**
WebKit 240961: a positioned tr can leave an absolute link covering the viewport.
Keep the hit area inside each td. Only the title link is announced and tabbable.
*/
export const LectureCellLink = ({ to }: { readonly to: string }) => (
  <Link
    aria-hidden="true"
    className="absolute inset-0"
    onMouseDown={(event) => {
      event.preventDefault();
    }}
    tabIndex={-1}
    to={to}
  />
);
