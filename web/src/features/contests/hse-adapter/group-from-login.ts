const studentNumber = /^0*[1-9]\d*$/u;

export function groupCandidatesFromLogin(login: string): null | readonly string[] {
  const match = /^hse(26[1-9])(\d+)$/u.exec(login);
  const group = match?.[1];
  const number = match?.[2];
  if (group === undefined || number === undefined || !studentNumber.test(number)) {
    return null;
  }

  // The leading zero can belong to group 2610 or to the student number in 261.
  if (group === "261" && number.startsWith("0") && studentNumber.test(number.slice(1))) {
    return ["2610", group];
  }
  return [group];
}
