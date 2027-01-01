import { expect, test } from 'vitest'

const files = import.meta.glob<string>('../**/*.tsx', {
  query: '?raw',
  import: 'default',
  eager: true,
})

function offenders(pattern: RegExp, allowed: (value: string) => boolean) {
  return Object.entries(files).flatMap(([file, source]) =>
    [...source.matchAll(pattern)]
      .filter((match) => !allowed(match[1]))
      .map((match) => `${file}: ${match[0]}`)
  )
}

test('spacing uses the shared scale', () => {
  // `page` is the gap around and between blocks. The rest is for spacing inside them.
  const scale = ['page', '0', '1', '2', '4', '6', '8', '12', 'auto', 'px']
  const spacing =
    /(?<=[\s'"`:!-])(?:p|px|py|pt|pb|ps|pe|m|mx|my|mt|mb|ms|me|gap|gap-x|gap-y|space-x|space-y)-(\[[^\]]+\]|[a-z0-9.]+)(?=[\s'"`!])/g
  expect(offenders(spacing, (value) => scale.includes(value))).toEqual([])
})

test('nothing animates a property that makes the browser lay out the page again', () => {
  const cheap = /^(-(colors|opacity|transform|shadow|none)|-\[[a-z,-]+\])$/
  const layout = /width|height|padding|margin|inset|top|left/
  expect(
    offenders(
      /(?<=[\s'"`:])transition(-\[[^\]]+\]|-[a-z]+|)(?=[\s'"`])/g,
      (value) => cheap.test(value) && !layout.test(value)
    )
  ).toEqual([])
})
