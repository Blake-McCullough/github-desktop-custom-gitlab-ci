/**
 * Theme styles ("skins") layered on top of the light/dark theme.
 *
 * A style can restyle the whole app. Built-in styles ship as SCSS scoped to a
 * `skin-<id>` body class; imported styles are plain CSS files that are added
 * to the page in a `<style>` element. Styles can force light or dark mode.
 */

export type SkinMode = 'light' | 'dark' | null

export interface ISkinPreview {
  readonly window: string
  readonly toolbar: string
  readonly sidebar: string
  readonly accent: string
  readonly text: string
}

export interface IAppSkin {
  readonly id: string
  readonly name: string
  readonly description: string
  readonly author: string | null
  /** Forces the app into light or dark mode while the style is on. */
  readonly mode: SkinMode
  readonly builtIn: boolean
  /** CSS for imported styles; built-in styles are compiled into the app. */
  readonly css: string
  readonly preview: ISkinPreview
}

export const DefaultSkinId = 'default'

export const BuiltInSkins: ReadonlyArray<IAppSkin> = [
  {
    id: DefaultSkinId,
    name: 'Default',
    description: 'The standard GitHub Desktop look, in light or dark.',
    author: null,
    mode: null,
    builtIn: true,
    css: '',
    preview: {
      window: '#ffffff',
      toolbar: '#24292e',
      sidebar: '#f6f8fa',
      accent: '#0969da',
      text: '#24292e',
    },
  },
  {
    id: 'windows-xp',
    name: 'Windows XP',
    description:
      'Luna blue title bars, beige panels, glossy buttons and Tahoma. Always light.',
    author: null,
    mode: 'light',
    builtIn: true,
    css: '',
    preview: {
      window: '#ece9d8',
      toolbar: '#0a5fd8',
      sidebar: '#7ba2e7',
      accent: '#316ac5',
      text: '#000000',
    },
  },
  {
    id: 'synthwave',
    name: 'Synthwave',
    description:
      'Neon pink and cyan glow on a deep purple night, with a retro sun. Always dark.',
    author: null,
    mode: 'dark',
    builtIn: true,
    css: '',
    preview: {
      window: '#140b2d',
      toolbar: '#ff2a6d',
      sidebar: '#1d1140',
      accent: '#05d9e8',
      text: '#f6ecff',
    },
  },
  {
    id: 'web-1',
    name: 'Web 1.0',
    description:
      'A late-90s homepage: grey bevelled buttons, navy title bars, blue links and a starfield. Always light.',
    author: null,
    mode: 'light',
    builtIn: true,
    css: '',
    preview: {
      window: '#c0c0c0',
      toolbar: '#000080',
      sidebar: '#000018',
      accent: '#0000ee',
      text: '#000000',
    },
  },
  {
    id: 'web-2',
    name: 'Web 2.0',
    description:
      'The glossy mid-2000s web: shiny pill buttons, rounded cards, sky blue and lime green. Always light.',
    author: null,
    mode: 'light',
    builtIn: true,
    css: '',
    preview: {
      window: '#f3f7fb',
      toolbar: '#3d8fd9',
      sidebar: '#eaf3fc',
      accent: '#7bc142',
      text: '#2b3440',
    },
  },
  {
    id: 'media-player',
    name: 'Media Player',
    description:
      'An early-2000s music player skin: brushed dark metal, chrome buttons, green LCD text and a playlist sidebar. Always dark.',
    author: null,
    mode: 'dark',
    builtIn: true,
    css: '',
    preview: {
      window: '#2a2e35',
      toolbar: '#050a06',
      sidebar: '#000000',
      accent: '#00ff5a',
      text: '#d6dce2',
    },
  },
  {
    id: 'scene',
    name: 'Scene',
    description:
      'A mid-2000s scene profile page: hot pink and electric blue on black, zebra print, checkerboards and glitter. Always dark.',
    author: null,
    mode: 'dark',
    builtIn: true,
    css: '',
    preview: {
      window: '#0a0a0c',
      toolbar: '#ff2d95',
      sidebar: '#000000',
      accent: '#00d9ff',
      text: '#fbe9f4',
    },
  },
  {
    id: 'monochrome-84',
    name: "Monochrome '84",
    description:
      'The first graphical desktops: pure black and white, dithered greys, striped title bars and square controls. Always light.',
    author: null,
    mode: 'light',
    builtIn: true,
    css: '',
    preview: {
      window: '#ffffff',
      toolbar: '#000000',
      sidebar: '#ffffff',
      accent: '#000000',
      text: '#000000',
    },
  },
  {
    id: 'pinstripe',
    name: 'Pinstripe',
    description:
      'The early-2000s gel desktop: pinstriped windows, a brushed-metal toolbar and blue “lickable” buttons that gently pulse. Always light.',
    author: null,
    mode: 'light',
    builtIn: true,
    css: '',
    preview: {
      window: '#f4f4f4',
      toolbar: '#c9c9c9',
      sidebar: '#e4e9f1',
      accent: '#3b8ef0',
      text: '#1a1a1a',
    },
  },
  {
    id: 'classic-98',
    name: 'Classic 98',
    description:
      'The late-90s desktop: grey 3D controls, navy title bars, a teal desktop and a Start-style repository button. Always light.',
    author: null,
    mode: 'light',
    builtIn: true,
    css: '',
    preview: {
      window: '#c0c0c0',
      toolbar: '#c0c0c0',
      sidebar: '#ffffff',
      accent: '#000080',
      text: '#000000',
    },
  },
  {
    id: 'frutiger-aero',
    name: 'Frutiger Aero',
    description:
      'The late-2000s glassy look: sky and grass, frosted glass panels, glossy aqua buttons and bubbles. Always light.',
    author: null,
    mode: 'light',
    builtIn: true,
    css: '',
    preview: {
      window: '#e3f3fd',
      toolbar: '#1d78c9',
      sidebar: '#7cc7f6',
      accent: '#6cc644',
      text: '#0e2a40',
    },
  },
  {
    id: 'green-screen',
    name: 'Green Screen',
    description:
      'An old terminal: glowing green phosphor on black, scan lines, monospace everywhere and a blinking block cursor. Always dark.',
    author: null,
    mode: 'dark',
    builtIn: true,
    css: '',
    preview: {
      window: '#000000',
      toolbar: '#000000',
      sidebar: '#000000',
      accent: '#33ff66',
      text: '#33ff66',
    },
  },
  {
    id: 'amber-screen',
    name: 'Amber Screen',
    description:
      'An old terminal with amber phosphor: warm glowing text on black, scan lines and monospace everywhere. Always dark.',
    author: null,
    mode: 'dark',
    builtIn: true,
    css: '',
    preview: {
      window: '#000000',
      toolbar: '#000000',
      sidebar: '#000000',
      accent: '#ffb000',
      text: '#ffb000',
    },
  },
  {
    id: 'pocket-pixel',
    name: 'Pocket Pixel',
    description:
      "A handheld game console's screen: four shades of green, chunky pixel borders and round buttons. Always light.",
    author: null,
    mode: 'light',
    builtIn: true,
    css: '',
    preview: {
      window: '#9bbc0f',
      toolbar: '#0f380f',
      sidebar: '#8bac0f',
      accent: '#9a2257',
      text: '#0f380f',
    },
  },
  {
    id: 'blueprint',
    name: 'Blueprint',
    description:
      'A technical drawing: white lines on blueprint blue over a grid, everything outlined, with dimension-style labels. Always dark.',
    author: null,
    mode: 'dark',
    builtIn: true,
    css: '',
    preview: {
      window: '#0e4a8a',
      toolbar: '#0a3566',
      sidebar: '#0e4a8a',
      accent: '#e8f1ff',
      text: '#e8f1ff',
    },
  },
  {
    id: 'vaporwave',
    name: 'Vaporwave',
    description:
      'Pastel pink and teal, marble, a checkerboard floor under a sunset, and wide-spaced lettering. Always light.',
    author: null,
    mode: 'light',
    builtIn: true,
    css: '',
    preview: {
      window: '#f3e6ff',
      toolbar: '#b967ff',
      sidebar: '#f2eef4',
      accent: '#ff71ce',
      text: '#3b1d5a',
    },
  },
  {
    id: 'cyberpunk',
    name: 'Cyberpunk',
    description:
      'Hazard yellow and black, red and cyan glitches on headings, and angled cut corners. Always dark.',
    author: null,
    mode: 'dark',
    builtIn: true,
    css: '',
    preview: {
      window: '#0b0b0d',
      toolbar: '#000000',
      sidebar: '#16161a',
      accent: '#fcee0a',
      text: '#f2f2f2',
    },
  },
  {
    id: 'notebook',
    name: 'Notebook',
    description:
      'Lined paper with a red margin, handwritten headings, sticky-note groups and sketchy hand-drawn buttons. Always light.',
    author: null,
    mode: 'light',
    builtIn: true,
    css: '',
    preview: {
      window: '#fffdf6',
      toolbar: '#f6f1e3',
      sidebar: '#fff59d',
      accent: '#ffe066',
      text: '#26324a',
    },
  },
  {
    id: 'solarized',
    name: 'Solarized',
    description:
      'The Solarized colour scheme, in light or dark following the Theme setting above.',
    author: null,
    mode: null,
    builtIn: true,
    css: '',
    preview: {
      window: '#fdf6e3',
      toolbar: '#eee8d5',
      sidebar: '#eee8d5',
      accent: '#268bd2',
      text: '#657b83',
    },
  },
  {
    id: 'nord',
    name: 'Nord',
    description:
      'The Nord colour scheme: calm arctic blues and frost. Always dark.',
    author: null,
    mode: 'dark',
    builtIn: true,
    css: '',
    preview: {
      window: '#2e3440',
      toolbar: '#3b4252',
      sidebar: '#3b4252',
      accent: '#88c0d0',
      text: '#eceff4',
    },
  },
  {
    id: 'dracula',
    name: 'Dracula',
    description:
      'The Dracula colour scheme: purple, pink and green on a dark night. Always dark.',
    author: null,
    mode: 'dark',
    builtIn: true,
    css: '',
    preview: {
      window: '#282a36',
      toolbar: '#21222c',
      sidebar: '#21222c',
      accent: '#bd93f9',
      text: '#f8f8f2',
    },
  },
  {
    id: 'winter',
    name: 'Winter',
    description:
      'Icy blue and white, frosted glass groups, icicles under the toolbar and snow falling when you have no repositories. Always light.',
    author: null,
    mode: 'light',
    builtIn: true,
    css: '',
    preview: {
      window: '#f7fbfe',
      toolbar: '#1b4f7a',
      sidebar: '#dcefff',
      accent: '#2f7fb8',
      text: '#17324a',
    },
  },
  {
    id: 'halloween',
    name: 'Halloween',
    description:
      'Dusky purple and pumpkin orange, with a full moon and bats when you have no repositories. Always dark.',
    author: null,
    mode: 'dark',
    builtIn: true,
    css: '',
    preview: {
      window: '#160f22',
      toolbar: '#0f0a18',
      sidebar: '#1d1230',
      accent: '#ff7a1a',
      text: '#f6ecdf',
    },
  },
]

