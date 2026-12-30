// Stone, height, tidal mud, parapet, pillar, sea, bell seal. North is the top vertex.
export const terrain: Record<string, string> = {
  '.': '石径', '^': '高台', ':': '泥滩', '+': '矮墙', '#': '石柱', '~': '深海', '*': '钟印',
}

export const charts = [
  [
    '~~..^^.~~',
    '~...+...~',
    '..#....^.',
    '.^..:#.^^',
    '..+.*..+.',
    '..#...:..',
    '~...^...~',
    '~~...+.~~',
  ],
  [
    '~...~...~',
    '.^+.#.*^.',
    '.^.:~....',
    '..#...~+.',
    '.+..~.#..',
    '.~.:~.:..',
    '...*~..^.',
    '~~..~...~',
  ],
  [
    '~^^..+..~',
    '...##....',
    '.+.::.#+.',
    '~..+*...~',
    '~.#...#.~',
    '...^.^...',
    '.+.~.~.+.',
    '...~.~...',
  ],
  [
    '~~^^.~~..',
    '~..+..#..',
    '.##.:...+',
    '....~.#.^',
    '.+..~..*^',
    '^^#.#.~~.',
    '.:..:....',
    '~..~.^^.~',
  ],
  [
    '..~...~..',
    '^*~.+.~*^',
    '..:#.#:..',
    '+..:^:..+',
    '.#..~..#.',
    '.^..~..^.',
    '~..+.+..~',
    '~~.....~~',
  ],
  [
    '~~^^*^^~~',
    '~.+...+.~',
    '...#.#...',
    '.^..:..^.',
    '~.#...#.~',
    '...+.+...',
    '.^.:.:.^.',
    '~~.....~~',
  ],
]

export const column = (p: number) => p % 9
export const row = (p: number) => Math.floor(p / 9)
export const at = (chapter: number, p: number) => charts[chapter][row(p)]?.[column(p)]
export const label = (p: number) => 'ABCDEFGHI'[column(p)] + (row(p) + 1)
export function project(chapter: number, p: number) {
  return {
    x: 570 + (column(p) - row(p)) * 55,
    y: 170 + (column(p) + row(p)) * 29 - (at(chapter, p) === '^' ? 18 : 0),
  }
}
