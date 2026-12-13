import * as ContentView from './ContentView'
import * as CaptureCollection from './CaptureCollection'
import * as StatusItems from './StatusItems'
import * as ScopeView from './ScopeView'
import * as TourGuide from './TourGuide'
import * as ToursView from './ToursView'
import * as Utils from './Utils'
import * as Vsc from 'vscode'

const UNIT_CONTENT = new Map<string, string>([
    ['Composite', `
import '@$$emscript'
export const $U = $declare('COMPOSITE')

`   ],
    ['Interface', `
import '@$$emscript'
export const $U = $declare('INTERFACE')

export interface em$meta { }

export interface $I {
    em$meta: em$meta
}
`   ],
    ['Module', `
import '@$$emscript'
export const $U = $declare('MODULE')

export namespace em$meta { }

//>> ---- em$targ ---- <<//
`   ],
    ['Program', `
import '@$$emscript'
export const $U = $declare('MODULE')

export namespace em$meta { }

//>> ---- em$targ ---- <<//

export function em$run() {
    halt()
}
`   ],
    ['Template', `
import '@$$emscript'
export const $T = $declare('TEMPLATE')

export namespace em$template {
    export const $U = $declare('MODULE')

    namespace em$meta { }
}

export function $clone() { return { $T, ...em$template } }
`   ],
])

interface BindingItem extends Vsc.QuickPickItem {
    id?: string
    distro?: string
}

function pickBinding(kind: 'Board' | 'Setup', ids: string[], current: string, groupByDistro: boolean) {
    const isBoard = kind === 'Board'
    const packageIcon = Vsc.Uri.joinPath(Vsc.Uri.file(__dirname), '..', 'icons', 'package.svg')
    const mark = '$(check) current'
    const nameOf = (id: string) => id.split('://')[1] ?? id
    const groups = new Map<string, string[]>()
    for (const id of ids) {
        const distro = id.split('://')[0]
        const group = groups.get(distro) ?? []
        group.push(id)
        groups.set(distro, group)
    }
    if (!isBoard) {
        for (const group of groups.values()) {
            group.sort((a, b) => Number(nameOf(b) === 'default') - Number(nameOf(a) === 'default') ||
                nameOf(a).localeCompare(nameOf(b)))
        }
    }

    const chevron: Vsc.QuickInputButton = {
        iconPath: new Vsc.ThemeIcon('chevron-right'),
        tooltip: 'Choose another setup',
    }
    const qp = Vsc.window.createQuickPick<BindingItem>()
    qp.matchOnDescription = true
    const choice = (id: string, defaultId?: string): BindingItem => ({
        id,
        label: isBoard && id.includes('://')
            ? id.split('://')[0]
            : `${isBoard ? '$(circuit-board)' : '$(gear)'}  ${nameOf(id)}`,
        iconPath: isBoard && id.includes('://') ? packageIcon : undefined,
        description: [
            isBoard && id.includes('://') ? `$(chevron-right) $(circuit-board)  ${nameOf(id)}` : '',
            id === current ? mark : '',
            id === defaultId && nameOf(id) !== 'default' ? 'default' : '',
        ].filter(Boolean).join('  '),
    })
    const defaultFor = (group: string[]) =>
        group.length === 1 ? group[0] : group.find(id => nameOf(id) === 'default')
    const top = groupByDistro
        ? [...groups.keys()].sort().map((distro): BindingItem => {
            const group = groups.get(distro)!
            const id = group.includes(current) ? current : defaultFor(group)
            return {
                id, distro,
                label: distro,
                iconPath: packageIcon,
                description: [
                    id ? `$(chevron-right) $(gear)  ${nameOf(id)}` : '',
                    group.length > 1 ? `${group.length} setups` : '',
                    id && id === current ? mark : '',
                ].filter(Boolean).join('  '),
                buttons: group.length > 1 ? [chevron] : [],
            }
        })
        : [...groups.keys()].sort().flatMap(distro => groups.get(distro)!.map(id => choice(id)))
    if (isBoard) top.push(choice('<bare-metal>'), choice('<empty>'))

    function showItems(items: BindingItem[]) {
        qp.value = ''
        qp.items = items
        const active = items.find(item => item.id === current)
        qp.activeItems = active ? [active] : items.slice(0, 1)
    }
    function showTop() {
        qp.title = groupByDistro ? `Select ${kind} Distro` : `Select ${kind}`
        qp.buttons = []
        showItems(top)
    }
    function showGroup(distro: string) {
        const group = groups.get(distro)!
        qp.title = `Select ${kind} — ${distro}`
        qp.buttons = [Vsc.QuickInputButtons.Back]
        showItems(group.map(id => choice(id, defaultFor(group))))
    }

    return new Promise<string | undefined>(resolve => {
        qp.onDidTriggerItemButton(({ item }) => {
            if (item.distro) showGroup(item.distro)
        })
        qp.onDidTriggerButton(showTop)
        qp.onDidAccept(() => {
            const item = qp.selectedItems[0]
            if (item?.id) {
                resolve(item.id)
                qp.hide()
            } else if (item?.distro) {
                showGroup(item.distro)
            }
        })
        qp.onDidHide(() => {
            resolve(undefined)
            qp.dispose()
        })
        showTop()
        qp.show()
    })
}

