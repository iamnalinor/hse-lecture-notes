/**
The path inside the site. `location` of the browser and React Router's pending `navigation.location` have the prefix
of the deployment (`/pr-147/` in a preview), `useLocation()` does not.
*/
export const sitePathname = (pathname: string): string =>
  pathname.slice(import.meta.env.BASE_URL.length - 1);
