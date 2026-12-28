export const spark = {
  coins: 303,
  cleared: 2,
  skin: 3,
  starter: 1,
  mode: 2,
  strategy: 1,
  forge: [1, 4, 0, 5, 0],
  best: [2341, 3102, 0, 0],
  auto: true,
  sound: true,
  high: false,
}
export const aero = {
  credits: 1741,
  best: [9000, 200, 0],
  frame: 1,
  cannon: 0,
  hull: 1,
  gun: 2,
  wing: 4,
  rocket: 5,
  hard: false,
  sound: false,
  high: true,
}
export const dew = {
  amber: 304,
  rank: 3,
  cleared: 7,
  stars: [3, 2, 1, 1, 2, 3, 1, ...Array(19).fill(0)],
  deck: [0, 2, 9, 15],
  sound: false,
}
export const campaigns = {
  spark: { ...spark, cleared: 8, best: [3030, 4040, 5050, 6060, 7070, 8080, 9090, 9999] },
  aero: { ...aero, best: [12000, 810, 910, 920, 930, 940, 950] },
  dew,
}
