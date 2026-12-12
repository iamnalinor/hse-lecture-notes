import { Spinner } from "./spinner.tsx";

export const ContestLoading = () => (
  <div
    aria-busy="true"
    aria-label="Загрузка"
    className="m-auto flex items-center justify-center text-muted"
    data-contest-loading=""
    role="status"
  >
    <Spinner />
  </div>
);
