import { Component, type ReactNode } from "react";

type Props = {
  readonly children: ReactNode;
  /** What stands in for the part; it gets the error, so that the reader can learn the cause. */
  readonly fallback: (error: Error) => ReactNode;
};

type State = { readonly error: Error | undefined };

/** An optional part of the page: a crash inside it must not take the rest down with it. */
export class FailureBoundary extends Component<Props, State> {
  static getDerivedStateFromError(error: unknown): State {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  override state: State = { error: undefined };

  override render(): ReactNode {
    return this.state.error === undefined
      ? this.props.children
      : this.props.fallback(this.state.error);
  }
}
