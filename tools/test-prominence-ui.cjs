// Run with Electron. The same file is the preload for one offscreen test window.
/* global window */
const assert = require('node:assert/strict')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const fs = require('fs-extra')
const root = path.resolve(process.env.KTZ_UI_APP_ROOT || path.join(__dirname, '..'))
const tmp = 'C:/codex/Temp/KTZ-Prominence2-20261221'
const build = 'C:/codex/Builds/KTZ-Prominence2-20261221'
const out = path.resolve(process.env.KTZ_UI_OUTPUT || path.join(build, 'ui'))
const packName = '프로미넌스2 모드팩'
const id = 'prominence2'

function preload() {
    const js = name => require(path.join(root, 'app/assets/js', name))
    const calls = window.prominenceUI = { pulls: 0, prepared: [], offline: false }
    const fromApp = require('node:module').createRequire(path.join(root, 'package.json'))
    const mojang = fromApp('helios-core/mojang')
    mojang.MojangRestAPI.status = async () => ({
        responseStatus: fromApp('helios-core/common').RestResponseStatus.SUCCESS,
        data: mojang.MojangRestAPI.getDefaultStatuses()
    })
    fromApp.cache[fromApp.resolve('helios-core/mojang')].exports = {
        ...mojang,
        getServerStatus: async () => ({ players: { online: 0, max: 20 } })
    }
    const { DistroAPI } = js('distromanager')
    // Exercise the launcher's real merge, cache, reload and fallback logic.
    DistroAPI.pullRemote = async () => {
        calls.pulls++
        return { data: calls.offline ? null : fs.readJsonSync(process.env.KTZ_UI_MOCK_DISTRO) }
    }
    js('authmanager').validateSelected = async () => { throw new Error('Unexpected authentication') }
    js('processbuilder').prototype.build = () => { throw new Error('Unexpected game launch') }
    js('gamefiles').prepareFiles = async (config, distro, raw) => {
        assert.equal(config.getDataDirectory(), process.env.KTZ_UI_GAME_ROOT)
        assert.equal(distro.getServerById(id).rawServer.id, raw.id)
        calls.prepared.push(['files', raw.id])
        return {}
    }
    js('prominence2').prepare = async (config, hooks) => {
        assert.equal(config.getDataDirectory(), process.env.KTZ_UI_GAME_ROOT)
        assert.equal(typeof hooks.progress, 'function')
        calls.prepared.push(['pack', config.getSelectedServer()])
    }
    js('preloader')
}

function makeFixture(profile, gameRoot, mockDistro) {
    fs.writeJsonSync(path.join(profile, 'config.json'), {
        settings: { launcher: { dataDirectory: gameRoot, language: 'ko_KR' } },
        ktz: { firstRunGuideHidden: true }, selectedServer: 'tokemon',
        selectedAccount: null, authenticationDatabase: {}, modConfigurations: [], javaConfig: {}
    })
    const distro = fs.readJsonSync(path.join(root, 'distribution.json'))
    distro.servers = distro.servers.filter(server => server.id !== id)
    distro.rss = null
    if(distro.ktz) distro.ktz.globalNews = null
    const imageRoot = path.join(root, 'app/assets/images/servers')
    for(const server of distro.servers) {
        server.address = '127.0.0.1:1'
        if(!server.ktz) continue
        server.ktz.news = server.ktz.rss = null
        for(const field of ['thumbnail', 'landingBackground', 'serverSelectBackground']) {
            const url = server.ktz[field]
            if(url?.startsWith('https://')) server.ktz[field] = pathToFileURL(path.join(imageRoot, path.basename(url))).href
        }
        server.icon = server.ktz.thumbnail
    }
    fs.writeJsonSync(mockDistro, distro)
}