const SelectedKey = 'app-skin'
const CustomKey = 'app-skins/custom'
export const MaxSkinFileSize = 256 * 1024

type Listener = () => void
const listeners = new Set<Listener>()
let storageListenerAdded = false

function notify() {
  listeners.forEach(l => l())
}

function readCustomSkins(): ReadonlyArray<IAppSkin> {
  try {
    const raw = localStorage.getItem(CustomKey)
    const parsed: unknown = raw === null ? [] : JSON.parse(raw)
    if (!Array.isArray(parsed)) {
      return []
    }
    return parsed.filter(
      (s): s is IAppSkin =>
        s !== null &&
        typeof s === 'object' &&
        typeof s.id === 'string' &&
        typeof s.name === 'string' &&
        typeof s.css === 'string' &&
        typeof s.preview === 'object'
    )
  } catch {
    return []
  }
}

function writeCustomSkins(skins: ReadonlyArray<IAppSkin>) {
  localStorage.setItem(CustomKey, JSON.stringify(skins))
}

export function getSkins(): ReadonlyArray<IAppSkin> {
  return [...BuiltInSkins, ...readCustomSkins()]
}

export function getSkin(id: string): IAppSkin | undefined {
  return getSkins().find(s => s.id === id)
}

export function getSelectedSkinId(): string {
  try {
    const id = localStorage.getItem(SelectedKey)
    return id !== null && getSkin(id) !== undefined ? id : DefaultSkinId
  } catch {
    return DefaultSkinId
  }
}

