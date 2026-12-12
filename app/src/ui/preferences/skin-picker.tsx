import * as React from 'react'
import { readFile, writeFile } from 'fs/promises'
import { RadioGroup } from '../lib/radio-group'
import { Button } from '../lib/button'
import { LinkButton } from '../lib/link-button'
import { showOpenDialog, showSaveDialog } from '../main-process-proxy'
import {
  addCustomSkin,
  buildSkinTemplate,
  getSkins,
  IAppSkin,
  onSkinsChanged,
  parseSkinFile,
  removeCustomSkin,
} from '../../lib/app-skins'

interface ISkinPickerProps {
  readonly selectedSkinId: string
  readonly onSelectedSkinChanged: (id: string) => void
}

interface ISkinPickerState {
  readonly skins: ReadonlyArray<IAppSkin>
  readonly message: string | null
  readonly error: string | null
}

const cssFilters = [{ name: 'CSS theme', extensions: ['css'] }]

/** Collect every CSS custom property the app defines, with its value now. */
function getCurrentVariables(): ReadonlyArray<readonly [string, string]> {
  const names = new Set<string>()
  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList
    try {
      rules = sheet.cssRules
    } catch {
      continue
    }
    const visit = (list: CSSRuleList) => {
      for (const rule of Array.from(list)) {
        if (rule instanceof CSSStyleRule) {
          for (const prop of Array.from(rule.style)) {
            if (prop.startsWith('--')) {
              names.add(prop)
            }
          }
        } else if ('cssRules' in rule) {
          visit((rule as CSSGroupingRule).cssRules)
        }
      }
    }
    visit(rules)
  }
  const style = getComputedStyle(document.body)
  return [...names]
    .sort()
    .map(name => [name, style.getPropertyValue(name).trim()] as const)
    .filter(([, value]) => value.length > 0)
}

/** Choose, import and remove theme styles. */
export class SkinPicker extends React.Component<
  ISkinPickerProps,
  ISkinPickerState
> {
  private unsubscribe: (() => void) | null = null
  private removeHandlers = new Map<string, () => void>()

  public constructor(props: ISkinPickerProps) {
    super(props)
    this.state = { skins: getSkins(), message: null, error: null }
  }

  public componentDidMount() {
    this.unsubscribe = onSkinsChanged(() =>
      this.setState({ skins: getSkins() })
    )
  }

  public componentWillUnmount() {
    this.unsubscribe?.()
  }

  private renderSkin = (id: string) => {
    const skin = this.state.skins.find(s => s.id === id)
    if (skin === undefined) {
      return <span>{id}</span>
    }
    const { preview } = skin
    return (
      <span className="skin-option">
        <span
          className="skin-preview"
          style={{ background: preview.window }}
          aria-hidden="true"
        >
          <span
            className="skin-preview-toolbar"
            style={{ background: preview.toolbar }}
          />
          <span className="skin-preview-body">
            <span
              className="skin-preview-sidebar"
              style={{ background: preview.sidebar }}
            />
            <span className="skin-preview-content">
              <span
                className="skin-preview-line"
                style={{ background: preview.text }}
              />
              <span
                className="skin-preview-line short"
                style={{ background: preview.text }}
              />
              <span
                className="skin-preview-accent"
                style={{ background: preview.accent }}
              />
            </span>
          </span>
        </span>
        <span className="skin-text">
          <span className="skin-name">
            {skin.name}
            {skin.mode !== null && (
              <span className="skin-mode">
                {skin.mode === 'light' ? 'Light only' : 'Dark only'}
              </span>
            )}
          </span>
          <span className="skin-description">
            {skin.description}
            {skin.author !== null && ` — by ${skin.author}`}
          </span>
          {!skin.builtIn && (
            <LinkButton
              className="skin-remove"
              onClick={this.getRemoveHandler(skin)}
            >
              Remove
            </LinkButton>
          )}
        </span>
      </span>
    )
  }

  private getRemoveHandler(skin: IAppSkin) {
    let handler = this.removeHandlers.get(skin.id)
    if (handler === undefined) {
      handler = () => {
        removeCustomSkin(skin.id)
        if (this.props.selectedSkinId === skin.id) {
          this.props.onSelectedSkinChanged('default')
        }
        this.setState({ message: `Removed ${skin.name}.`, error: null })
      }
      this.removeHandlers.set(skin.id, handler)
    }
    return handler
  }

  private onImport = async () => {
    const path = await showOpenDialog({
      title: 'Import theme',
      buttonLabel: 'Import',
      properties: ['openFile'],
      filters: cssFilters,
    })
    if (path === null) {
      return
    }
    try {
      const skin = parseSkinFile(await readFile(path, 'utf8'), path)
      addCustomSkin(skin)
      this.props.onSelectedSkinChanged(skin.id)
      this.setState({ message: `Imported ${skin.name}.`, error: null })
    } catch (e) {
      this.setState({
        message: null,
        error: `Couldn't import the theme: ${
          e instanceof Error ? e.message : e
        }`,
      })
    }
  }

  private onCreateTemplate = async () => {
    const path = await showSaveDialog({
      title: 'Create a theme',
      buttonLabel: 'Save',
      defaultPath: 'my-theme.css',
      filters: cssFilters,
    })
    if (path === null) {
      return
    }
    const mode = document.body.classList.contains('theme-dark')
      ? 'dark'
      : 'light'
    try {
      await writeFile(
        path,
        buildSkinTemplate(getCurrentVariables(), mode),
        'utf8'
      )
      this.setState({
        message: `Saved ${path}. Edit it, then import it here.`,
        error: null,
      })
    } catch (e) {
      this.setState({
        message: null,
        error: `Couldn't save the file: ${e instanceof Error ? e.message : e}`,
      })
    }
  }

  public render() {
    const { skins, message, error } = this.state
    const selected = skins.some(s => s.id === this.props.selectedSkinId)
      ? this.props.selectedSkinId
      : 'default'
    return (
      <div className="skin-picker">
        <RadioGroup<string>
          ariaLabelledBy="skin-heading"
          className="skin-selector"
          selectedKey={selected}
          radioButtonKeys={skins.map(s => s.id)}
          onSelectionChanged={this.props.onSelectedSkinChanged}
          renderRadioButtonLabelContents={this.renderSkin}
        />
        <div className="skin-actions">
          <Button onClick={this.onImport}>Import theme…</Button>
          <LinkButton onClick={this.onCreateTemplate}>
            Create a theme from the current colours…
          </LinkButton>
        </div>
        {message !== null && <p className="skin-message">{message}</p>}
        {error !== null && (
          <p className="skin-message error" role="alert">
            {error}
          </p>
        )}
      </div>
    )
  }
}
