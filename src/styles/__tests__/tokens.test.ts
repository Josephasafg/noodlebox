import { describe, expect, it } from 'vitest'

/*
 * A theme only holds if every colour in the app comes from a token. These
 * guard that: a hardcoded colour, a token missing from the dark palette, or a
 * typo'd var() name all show up as a light-mode-only detail at runtime, which
 * is exactly the kind of thing nobody notices until they switch themes.
 *
 * Vite hands back the class-name map for a *.module.css even under ?raw, so
 * the source has to be read from disk. The specifier is cast to string so it
 * stays a dynamic import: @types/node is not in this project's `types`, and
 * putting it there would let app code reach for node builtins too.
 */
const { readFileSync }: { readFileSync(path: string, encoding: 'utf8'): string } =
  await import(/* @vite-ignore */ 'node:fs' as string)

/*
 * Every file that can carry a colour: stylesheets and inline SVG alike. The
 * glob is only used to enumerate them — its keys are relative to this file,
 * so '../../x' is src/x and '../x' is this directory's parent, src/styles.
 */
const paths = Object.keys({
  ...import.meta.glob('../../**/*.css'),
  ...import.meta.glob('../../**/*.tsx'),
})
  .map((key) =>
    key.startsWith('../../') ? key.slice(6) : `styles/${key.replace('../', '')}`,
  )
  .filter((path) => !path.includes('__tests__') && !path.startsWith('test/'))
  .sort()

const TOKENS_PATH = 'styles/tokens.css'

const files = paths.map(
  (path) => [path, readFileSync(`src/${path}`, 'utf8')] as const,
)

const tokensCss = files.find(([path]) => path === TOKENS_PATH)?.[1] ?? ''
const [lightBlock, darkBlock] = tokensCss.split(":root[data-theme='dark']")

/** Colours that mean the same thing in either palette. */
const PALETTE_FREE = new Set([
  '--ink-on-accent',
  '--accent-gradient',
  '--chip-root-gradient',
  '--accent-peach',
  '--accent-pink',
  '--accent-lilac',
])

/**
 * Accent and status hues, which are shared by both palettes. A translucent
 * wash of one of these reads as the same tint over either ground, so it needs
 * no token of its own.
 */
const SHARED_HUES = [
  '255, 138, 101', // accent peach
  '255, 106, 138', // accent pink
  '194, 135, 240', // accent lilac
  '255, 205, 120', // remembered-shape amber
  '227, 93, 106', // tune flat
  '240, 163, 90', // tune warn
  '47, 179, 122', // tune good
]

/** Literals that are deliberately fixed, with the reason they are exempt. */
const EXEMPT: Record<string, string[]> = {
  // A Safari backdrop-filter hack: invisible at this alpha in either palette.
  'components/Tuner.module.css': ['rgba(254, 243, 236, 0.001)'],
}

const LITERAL = /#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)/g
const VAR_REF = /var\(\s*(--[\w-]+)/g
const DEFINITION = /^\s*(--[\w-]+):/gm

function definitionsIn(block: string): string[] {
  return [...block.matchAll(DEFINITION)].map((m) => m[1])
}

function valueOf(block: string, token: string): string {
  return block.match(new RegExp(`${token}:\\s*([^;]+);`, 's'))?.[1] ?? ''
}

function isColorValue(value: string): boolean {
  return /#|rgba?\(|gradient/.test(value)
}

describe('theme tokens', () => {
  it('reads the whole styled surface of the app', () => {
    expect(files.length).toBeGreaterThan(20)
    expect(definitionsIn(lightBlock).length).toBeGreaterThan(40)
  })

  it('has no token that only exists in dark', () => {
    const light = new Set(definitionsIn(lightBlock))
    expect(definitionsIn(darkBlock).filter((t) => !light.has(t))).toEqual([])
  })

  it('overrides every colour token in dark', () => {
    const dark = new Set(definitionsIn(darkBlock))
    const missing = definitionsIn(lightBlock).filter(
      (token) =>
        !dark.has(token) &&
        !PALETTE_FREE.has(token) &&
        isColorValue(valueOf(lightBlock, token)),
    )
    expect(missing).toEqual([])
  })

  it('resolves every var() reference in the app', () => {
    const defined = new Set(definitionsIn(tokensCss))
    const unknown = new Map<string, string[]>()
    for (const [path, text] of files) {
      const missing = [...text.matchAll(VAR_REF)]
        .map((m) => m[1])
        .filter((name) => !defined.has(name))
      if (missing.length > 0) unknown.set(path, [...new Set(missing)])
    }
    expect(Object.fromEntries(unknown)).toEqual({})
  })

  it('keeps hardcoded colours out of the components', () => {
    const strays = new Map<string, string[]>()
    for (const [path, text] of files) {
      if (path === TOKENS_PATH) continue
      const allowed = EXEMPT[path] ?? []
      const found = [...text.matchAll(LITERAL)]
        .map((m) => m[0])
        .filter(
          (literal) =>
            !allowed.includes(literal) &&
            !SHARED_HUES.some((hue) => literal.includes(hue)),
        )
      if (found.length > 0) strays.set(path, [...new Set(found)])
    }
    expect(Object.fromEntries(strays)).toEqual({})
  })
})
