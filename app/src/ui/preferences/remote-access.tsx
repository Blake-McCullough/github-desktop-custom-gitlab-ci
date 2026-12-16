import * as React from 'react'
import qrcode from 'qrcode-generator'
import { Checkbox, CheckboxValue } from '../lib/checkbox'
import { Button } from '../lib/button'
import { Select } from '../lib/select'
import { TextBox } from '../lib/text-box'
import { Octicon } from '../octicons'
import * as octicons from '../octicons/octicons.generated'
import * as ipcRenderer from '../../lib/ipc-renderer'
import { formatRelative } from '../../lib/format-relative'
import {
  allowRemoteAccessAddress,
  cancelRemoteAccessPairing,
  getRemoteAccessState,
  revokeRemoteAccessDevice,
  startRemoteAccessPairing,
  updateRemoteAccessSettings,
} from '../main-process-proxy'
import {
  getPairingUrl,
  IPairingInfo,
  IRefusedConnection,
  IRemoteAccessState,
  IRemoteDevice,
  RemoteConfirmMode,
} from '../../lib/remote-access/shared'

interface IRemoteAccessPaneState {
  readonly state: IRemoteAccessState | null
  readonly pairing: IPairingInfo | null
  /** Which of the computer's addresses the QR code uses. */
  readonly address: string | null
  readonly portText: string
  readonly now: number
  readonly busy: boolean
  readonly justPaired: string | null
}