export async function bindBoard() {
    const name = await pickBinding('Board', StatusItems.boardNames(), StatusItems.boardC.get() || '<empty>', false)
    if (name !== undefined) await StatusItems.boardC.set(name)
}

export async function bindSetup(uri?: Vsc.Uri) {
    const name = await pickBinding('Setup', StatusItems.setupNames(), StatusItems.setupC.get(),
        StatusItems.boardC.get() === '<bare-metal>')
    if (name !== undefined) await StatusItems.setupC.set(name)
}

export async function build(uri?: Vsc.Uri, cid?: string) {
    const is_sim = Utils.getBoard().endsWith('-sim$$')
    if (cid === undefined) {
        uri = Vsc.window.activeTextEditor?.document.uri
        cid = 'em.buildLoad'
    }
    if (!uri || !uri.path.endsWith('.em.ts')) return
    const opt = cid === 'em.buildLoad' && !is_sim ? '--load' : cid === 'em.buildMeta' ? '--meta' : ''
    await Utils.spawnLog(['emscript', 'build', '--unit', Utils.unitPath(uri), opt])
    ContentView.refresh()
    if (is_sim && cid == 'em.buildLoad') {
        await Vsc.commands.executeCommand('wokwi-vscode.start') // TODO: only for "simulated" boards
    }
}

export async function clean() {
    await Utils.spawnLog(['emscript', 'clean'])
    ContentView.refresh()
    await Vsc.commands.executeCommand('typescript.restartTsServer')
}

let vcdBusy = false

export async function defaultContentView() {
    await ContentView.defaultView()
}

export async function downloadVcd() {
    if (vcdBusy) return
    vcdBusy = true
    try {
        const uri = StatusItems.vcdC.uri()
        await Utils.updateVcd(uri)
        StatusItems.vcdC.start()
    } finally {
        vcdBusy = false
    }
}

export async function gotoPulseView() {
    await Vsc.env.openExternal(Vsc.Uri.parse('https://www.sigrok.org/wiki/Downloads'))
}

export async function initSetup() {
    Utils.refreshProps()
    const brd = Utils.getBoard()
    await StatusItems.boardC.set(brd ? brd : 'rpi.2040://PI_PICO-sim$$', false)
}

export async function newContainer(node: ContentView.Node, cks: string) {
    const newuri = await Utils.newContainer(node.uri, cks)
    if (!newuri) return
    ContentView.refresh(node)
    await ContentView.reveal(node)
    const newnode = ContentView.getNode(newuri)!
    await ContentView.reveal(newnode)
}

