/** A thread to put on screen; `id: null` is the new chat. */
export type ThreadRequest = {
  readonly id: null | string;
  /**
  The first opening of a visit. The server names the account's latest thread in every answer, and while an
  answer in it is still running that thread takes the place of the new chat.
  */
  readonly isVisitStart: boolean;
};
