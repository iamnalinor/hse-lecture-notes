const intent: { handler: (() => void) | undefined } = { handler: undefined };

/**
The app wires what happens when a reader reaches for the contests section (hover, focus, touch): the
section's code and its editor are fetched then, never on a page of lecture notes.
*/
export const setContestIntent = (handler: (() => void) | undefined): void => {
  intent.handler = handler;
};

export const signalContestIntent = (): void => {
  intent.handler?.();
};
