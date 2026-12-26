import { Component, type ReactNode } from "react";

type Props = { readonly children: ReactNode; readonly fallback: ReactNode };

/** An optional part of the page: a crash inside it must not take the rest down with it. */
export class FailureBoundary extends Component<Props, { failed: boolean }> {
  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }
  override state = { failed: false };
  override render(): ReactNode {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
