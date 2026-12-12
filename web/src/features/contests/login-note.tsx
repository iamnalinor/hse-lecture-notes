import { type ReactNode, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

const VERIFY_URL =
  "https://github.com/iamnalinor/hse-lecture-notes/blob/docs/reader-readme-and-ejudge/docs/ejudge-login.md";

const LoginNote = () => (
  <details className="group text-subhead text-muted">
    <summary className="flex cursor-pointer list-none items-center gap-1.5 font-semibold text-ink marker:content-none">
      <svg
        aria-hidden="true"
        className="size-3.5 shrink-0 transition-transform group-open:rotate-90 motion-reduce:transition-none"
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2"
        viewBox="0 0 16 16"
      >
        <path d="M6 4l4 4-4 4" />
      </svg>
      Как защищен вход
    </summary>
    <p className="m-0 mt-2">
      Браузер шифрует логин и пароль для contest.solutions и проверяет сертификат eJudge. Сервер
      конспектов пересылает зашифрованные данные. Если ты сохранишь пароль, он останется в менеджере
      паролей браузера.{" "}
      <a
        className="font-semibold whitespace-nowrap text-ink underline decoration-rule underline-offset-[3px] hover:opacity-75"
        href={VERIFY_URL}
        rel="noreferrer"
        target="_blank"
      >
        Как проверить
      </a>
    </p>
  </details>
);

/**
The login screen has no slot of its own for a note, and it shows an error panel instead of the form when the
catalog cannot be read. The note goes at the end of the form (its parent lays the form out beside nothing but itself), and only while there is one.
*/
export const WithLoginNote = ({ children }: { readonly children: ReactNode }) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const [host, setHost] = useState<HTMLElement | null>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (root === null) {
      return;
    }
    const container = document.createElement("div");
    const sync = (): void => {
      const form = root.querySelector("form");
      if (form === null) {
        container.remove();
        setHost(null);
        return;
      }
      if (container.parentElement !== form) {
        form.append(container);
      }
      setHost(container);
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      container.remove();
    };
  }, []);

  return (
    <div className="flex flex-1 flex-col" ref={rootRef}>
      {children}
      {host !== null && createPortal(<LoginNote />, host)}
    </div>
  );
};