async function run() {
    const { app, BrowserWindow, ipcMain, session } = require('electron')
    assert.ok(out.startsWith(path.resolve(build) + path.sep))
    fs.ensureDirSync(tmp)
    fs.ensureDirSync(out)
    const dir = fs.mkdtempSync(path.join(tmp, 'ui-'))
    process.env.ELECTRON_IS_DEV = '1'
    process.env.APPDATA = path.join(dir, 'roaming')
    process.env.LOCALAPPDATA = path.join(dir, 'local')
    process.env.TEMP = process.env.TMP = path.join(dir, 'temp')
    process.env.KTZ_UI_MOCK_DISTRO = path.join(dir, 'remote.json')
    process.env.KTZ_UI_GAME_ROOT = path.join(dir, 'game')
    const profile = path.join(process.env.APPDATA, 'KTZ Launcher')
    for(const folder of [profile, process.env.TEMP, process.env.LOCALAPPDATA]) fs.ensureDirSync(folder)
    app.setPath('userData', profile)
    app.setPath('sessionData', profile)
    app.setPath('temp', process.env.TEMP)
    app.disableHardwareAcceleration()
    makeFixture(profile, process.env.KTZ_UI_GAME_ROOT, process.env.KTZ_UI_MOCK_DISTRO)
    const remote = require('@electron/remote/main')
    remote.initialize()
    const ejs = require('ejs-electron')
    const lang = require(path.join(root, 'app/assets/js/langloader'))
    lang.setupLanguage()
    ejs.data('bkid', 0)
    ejs.data('lang', (key, args) => lang.queryEJS(key, args))
    await app.whenReady()
    session.defaultSession.webRequest.onBeforeRequest({ urls: ['https://*/*', 'http://*/*'] }, (_, done) => done({ cancel: true }))
    const win = new BrowserWindow({ show: false, frame: false, width: 1280, height: 800, webPreferences: {
        offscreen: true, nodeIntegration: true, contextIsolation: false, backgroundThrottling: false, preload: __filename
    } })
    remote.enable(win.webContents)
    const errors = []
    const checks = []
    win.webContents.on('console-message', msg => {
        if(msg.level === 'error' && !/net::ERR_BLOCKED/.test(msg.message)) errors.push(msg.message)
    })
    const exec = code => win.webContents.executeJavaScript(code, true)
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
    async function until(code) {
        const start = Date.now()
        while(!await exec(code)) {
            if(Date.now() - start > 15000) throw new Error('Timed out waiting for ' + code)
            await wait(100)
        }
    }
    async function capture(name) {
        win.webContents.invalidate()
        await wait(350)
        const image = await win.webContents.capturePage()
        assert.ok(!image.isEmpty())
        fs.writeFileSync(path.join(out, name + '.png'), image.toPNG())
    }
    async function checkArt(selector, element, file) {
        const href = pathToFileURL(path.join(root, 'app/assets/images/servers', file)).href
        await until(`getComputedStyle(document.querySelector(${JSON.stringify(selector)}), ${JSON.stringify(element)}).backgroundImage.includes(${JSON.stringify(href)})`)
        await exec(`(async () => {const image = new Image(); image.src = ${JSON.stringify(href)}; await image.decode()})()`)
    }
    const cards = "Array.from(document.querySelectorAll('.ktzServerCard'), el => el.dataset.serverId)"
    const selected = "ConfigManager.getSelectedServer() === 'prominence2'"
    const ids = "(async () => (await DistroAPI.getDistribution()).servers.filter(ktzIsServerSelectable).map(s => s.rawServer.id))()"
    const expected = ['astervale', 'tokemon', id]
    let ready = false
    let pending
    ipcMain.on('distributionIndexDone', (event, result) => {
        pending = result
        if(ready) event.sender.send('distributionIndexDone', result)
    })
    try {
        await win.loadURL(pathToFileURL(path.join(root, 'app/app.ejs')).href)
        await exec('$.fx.off = true')
        ready = true
        if(pending !== undefined) win.webContents.send('distributionIndexDone', pending)
        await until("getCurrentView() === VIEWS.loginOptions && getComputedStyle(document.getElementById('loadingContainer')).display === 'none'")
        assert.equal(await exec('ConfigManager.getLauncherDirectory()'), profile)
        assert.equal(await exec('ConfigManager.getSelectedServer()'), 'tokemon')
        assert.deepEqual(await exec(ids), expected)
        checks.push('Fixture without Prominence gains the new card and retains the prior selection')
        await exec("(() => { const user = ConfigManager.addMicrosoftAuthAccount('0'.repeat(32), 'UI-FIXTURE', 'KTZ_Traveler', 0, '', '', 0); updateSelectedAccount(user); ktzServerSelectShownThisSession = true; switchView(getCurrentView(), VIEWS.landing, 0, 0) })()")
        await until("document.body.dataset.ktzAuthenticated === 'true'")
        await exec('ktzShowServerSelect(VIEWS.landing)')
        assert.deepEqual(await exec(cards), expected)
        await exec("document.querySelector('.ktzServerCard[data-server-id=prominence2]').onclick()")
        assert.equal(await exec("document.querySelector('.ktzServerCard[selected] .ktzServerCardName').textContent"), packName)
        assert.equal(await exec("document.getElementById('ktzServerPreviewName').textContent"), packName)
        assert.equal(await exec("document.getElementById('ktzServerPreviewVersion').textContent"), '1.20.1')
        await checkArt('.ktzServerCard[selected] .ktzServerCardImage', null, 'prominence2_thumb.png')
        await checkArt('#ktzServerPreviewImage', null, 'prominence2_bg.png')
        checks.push('Korean name and Minecraft version match on selector and preview')
        await capture('prominence2-selection')
        await exec("document.getElementById('ktzServerSelectConfirm').onclick()")
        await until(selected + " && getCurrentView() === VIEWS.landing && document.getElementById('ktzHeroName').textContent === '프로미넌스2 모드팩'")
        assert.equal(await exec("document.getElementById('ktzHeroVersion').textContent"), 'Minecraft 1.20.1')
        assert.ok(await exec("!document.getElementById('launch_button').disabled"))
        assert.equal(fs.readJsonSync(path.join(profile, 'config.json')).selectedServer, id)
        await checkArt('#ktzDashboard', '::before', 'prominence2_bg.png')
        checks.push('Bundled thumbnail, selector and home backgrounds resolve and decode')
        checks.push('Home shows the pack and saves the selection')
        await capture('prominence2-home')
        const pulls = await exec('prominenceUI.pulls')
        await exec("document.getElementById('ktzPreload').onclick()")
        assert.ok(await exec('prominenceUI.pulls') > pulls)
        assert.deepEqual(await exec('prominenceUI.prepared'), [['files', id], ['pack', id]])
        assert.ok(await exec("ktzLaunchState === 'idle' && !document.getElementById('ktzDiagnosis').open"))
        assert.deepEqual(await exec(ids), expected)
        assert.ok(!fs.readJsonSync(path.join(profile, 'distribution.json')).servers.some(server => server.id === id))
        checks.push('Pre-update refresh selects only Prominence file and pack preparation, with no game or authentication')
        await exec('(async () => { prominenceUI.offline = true; onDistroRefresh(await DistroAPI.refreshDistributionOrFallback()) })()')
        assert.deepEqual(await exec(ids), expected)
        assert.ok(await exec(selected))
        await exec('populateServerListings()')
        assert.deepEqual(await exec("Array.from(document.querySelectorAll('.serverListing'), el => el.getAttribute('servid'))"), expected)
        assert.equal(await exec("document.querySelector('.serverListing[selected]').getAttribute('servid')"), id)
        checks.push('Offline fallback keeps all three cards and the saved profile in Settings')
        assert.deepEqual(errors, [])
        const report = { checks, screenshots: out, gameLaunched: false, authUsed: false }
        fs.writeJsonSync(path.join(out, 'prominence2-ui.json'), report, { spaces: 2 })
        console.log(JSON.stringify(report, null, 2))
    } catch(error) {
        console.error(JSON.stringify({ errors, checks }))
        await capture('prominence2-failure').catch(() => {})
        throw error
    }
}

if(process.type === 'renderer') preload()
else run().then(() => require('electron').app.exit(0), error => {
    console.error(error.stack)
    require('electron').app.exit(1)
})