export async function newCaptureCollection(node: ContentView.Node) {
    if (node?.kind !== 'bucket') return
    let uri = Vsc.Uri.joinPath(node.uri, CaptureCollection.FOLDER_NAME)
    try {
        let existing: Vsc.FileStat | undefined
        try { existing = await Vsc.workspace.fs.stat(uri) }
        catch (err) {
            if (!(err instanceof Vsc.FileSystemError) || err.code !== 'FileNotFound') throw err
        }
        if (!existing) {
            const legacy = Vsc.Uri.joinPath(node.uri, CaptureCollection.LEGACY_FOLDER_NAME)
            try {
                existing = await Vsc.workspace.fs.stat(legacy)
                uri = legacy
            } catch (err) {
                if (!(err instanceof Vsc.FileSystemError) || err.code !== 'FileNotFound') throw err
            }
        }
        if (existing) {
            if (!(existing.type & Vsc.FileType.Directory) || (existing.type & Vsc.FileType.SymbolicLink)) {
                throw new Error('The Capture Collection path already exists and is not an ordinary folder.')
            }
            Vsc.window.showInformationMessage('This bucket already has a Capture Collection.')
        } else {
            await Vsc.workspace.fs.createDirectory(uri)
            const config = JSON.stringify(CaptureCollection.DEFAULTS, null, 4) + '\n'
            await Vsc.workspace.fs.writeFile(Vsc.Uri.joinPath(uri, CaptureCollection.CONFIG_NAME), Buffer.from(config, 'utf8'))
        }
        ContentView.refresh(node)
        await ContentView.revealUri(uri)
        await Vsc.commands.executeCommand('embuilder.showScope', uri)
    } catch (err) {
        Vsc.window.showErrorMessage('Unable to create Capture Collection: ' + String(err))
    }
}

export async function openCaptureCollection(node: ContentView.Node) {
    if (node?.kind !== 'captures') return
    await Vsc.commands.executeCommand('embuilder.showScope', node.uri)
}

export async function newUnit(node: ContentView.Node, uks: string) {
    const content = UNIT_CONTENT.get(uks)!
    const newuri = await Utils.newUnit(node.uri, uks, content.trim() + '\n')
    if (!newuri) return
    ContentView.refresh(node)
    await ContentView.reveal(node)
    const newnode = ContentView.getNode(newuri)!
    await ContentView.reveal(newnode)
}

export async function refresh(silent: boolean = false) {
    ContentView.refresh()
    await Vsc.commands.executeCommand('typescript.restartTsServer')
    Utils.refreshProps()
    Utils.spawnSync(['emscript', 'config'])
    if (!silent) Vsc.window.showInformationMessage(`EM•Builder refreshed`)
}

export async function remove(node: ContentView.Node) {
    const ok = await Vsc.window.showWarningMessage(
        `Permanently remove '${node.label}'?`,
        { modal: true },
        'Remove'
    )
    if (ok !== 'Remove') return

    ScopeView.closeForRemoval(node.uri)
    const rem = node.uri.toString()

    for (const ed of Vsc.window.visibleTextEditors) {
        const u = ed.document.uri.toString()
        if (u === rem || u.startsWith(rem + '/')) {
            await Vsc.window.showTextDocument(ed.document, ed.viewColumn)
            await Vsc.commands.executeCommand('workbench.action.closeActiveEditor')
        }
    }

    await Vsc.workspace.fs.delete(node.uri, { recursive: true })
    ContentView.refresh()
}

export async function revealUnit() {
    const uri = Vsc.window.activeTextEditor?.document.uri
    if (!uri || !uri.path.endsWith('.em.ts')) return
    await ContentView.revealUri(uri)
}

export async function reset() {
    let rsp = await Vsc.window.showErrorMessage('Have you committed and pushed all workspace changes?', { modal: true }, 'Proceed')
    if (!rsp) return
    rsp = await Vsc.window.showErrorMessage(`Execute 'npm start -- --reset' once we exit the EM•porium...`, { modal: true }, 'Proceed')
    if (!rsp) return
    await Vsc.commands.executeCommand('workbench.action.quit')
}