/** Draw a QR code as SVG squares (no HTML strings involved). */
export function QRCode(props: {
  readonly text: string
  readonly size: number
}) {
  const qr = qrcode(0, 'M')
  qr.addData(props.text)
  qr.make()
  const count = qr.getModuleCount()
  const quiet = 4
  let d = ''
  for (let row = 0; row < count; row++) {
    for (let col = 0; col < count; col++) {
      if (qr.isDark(row, col)) {
        d += `M${col + quiet} ${row + quiet}h1v1h-1z`
      }
    }
  }
  const total = count + quiet * 2
  return (
    <svg
      className="qr-code"
      width={props.size}
      height={props.size}
      viewBox={`0 0 ${total} ${total}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label="QR code for pairing a phone"
    >
      <rect width={total} height={total} fill="#fff" />
      <path d={d} fill="#000" />
    </svg>
  )
}

function DeviceRow(props: {
  readonly device: IRemoteDevice
  readonly now: number
  readonly onRevoke: (id: string) => void
}) {
  const { device, now, onRevoke } = props
  const onClick = React.useCallback(
    () => onRevoke(device.id),
    [onRevoke, device.id]
  )
  return (
    <li>
      <Octicon symbol={octicons.deviceMobile} />
      <div className="remote-device-text">
        <span className="remote-device-name">{device.name}</span>
        <span className="remote-device-meta">
          Paired {formatRelative(device.pairedAt - now)}
          {device.lastSeenAt !== null &&
            ` · last used ${formatRelative(device.lastSeenAt - now)}`}
          {device.lastAddress !== null && ` from ${device.lastAddress}`}
        </span>
      </div>
      <Button onClick={onClick} ariaLabel={`Remove ${device.name}`}>
        Remove
      </Button>
    </li>
  )
}

function RefusedRow(props: {
  readonly refused: IRefusedConnection
  readonly now: number
  readonly onAllow: (address: string) => void
}) {
  const { refused, now, onAllow } = props
  const onClick = React.useCallback(
    () => onAllow(refused.address),
    [onAllow, refused.address]
  )
  return (
    <li>
      <Octicon symbol={octicons.alert} />
      <div className="remote-device-text">
        <span className="remote-device-name">{refused.address}</span>
        <span className="remote-device-meta">
          Turned away {formatRelative(refused.lastAt - now)}
          {refused.count > 1 && ` (${refused.count} times)`}
        </span>
      </div>
      <Button onClick={onClick}>Allow this address</Button>
    </li>
  )
}

function AllowedRow(props: {
  readonly address: string
  readonly onRemove: (address: string) => void
}) {
  const { address, onRemove } = props
  const onClick = React.useCallback(
    () => onRemove(address),
    [onRemove, address]
  )
  return (
    <li>
      <Octicon symbol={octicons.check} />
      <div className="remote-device-text">
        <span className="remote-device-name">{address}</span>
      </div>
      <Button onClick={onClick} ariaLabel={`Stop allowing ${address}`}>
        Remove
      </Button>
    </li>
  )
}

const confirmLabels: { readonly [mode in RemoteConfirmMode]: string } = {
  risky: 'Only for force pushes (recommended)',
  all: 'For every change (pull, push, commit, branches)',
  never: 'Never',
}

/** Options → Remote access. Changes here apply straight away. */
export class RemoteAccess extends React.Component<{}, IRemoteAccessPaneState> {
  private timer: number | null = null

  public constructor(props: {}) {
    super(props)
    this.state = {
      state: null,
      pairing: null,
      address: null,
      portText: '',
      now: Date.now(),
      busy: false,
      justPaired: null,
    }
  }

  public async componentDidMount() {
    ipcRenderer.on('remote-access-state-changed', this.onStateChanged)
    this.timer = window.setInterval(this.tick, 1000)
    const state = await getRemoteAccessState()
    this.setState({ state, portText: String(state.port) })
  }

  public componentWillUnmount() {
    ipcRenderer.removeListener(
      'remote-access-state-changed',
      this.onStateChanged
    )
    if (this.timer !== null) {
      window.clearInterval(this.timer)
    }
    if (this.state.pairing !== null) {
      cancelRemoteAccessPairing()
    }
  }

  private tick = () => {
    const now = Date.now()
    const { pairing } = this.state
    if (pairing !== null && now > pairing.expiresAt) {
      this.setState({ pairing: null, now })
    } else {
      this.setState({ now })
    }
  }

  private onStateChanged = (
    _: Electron.IpcRendererEvent,
    state: IRemoteAccessState
  ) => {
    const before = this.state.state?.devices ?? []
    const added = state.devices.find(d => !before.some(b => b.id === d.id))
    // A new device means the QR code was just used.
    if (added !== undefined && this.state.pairing !== null) {
      this.setState({ state, pairing: null, justPaired: added.name })
    } else {
      this.setState({ state })
    }
  }

  private onEnabledChanged = async (
    event: React.FormEvent<HTMLInputElement>
  ) => {
    const enabled = event.currentTarget.checked
    this.setState({ busy: true })
    const state = await updateRemoteAccessSettings({ enabled })
    this.setState({
      state,
      busy: false,
      pairing: enabled ? this.state.pairing : null,
    })
  }

  private onPortChanged = (portText: string) => this.setState({ portText })

  private onPortBlur = async () => {
    const port = Number(this.state.portText)
    const current = this.state.state?.port
    if (!Number.isInteger(port) || port < 1024 || port > 65535) {
      this.setState({ portText: String(current ?? '') })
      return
    }
    if (port !== current) {
      this.setState({ busy: true })
      const state = await updateRemoteAccessSettings({ port })
      this.setState({ state, busy: false, pairing: null })
    }
  }

  private onConfirmModeChanged = async (
    event: React.FormEvent<HTMLSelectElement>
  ) => {
    const confirmMode = event.currentTarget.value as RemoteConfirmMode
    const state = await updateRemoteAccessSettings({ confirmMode })
    this.setState({ state })
  }

  private onAddressChanged = (event: React.FormEvent<HTMLSelectElement>) => {
    this.setState({ address: event.currentTarget.value })
  }

  private onPair = async () => {
    const pairing = await startRemoteAccessPairing()
    this.setState({ pairing, justPaired: null })
  }

  private onCancelPairing = () => {
    cancelRemoteAccessPairing()
    this.setState({ pairing: null })
  }

  private onRevoke = async (id: string) => {
    const state = await revokeRemoteAccessDevice(id)
    this.setState({ state })
  }

  private onAllowAddress = async (address: string) => {
    const state = await allowRemoteAccessAddress(address, true)
    this.setState({ state })
  }

  private onRemoveAllowedAddress = async (address: string) => {
    const state = await allowRemoteAccessAddress(address, false)
    this.setState({ state })
  }

  /**
   * Connections from outside private networks are dropped. Phones on some
   * VPNs come from such addresses, so show them and offer to allow them.
   */
  private renderNetworkAccess(state: IRemoteAccessState) {
    const { refused, allowedAddresses } = state
    if (refused.length === 0 && allowedAddresses.length === 0) {
      return null
    }
    return (
      <div className="advanced-section">
        <h2>Other networks</h2>
        {refused.length > 0 && (
          <>
            <p className="settings-description">
              These addresses tried to connect but aren't on a private network,
              so they were turned away. If one is your phone (for example over a
              VPN), allow it, then scan the QR code again. Only allow addresses
              you recognise.
            </p>
            <ul className="remote-devices remote-refused">
              {refused.map(r => (
                <RefusedRow
                  key={r.address}
                  refused={r}
                  now={this.state.now}
                  onAllow={this.onAllowAddress}
                />
              ))}
            </ul>
          </>
        )}
        {allowedAddresses.length > 0 && (
          <>
            <p className="settings-description">
              Also allowed to connect (phones still need to be paired):
            </p>
            <ul className="remote-devices">
              {allowedAddresses.map(a => (
                <AllowedRow
                  key={a}
                  address={a}
                  onRemove={this.onRemoveAllowedAddress}
                />
              ))}
            </ul>
          </>
        )}
      </div>
    )
  }

  private renderPairing(state: IRemoteAccessState) {
    const { pairing, now, justPaired } = this.state
    if (pairing === null) {
      return (
        <div className="remote-pair">
          <Button onClick={this.onPair} disabled={!state.running}>
            <Octicon symbol={octicons.deviceMobile} /> Pair a phone…
          </Button>
          {justPaired !== null && (
            <p className="remote-paired" role="status">
              <Octicon symbol={octicons.check} /> Paired {justPaired}.
            </p>
          )}
        </div>
      )
    }

    const address =
      this.state.address !== null &&
      state.addresses.includes(this.state.address)
        ? this.state.address
        : state.addresses[0] ?? 'localhost'
    const url = getPairingUrl(address, state.port, pairing.code)
    const left = Math.max(0, Math.round((pairing.expiresAt - now) / 1000))
    const code = `${pairing.code.slice(0, 4)}-${pairing.code.slice(4)}`

    return (
      <div className="remote-pairing">
        <QRCode text={url} size={180} />
        <div className="remote-pairing-steps">
          <ol>
            <li>
              Connect the phone to the same Wi-Fi as this computer (or the same
              private network, such as Tailscale).
            </li>
            <li>Scan the code with the phone's camera.</li>
            <li>
              The phone will warn that the connection isn't private, because the
              certificate is this computer's own. Choose to continue (often
              under <em>Advanced</em> or <em>Show details</em>).
            </li>
          </ol>
          <p>
            Or open <code className="selectable">{url.split('#')[0]}</code> and
            enter <strong className="remote-code">{code}</strong>
          </p>
          {state.addresses.length > 1 && (
            <Select
              label="Address in the QR code (pick one the phone can reach, such as a VPN or Tailscale address)"
              value={address}
              onChange={this.onAddressChanged}
            >
              {state.addresses.map(a => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </Select>
          )}
          <p className="remote-expires">
            Expires in {Math.floor(left / 60)}:
            {String(left % 60).padStart(2, '0')}.{' '}
            <Button onClick={this.onCancelPairing}>Cancel</Button>
          </p>
        </div>
      </div>
    )
  }

  private renderDevices(state: IRemoteAccessState) {
    if (state.devices.length === 0) {
      return <p className="remote-empty">No phones paired yet.</p>
    }
    const { now } = this.state
    return (
      <ul className="remote-devices">
        {state.devices.map(device => (
          <DeviceRow
            key={device.id}
            device={device}
            now={now}
            onRevoke={this.onRevoke}
          />
        ))}
      </ul>
    )
  }

  public render() {
    const { state, busy } = this.state
    if (state === null) {
      return <div className="remote-access" />
    }

    return (
      <div className="remote-access">
        <div className="advanced-section">
          <h2>Remote access</h2>
          <p className="settings-description">
            Use a phone on your network to see repositories, fetch, pull, push,
            commit and switch branches. Only devices on private networks can
            connect, and only after pairing. Changes on this tab apply straight
            away.
          </p>
          <Checkbox
            label="Let paired phones manage repositories over the network"
            value={state.enabled ? CheckboxValue.On : CheckboxValue.Off}
            onChange={this.onEnabledChanged}
            disabled={busy}
          />
          {state.error !== null && (
            <p className="remote-error" role="alert">
              {state.error}
            </p>
          )}
          {state.enabled && state.running && (
            <p className="remote-running" role="status">
              <span className="remote-dot" /> Running on{' '}
              {state.addresses.length > 0
                ? state.addresses
                    .map(a => `https://${a}:${state.port}`)
                    .join(', ')
                : `port ${state.port} (no network found)`}
            </p>
          )}
        </div>

        {state.enabled && (
          <>
            <div className="advanced-section">
              <h2>Phones</h2>
              {this.renderPairing(state)}
              {this.renderDevices(state)}
            </div>

            {this.renderNetworkAccess(state)}

            <div className="advanced-section">
              <h2>Safety</h2>
              <Select
                label="Ask on this computer before a phone changes something"
                value={state.confirmMode}
                onChange={this.onConfirmModeChanged}
              >
                {(['risky', 'all', 'never'] as const).map(mode => (
                  <option key={mode} value={mode}>
                    {confirmLabels[mode]}
                  </option>
                ))}
              </Select>
              <div className="remote-port">
                <TextBox
                  label="Port"
                  value={this.state.portText}
                  onValueChanged={this.onPortChanged}
                  onBlur={this.onPortBlur}
                  disabled={busy}
                />
              </div>
              {state.fingerprint !== null && (
                <p className="settings-description remote-fingerprint">
                  Certificate fingerprint (SHA-256), to check against what the
                  phone shows:{' '}
                  <code className="selectable">{state.fingerprint}</code>
                </p>
              )}
              <p className="settings-description">
                To use it away from home, join the computer and phone to a
                private network app such as Tailscale; don't open this port to
                the internet.
              </p>
            </div>
          </>
        )}
      </div>
    )
  }
}