export function getSelectedSkin(): IAppSkin {
  return getSkin(getSelectedSkinId()) ?? BuiltInSkins[0]
}

export function setSelectedSkinId(id: string) {
  if (id === DefaultSkinId) {
    localStorage.removeItem(SelectedKey)
  } else {
    localStorage.setItem(SelectedKey, id)
  }
  notify()
}

/** Add or replace an imported style (matched by id). */
export function addCustomSkin(skin: IAppSkin) {
  const others = readCustomSkins().filter(s => s.id !== skin.id)
  writeCustomSkins([...others, skin])
  notify()
}

export function removeCustomSkin(id: string) {
  writeCustomSkins(readCustomSkins().filter(s => s.id !== id))
  if (localStorage.getItem(SelectedKey) === id) {
    localStorage.removeItem(SelectedKey)
  }
  notify()
}

/**
 * Run `listener` when the chosen style or the list of styles changes, in this
 * window or another one (the pipeline window shares storage with the app).
 */
export function onSkinsChanged(listener: Listener): () => void {
  if (!storageListenerAdded && typeof window !== 'undefined') {
    storageListenerAdded = true
    window.addEventListener('storage', e => {
      if (e.key === SelectedKey || e.key === CustomKey) {
        notify()
      }
    })
  }
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function slug(text: string) {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'theme'
  )
}

