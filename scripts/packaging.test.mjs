// node --test scripts/packaging.test.mjs
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { parse } from 'yaml'
import { PACKAGING, fill, render, templates } from './packaging.mjs'

const read = (path) => readFileSync(join(PACKAGING, path), 'utf8')
const IMAGE = 'ghcr.io/element-3-labs/lithium:latest'
const sha = (s) => createHash('sha256').update(s).digest('hex')

/** A release folder holding every file the templates name, for `version`. */
function release(version) {
  const dir = mkdtempSync(join(tmpdir(), 'lithium-packaging-'))
  for (const name of [`Lithium_${version}_aarch64.dmg`, `Lithium_${version}_x64.dmg`, `Lithium_${version}_amd64.deb`, `Lithium_${version}_x64_en-US.msi`]) writeFileSync(join(dir, name), name)
  return dir
}

test('the container apps run the image on 8730 with /data and /media', () => {
  const unraid = read('unraid/lithium.xml')
  assert.match(unraid, /^<\?xml version="1\.0"\?>\n<Container version="2">[\s\S]*<\/Container>\n$/)
  assert.ok(unraid.includes(`<Repository>${IMAGE}</Repository>`))
  for (const target of ['8730', '/data', '/media']) assert.match(unraid, new RegExp(`<Config [^>]*Target="${target}"[^>]*>[^<]+</Config>`))
  assert.match(unraid, /Apache License 2\.0/)

  const casa = parse(read('casaos/docker-compose.yml'))
  assert.equal(casa.services.lithium.image, IMAGE)
  assert.deepEqual(casa.services.lithium.volumes.map((v) => v.target), ['/data', '/media'])
  assert.equal(casa['x-casaos'].port_map, '8730')

  const umbrel = parse(read('umbrel/docker-compose.yml'))
  assert.equal(umbrel.services.app_proxy.environment.APP_PORT, 8730)
  assert.equal(umbrel.services.server.image, IMAGE)
  const app = parse(read('umbrel/umbrel-app.yml'))
  for (const key of ['id', 'name', 'tagline', 'description', 'developer', 'website', 'repo', 'support', 'port']) assert.ok(app[key], key)
  assert.equal(app.port, 8730)

  const truenas = parse(read('truenas/compose.yaml'))
  assert.equal(truenas.services.lithium.image, IMAGE)
  assert.deepEqual(truenas.services.lithium.ports, ['8730:8730'])
})

test('every template fills into a valid file, with each release file\'s checksum', () => {
  const dir = release('1.2.3')
  const out = mkdtempSync(join(tmpdir(), 'lithium-packaging-out-'))
  const lines = render('1.2.3', dir, out)
  assert.equal(lines.length, new Set(templates().map(([c]) => c)).size)
  assert.ok(lines.every((l) => !l.includes('skipped')), lines.join('\n'))

  const cask = readFileSync(join(out, 'homebrew-lithium.rb'), 'utf8')
  assert.match(cask, /version "1\.2\.3"/)
  assert.ok(cask.includes(`arm:   "${sha('Lithium_1.2.3_aarch64.dmg')}"`))
  assert.ok(cask.includes(`intel: "${sha('Lithium_1.2.3_x64.dmg')}"`))

  const installer = parse(readFileSync(join(out, 'winget-Element3Labs.Lithium.installer.yaml'), 'utf8'))
  assert.equal(installer.PackageVersion, '1.2.3')
  assert.equal(installer.Installers[0].InstallerSha256, sha('Lithium_1.2.3_x64_en-US.msi'))
  assert.equal(installer.Installers[0].InstallerUrl, 'https://github.com/Element-3-Labs/lithium/releases/download/v1.2.3/Lithium_1.2.3_x64_en-US.msi')
  for (const f of ['winget-Element3Labs.Lithium.yaml', 'winget-Element3Labs.Lithium.locale.en-US.yaml']) assert.equal(parse(readFileSync(join(out, f), 'utf8')).PackageIdentifier, 'Element3Labs.Lithium')

  const flatpak = parse(readFileSync(join(out, 'flathub-computer.lithium.desktop.yml'), 'utf8'))
  assert.equal(flatpak['app-id'], 'computer.lithium.desktop')
  assert.equal(flatpak.modules[0].sources[0].sha256, sha('Lithium_1.2.3_amd64.deb'))
  assert.equal(readdirSync(out).length, templates().length)
})

test('a channel missing a file is skipped whole, never written half-filled', () => {
  const dir = release('1.0.0')
  rmSync(join(dir, 'Lithium_1.0.0_x64_en-US.msi'))
  const out = mkdtempSync(join(tmpdir(), 'lithium-packaging-out-'))
  const lines = render('1.0.0', dir, out)
  assert.ok(lines.includes('winget: skipped, not in the release: Lithium_1.0.0_x64_en-US.msi'), lines.join('\n'))
  assert.ok(!readdirSync(out).some((f) => f.startsWith('winget-')))
  assert.ok(readdirSync(out).includes('homebrew-lithium.rb'))
  assert.deepEqual(fill('a {{sha256 Lithium_{{version}}_x64_en-US.msi}}', '1.0.0', dir), { missing: ['Lithium_1.0.0_x64_en-US.msi'] })
  assert.throws(() => fill('{{other}}', '1.0.0', dir), /unknown placeholder/)
})
