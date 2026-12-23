// Zip 184: how many times "Older" was tapped. The dashboard is asked for that many more months of past games (shared/history.ts), so every
// card, sheet and tap on an older game works like any other. Its own tiny file: the admin's first download asks it for the address only.
let taps = 0;
export const olderTaps = () => taps;
export const tapOlder = () => {
  taps += 1;
};
export const resetOlder = () => {
  taps = 0;
};
