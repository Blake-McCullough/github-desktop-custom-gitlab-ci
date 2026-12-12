import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert'
import {
  addCustomSkin,
  applySkin,
  BuiltInSkins,
  buildSkinTemplate,
  getSelectedSkin,
  getSelectedSkinId,
  getSkins,
  onSkinsChanged,
  parseSkinFile,
  removeCustomSkin,
  setSelectedSkinId,
} from '../../src/lib/app-skins'

const themeFile = `/*
 * @name Solarized Night
 * @mode dark
 * @author Sam
 * @description Low contrast blues
 */
body.app-skin {
  --background-color: #002b36;
  --toolbar-background-color: #073642;
  --text-color: #93a1a1;
}
`

describe('app skins', () => {
  beforeEach(() => {
    localStorage.clear()
    document.head.innerHTML = ''
    document.body.className = 'theme-light'
  })

  it('reads metadata and preview colours from a theme file', () => {
    const skin = parseSkinFile(themeFile, '/home/me/solar.css')
    assert.equal(skin.id, 'custom-solarized-night')
    assert.equal(skin.name, 'Solarized Night')
    assert.equal(skin.mode, 'dark')
    assert.equal(skin.author, 'Sam')
    assert.equal(skin.description, 'Low contrast blues')
    assert.equal(skin.preview.window, '#002b36')
    assert.equal(skin.preview.toolbar, '#073642')
    assert.equal(skin.builtIn, false)

    const plain = parseSkinFile('body { --x: 1; }', 'C:\\themes\\pastel.css')
    assert.equal(plain.name, 'pastel')
    assert.equal(plain.mode, null)
  })

  it('rejects files that are empty, too big or HTML', () => {
    assert.throws(() => parseSkinFile('   ', 'a.css'), /empty/)
    assert.throws(
      () => parseSkinFile('a{}'.padEnd(300 * 1024, ' '), 'a.css'),
      /256 KB/
    )
    assert.throws(
      () => parseSkinFile('</style><script>x</script>', 'a.css'),
      /plain CSS/
    )
  })

  it('stores, selects and removes imported styles', () => {
    let changes = 0
    const off = onSkinsChanged(() => changes++)
    assert.equal(getSelectedSkinId(), 'default')

    const skin = parseSkinFile(themeFile, 'solar.css')
    addCustomSkin(skin)
    setSelectedSkinId(skin.id)
    assert.equal(getSkins().length, BuiltInSkins.length + 1)
    assert.equal(getSelectedSkin().name, 'Solarized Night')

    removeCustomSkin(skin.id)
    assert.equal(getSelectedSkinId(), 'default')
    off()
    assert.equal(changes, 3)

    localStorage.setItem('app-skin', 'missing')
    assert.equal(getSelectedSkinId(), 'default')
  })

  it('applies body classes and CSS to the document', () => {
    const builtIn = { ...BuiltInSkins[0], id: 'retro', mode: 'light' as const }
    applySkin(document, builtIn)
    assert.ok(document.body.classList.contains('skin-retro'))
    assert.ok(document.body.classList.contains('app-skin'))
    assert.ok(document.body.classList.contains('theme-light'))
    assert.equal(document.getElementById('app-skin-css'), null)

    const custom = parseSkinFile(themeFile, 'solar.css')
    applySkin(document, custom)
    assert.ok(!document.body.classList.contains('skin-retro'))
    assert.equal(
      document.getElementById('app-skin-css')?.textContent,
      themeFile
    )

    applySkin(document, BuiltInSkins[0])
    assert.ok(document.body.classList.contains('skin-default'))
    assert.ok(!document.body.classList.contains('app-skin'))
    assert.equal(document.getElementById('app-skin-css'), null)
  })

  it('builds a template that parses back', () => {
    const css = buildSkinTemplate(
      [
        ['--background-color', '#fff'],
        ['--text-color', '#111'],
      ],
      'light'
    )
    assert.match(css, /body\.app-skin \{\n {2}--background-color: #fff;/)
    const skin = parseSkinFile(css, 'my-theme.css')
    assert.equal(skin.name, 'My theme')
    assert.equal(skin.mode, 'light')
  })
})
