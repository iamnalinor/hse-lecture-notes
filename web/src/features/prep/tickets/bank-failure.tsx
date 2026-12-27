import { failureDetail } from "#web/domain/failure.ts";

type Props = { readonly className?: string; readonly error: Error };

export const BankFailure = ({ className = "", error }: Props) => (
  <p className={`${className} text-body wrap-anywhere text-muted`} role="alert">
    Не удалось загрузить вопросы: {failureDetail(error)}
  </p>
);
