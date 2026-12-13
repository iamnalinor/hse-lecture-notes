import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { ChatCodeBlock } from "#web/shared/chat/messages/code-block.tsx";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("alerts once for a failure and ignores an earlier pending write after text changes", async () => {
  const pendingWrite = Promise.withResolvers<undefined>();
  const writeText = vi
    .fn()
    .mockRejectedValueOnce(new Error("Буфер занят"))
    .mockReturnValueOnce(pendingWrite.promise)
    .mockResolvedValueOnce(undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  const alert = vi.fn();
  vi.stubGlobal("alert", alert);

  const view = render(<ChatCodeBlock code="старый код" lang="" />);
  const button = screen.getByRole("button", { name: "Скопировать код" });
  await act(async () => {
    fireEvent.click(button);
    await Promise.resolve();
  });
  expect(alert).toHaveBeenCalledExactlyOnceWith(
    "Не удалось скопировать\nКопирование · Код · Error · Буфер занят",
  );

  view.rerender(<ChatCodeBlock code="новый код" lang="" />);
  view.rerender(<ChatCodeBlock code="старый код" lang="" />);
  expect(alert).toHaveBeenCalledTimes(1);

  fireEvent.click(button);
  expect(screen.queryByText("Скопировано")).not.toBeInTheDocument();
  view.rerender(<ChatCodeBlock code="новый код" lang="" />);
  view.rerender(<ChatCodeBlock code="старый код" lang="" />);
  await act(async () => {
    pendingWrite.resolve(undefined);
    await Promise.resolve();
  });
  expect(screen.queryByText("Скопировано")).not.toBeInTheDocument();

  vi.useFakeTimers();
  view.rerender(<ChatCodeBlock code="новый код" lang="" />);
  await act(async () => {
    fireEvent.click(button);
    await Promise.resolve();
  });
  expect(writeText).toHaveBeenLastCalledWith("новый код");
  expect(screen.getByText("Скопировано")).toBeInTheDocument();
  act(() => {
    vi.advanceTimersByTime(1800);
  });
  expect(screen.queryByText("Скопировано")).not.toBeInTheDocument();
});
