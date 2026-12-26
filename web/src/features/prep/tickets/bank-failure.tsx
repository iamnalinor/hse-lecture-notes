type Props = { readonly className?: string; readonly error: Error };

/** A schema error is a page of JSON: its name says enough. */
const describe = (error: Error): string =>
  error.name === "ZodError" ? "данные в неизвестном формате" : error.message;

export const BankFailure = ({ className = "", error }: Props) => (
  <p className={`${className} text-body wrap-anywhere text-muted`} role="alert">
    Не удалось загрузить вопросы: {describe(error)}
  </p>
);
