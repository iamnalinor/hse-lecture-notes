/**
What the header does when a reader shows interest in the contests (hover, focus, a touch): the app registers it
(it loads the section's code and the editor), the header only calls it. The notes load nothing of the section by themselves.
*/
const intent: { run: (() => void) | undefined } = { run: undefined };

export const setContestsIntent = (run: () => void): void => {
  intent.run = run;
};

export const showContestsIntent = (): void => {
  intent.run?.();
};
