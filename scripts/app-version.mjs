// Set the iPhone app's version:
//
//   npm run app:version -- 1.2.0 7
//
// The first number is what people see. The second is the build number: every
// upload to App Store Connect needs a higher one than the last, even for the
// same version, so raise it on every upload.
import { readFileSync, writeFileSync } from 'node:fs'

const [version, build] = process.argv.slice(2)
if (!/^\d+\.\d+\.\d+$/.test(version ?? '') || !/^[1-9]\d*$/.test(build ?? '')) {
  console.error('usage: npm run app:version -- <version like 1.2.0> <build number like 7>')
  process.exit(1)
}

const project = new URL('../ios/App/App.xcodeproj/project.pbxproj', import.meta.url)
const text = readFileSync(project, 'utf8')
writeFileSync(
  project,
  text
    .replace(/MARKETING_VERSION = [^;]+;/g, `MARKETING_VERSION = ${version};`)
    .replace(/CURRENT_PROJECT_VERSION = [^;]+;/g, `CURRENT_PROJECT_VERSION = ${build};`),
)
console.log(`iOS app: ${version} (${build})`)