function readMeta(css: string, key: string): string | null {
  const match = new RegExp(`@${key}\\s*:?\\s*([^\\n*]+)`, 'i').exec(css)
  const value = match?.[1].trim()
  return value ? value : null
}

function readColor(css: string, variable: string, fallback: string) {
  const match = new RegExp(`--${variable}\\s*:\\s*([^;]+);`).exec(css)
  return match ? match[1].trim() : fallback
}

/**
 * Turn the contents of a CSS theme file into a style. Metadata comes from
 * `@name`, `@mode` (light, dark or any), `@author` and `@description` lines
 * in a comment at the top of the file.
 */
export function parseSkinFile(css: string, fileName: string): IAppSkin {
  if (css.trim().length === 0) {
    throw new Error('The theme file is empty.')
  }
  if (css.length > MaxSkinFileSize) {
    throw new Error('The theme file is larger than 256 KB.')
  }
  if (/<\/?\s*(style|script|html|head|body)\b/i.test(css)) {
    throw new Error('The theme file must be plain CSS, not HTML.')
  }

  const baseName = fileName.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '')
  const name = readMeta(css, 'name') ?? baseName
  const modeText = readMeta(css, 'mode')?.toLowerCase()
  const mode: SkinMode =
    modeText === 'light' ? 'light' : modeText === 'dark' ? 'dark' : null

  const windowColor = readColor(
    css,
    'background-color',
    mode === 'dark' ? '#1f2428' : '#ffffff'
  )
  return {
    id: `custom-${slug(name)}`,
    name,
    description: readMeta(css, 'description') ?? `Imported from ${baseName}`,
    author: readMeta(css, 'author'),
    mode,
    builtIn: false,
    css,
    preview: {
      window: windowColor,
      toolbar: readColor(css, 'toolbar-background-color', '#24292e'),
      sidebar: readColor(css, 'box-alt-background-color', windowColor),
      accent: readColor(css, 'link-button-color', '#0969da'),
      text: readColor(css, 'text-color', mode === 'dark' ? '#fff' : '#24292e'),
    },
  }
}

/**
 * A starting point for a theme file: every colour variable the app uses with
 * its current value, ready to edit and import.
 */
export function buildSkinTemplate(
  variables: ReadonlyArray<readonly [string, string]>,
  mode: 'light' | 'dark'
): string {
  const lines = variables.map(([name, value]) => `  ${name}: ${value};`)
  return [
    '/*',
    ' * @name My theme',
    ` * @mode ${mode}`,
    ' * @author Your name',
    ' * @description What this theme looks like',
    ' *',
    ' * Change any value below, delete the ones you leave alone, and import',
    ' * the file under Options → Appearance → Theme style. You can also add',
    ' * your own rules below, scoped to body.app-skin.',
    ' */',
    '',
    'body.app-skin {',
    ...lines,
    '}',
    '',
  ].join('\n')
}

const SkinStyleElementId = 'app-skin-css'

/** Apply a style's body classes and CSS to a document. */
export function applySkin(doc: Document, skin: IAppSkin) {
  const body = doc.body
  for (const className of [...body.classList]) {
    if (className.startsWith('skin-') || className === 'app-skin') {
      body.classList.remove(className)
    }
  }
  body.classList.add(`skin-${skin.id}`)
  if (skin.id !== DefaultSkinId) {
    body.classList.add('app-skin')
  }

  let style = doc.getElementById(SkinStyleElementId)
  if (skin.css.length === 0) {
    style?.remove()
    return
  }
  if (style === null) {
    style = doc.createElement('style')
    style.id = SkinStyleElementId
  }
  // Keep it last so it wins over the app's own styles.
  doc.head.appendChild(style)
  if (style.textContent !== skin.css) {
    style.textContent = skin.css
  }
}