export async function revealExplorer(uri: Vsc.Uri) {
    await Vsc.commands.executeCommand('revealInExplorer', uri)
}

export async function screenshot() {
    await Utils.screenshot(`.screenshots/command-${Utils.timestamp()}`, { delayMs: 5000, notify: true })
}

let welcomePanel: Vsc.WebviewPanel | undefined

export async function showWelcome() {
    if (!welcomePanel) {

        const panel = Vsc.window.createWebviewPanel(
            'embuilder.welcome',
            'EM•Home',
            Vsc.ViewColumn.One,
            { enableScripts: true, retainContextWhenHidden: true }
        )
        welcomePanel = panel
        panel.onDidDispose(() => { welcomePanel = undefined })

        const cssUri = Vsc.Uri.joinPath(Utils.rootUri(), 'docs', 'welcome', 'style.css')
        const cssText = await Utils.readText(cssUri)

        const bodyUri = Vsc.Uri.joinPath(Utils.rootUri(), 'docs', 'welcome', 'body.html')
        const bodyText = await Utils.readText(bodyUri)

        const logoUri = panel.webview.asWebviewUri(
            Vsc.Uri.joinPath(Utils.rootUri(), 'docs', 'welcome', 'logo.png')
        )

        const nonce = Utils.mkNonce()

        panel.webview.onDidReceiveMessage(async (msg) => {
            if (msg?.kind === 'cmd' && typeof msg.id === 'string')
                await Vsc.commands.executeCommand(msg.id)
        })

        panel.webview.html = `<!doctype html>
<html>
<head>
<meta charset='utf-8'>
<meta http-equiv='Content-Security-Policy' content="default-src 'none'; img-src ${panel.webview.cspSource} https: data:; style-src ${panel.webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';">
<meta name='viewport' content='width=device-width,initial-scale=1'>
<style>
${cssText}
</style>
</head>
<body>
<div class="frame">
    <div class="logo">
        <img src="${logoUri}" alt="EM•Builder">
    </div>
${bodyText}
</div>
<script nonce='${nonce}'>
  const vscode = acquireVsCodeApi()
  document.addEventListener('keydown', (e) => {
    const link = e.target.closest('.cmd-wc[role="button"]')
    if (!link || (e.key !== 'Enter' && e.key !== ' ')) return
    e.preventDefault()
    link.click()
  })
  const frame = document.querySelector('.frame')
  const footer = document.querySelector('.home-footer')
  if (footer) document.body.appendChild(footer)
  function fitHome() {
    frame.style.zoom = '1'
    const scale = Math.min(1,
      window.innerWidth / (frame.scrollWidth + 48),
      (window.innerHeight * 0.9) / (frame.scrollHeight + 48))
    frame.style.zoom = String(Math.max(0.01, scale))
    if (footer) footer.style.fontSize = String(20 * Math.max(0.01, scale)) + 'px'
  }
  window.addEventListener('resize', fitHome)
  window.addEventListener('load', fitHome)
  document.fonts.ready.then(fitHome)
  fitHome()
  document.addEventListener('click', (e) => {
    const a = e.target.closest('.cmd-wc')
    if (!a) return
    e.preventDefault()
    vscode.postMessage({ kind: 'cmd', id: a.dataset.cmd })
  })
</script>
</body>
</html>`
    }

    welcomePanel.reveal(Vsc.ViewColumn.One, true)
    await Vsc.commands.executeCommand('workbench.action.moveEditorToFirstGroup')
    for (let i = 0; i < 20; i++) await Vsc.commands.executeCommand('workbench.action.moveEditorLeftInGroup')
    await Vsc.commands.executeCommand('workbench.action.pinEditor')
}

export async function startFirstTour() {
    await Vsc.commands.executeCommand('workbench.view.extension.emtours')
    setTimeout(async () => { await TourGuide.start(ToursView.firstTour().resourceUri!) }, 1000)
}
