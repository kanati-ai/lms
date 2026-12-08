/** Made-up first and last names for the example learners, and a repeatable random sequence. No real people. */

export const FIRST = [
  "Aisha",
  "Ben",
  "Chloe",
  "Daniel",
  "Ella",
  "Farid",
  "Grace",
  "Harry",
  "Isla",
  "Jack",
  "Kemi",
  "Liam",
  "Maya",
  "Noah",
  "Olivia",
  "Priya",
  "Quinn",
  "Ruby",
  "Sam",
  "Tara",
  "Umar",
  "Vera",
  "Will",
  "Xena",
  "Yusuf",
  "Zara",
  "Owen",
  "Leah",
  "Theo",
  "Nia",
];
export const LAST = [
  "Adams",
  "Bennett",
  "Carter",
  "Davies",
  "Evans",
  "Fletcher",
  "Green",
  "Hughes",
  "Iqbal",
  "Jones",
  "Khan",
  "Lewis",
  "Murphy",
  "Nowak",
  "Okafor",
  "Patel",
  "Quinlan",
  "Robinson",
  "Shah",
  "Taylor",
  "Usman",
  "Vaughan",
  "Walker",
  "Young",
];

/** A small, repeatable random sequence, so the demo is the same every time it is made. */
export function random(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1_103_515_245 + 12_345) % 2_147_483_648;
    return s / 2_147_483_648;
  };
}
