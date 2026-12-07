// The Settings screen must show the version the package was built with.
// package.json is the source of the number; scripts/set-version.mjs writes gradle from it, and the
// gate checks those two agree. This checks the third place: the text the user actually sees.
import { readFileSync } from 'node:fs'

const [file, expected] = process.argv.slice(2)
if (!file || !expected) {
  console.error('usage: node scripts/version-text.mjs <text-file> <expected-version>')
  process.exit(2)
}
const text = readFileSync(file, 'utf8')
const hits = [`الإصدار: ${expected}`, `Version: ${expected}`].filter((s) => text.includes(s))
if (!hits.length) {
  console.error(`the version ${expected} is not on screen; looked for "الإصدار: ${expected}" and "Version: ${expected}"`)
  console.error(`first 400 chars of what was on screen: ${text.slice(0, 400)}`)
  process.exit(1)
}
console.log(`settings shows ${hits[0]}`)
