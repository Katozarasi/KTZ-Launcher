// KTZ patch: open the full-screen KTZ server select view from the existing landing server label.
// This keeps the original launch flow intact and only changes the server-change entry point.

let ktzMaintenanceState = {
    active: false,
    title: '',
    message: ''
}

function ktzLandingLanguage(){
    try {
        const fs = require('fs-extra')
        const path = require('path')
        const configPath = path.join(ConfigManager.getLauncherDirectory(), 'config.json')
        if(fs.existsSync(configPath)){
            const config = JSON.parse(fs.readFileSync(configPath, 'UTF-8'))
            return config?.settings?.launcher?.language || 'ko_KR'
        }
    } catch(_err) {
        // Fall back to Korean when the configured locale is unavailable.
    }
    return 'ko_KR'
}

function ktzLandingText(key){
    const lang = ktzLandingLanguage()
    const text = {
        ko_KR: {
            serverSelect: '서버 선택하기',
            serverSelectTitle: '서버 선택 화면 열기',
            globalNews: '전체공지',
            maintenanceTitle: '서버 점검 중',
            maintenanceMessage: '현재 선택한 서버는 점검 중입니다. 공지사항을 확인해 주세요.'
        },
        ja_JP: {
            serverSelect: 'サーバー選択',
            serverSelectTitle: 'サーバー選択画面を開く',
            globalNews: '全体お知らせ',
            maintenanceTitle: 'サーバーメンテナンス中',
            maintenanceMessage: '現在選択中のサーバーはメンテナンス中です。お知らせをご確認ください。'
        },
        en_US: {
            serverSelect: 'Select Server',
            serverSelectTitle: 'Open server selection screen',
            globalNews: 'Global',
            maintenanceTitle: 'Server Under Maintenance',
            maintenanceMessage: 'The selected server is currently under maintenance. Please check the news.'
        }
    }
    return (text[lang] || text.ko_KR)[key]
}

function ktzLocalizedServerName(rawServer){
    const lang = ktzLandingLanguage()
    return rawServer.ktz?.i18n?.[lang]?.name
        || rawServer.ktz?.i18n?.ko_KR?.name
        || rawServer.ktz?.shortName
        || rawServer.name
        || rawServer.id
}

function ktzIsServerInMaintenance(rawServer){
    const maintenance = rawServer?.ktz?.maintenance
    return maintenance === true || maintenance?.enabled === true
}

function ktzMaintenanceMessage(rawServer){
    const lang = ktzLandingLanguage()
    const meta = rawServer?.ktz || {}
    const maintenance = meta.maintenance

    return meta.i18n?.[lang]?.maintenanceMessage
        || meta.maintenanceMessages?.[lang]
        || maintenance?.i18n?.[lang]
        || maintenance?.message
        || meta.maintenanceMessage
        || ktzLandingText('maintenanceMessage')
}

async function ktzGetSelectedDistroServer(){
    const distro = await DistroAPI.getDistribution()
    return distro.getServerById(ConfigManager.getSelectedServer()) || distro.getMainServer()
}

async function ktzRefreshMaintenanceState(){
    try {
        const server = await ktzGetSelectedDistroServer()
        if(server != null && ktzIsServerInMaintenance(server.rawServer)){
            ktzMaintenanceState = {
                active: true,
                title: ktzLandingText('maintenanceTitle'),
                message: ktzMaintenanceMessage(server.rawServer)
            }
        } else {
            ktzMaintenanceState = {
                active: false,
                title: '',
                message: ''
            }
        }
    } catch(err) {
        console.error('Unable to refresh KTZ maintenance state.', err)
    }
}

async function ktzApplyLandingBackground(){
    try {
        const server = await ktzGetSelectedDistroServer()

        if(server == null){
            document.documentElement.style.removeProperty('--ktz-hero-image')
            return
        }

        const meta = server.rawServer.ktz || {}
        const background = meta.landingBackground || meta.background || server.rawServer.icon

        if(background != null){
            const image = `url(${JSON.stringify(background)})`
            document.documentElement.style.setProperty('--ktz-hero-image', image)
            document.body.style.backgroundImage = image
            document.body.style.backgroundSize = 'cover'
            document.body.style.backgroundPosition = 'center center'
        } else {
            document.documentElement.style.removeProperty('--ktz-hero-image')
        }
    } catch(err) {
        console.error('Unable to apply KTZ landing background.', err)
    }
}

function ktzBindLandingServerSelectButton(){
    const button = document.getElementById('server_selection_button')
    if(button == null){
        return
    }

    button.innerHTML = ktzLandingText('serverSelect')
    button.title = ktzLandingText('serverSelectTitle')
    button.onclick = async e => {
        e.target.blur()
        await ktzShowServerSelect(VIEWS.landing)
    }
}

function ktzBindMaintenanceLaunchGuard(){
    const launchButton = document.getElementById('launch_button')
    if(launchButton == null || launchButton.hasAttribute('ktz-maintenance-guard')){
        return
    }

    launchButton.setAttribute('ktz-maintenance-guard', '')
    launchButton.addEventListener('click', e => {
        if(ktzMaintenanceState.active){
            e.preventDefault()
            e.stopImmediatePropagation()
            if(typeof showLaunchFailure === 'function'){
                showLaunchFailure(ktzMaintenanceState.title, ktzMaintenanceState.message)
            } else {
                alert(`${ktzMaintenanceState.title}\n${ktzMaintenanceState.message}`)
            }
        }
    }, true)
}

function ktzPatchManagedModCleanup(){
    try {
        const fs = require('fs-extra')
        const path = require('path')
        const KtzProcessBuilder = require('./assets/js/processbuilder')
        const { Type } = require('helios-distribution-types')

        if(KtzProcessBuilder.prototype.ktzManagedModCleanupPatched){
            return
        }

        KtzProcessBuilder.prototype.ktzManagedModCleanupPatched = true
        const originalBuild = KtzProcessBuilder.prototype.build

        function collectKtzManagedModPaths(modules, keepSet){
            for(const module of modules || []){
                const raw = module.rawModule || {}
                const type = raw.type
                if((type === Type.ForgeMod || type === Type.FabricMod || type === Type.LiteMod) && String(raw.id || '').startsWith('ktz.')){
                    try {
                        keepSet.add(path.resolve(module.getPath()).toLowerCase())
                    } catch(_err) {
                        // Ignore modules without a resolvable managed path.
                    }
                }
                if(module.subModules?.length > 0){
                    collectKtzManagedModPaths(module.subModules, keepSet)
                }
            }
        }

        function removeEmptyDirs(dir, root){
            if(!fs.existsSync(dir) || path.resolve(dir) === path.resolve(root)){
                return
            }
            try {
                const entries = fs.readdirSync(dir)
                if(entries.length === 0){
                    fs.rmdirSync(dir)
                    removeEmptyDirs(path.dirname(dir), root)
                }
            } catch(_err) {
                // Ignore stale generated-file metadata from older launcher versions.
            }
        }

        function cleanupRoot(root, keepSet){
            if(!fs.existsSync(root)){
                return
            }
            const files = []
            function walk(dir){
                for(const entry of fs.readdirSync(dir)){
                    const full = path.join(dir, entry)
                    const stat = fs.statSync(full)
                    if(stat.isDirectory()){
                        walk(full)
                    } else {
                        files.push(full)
                    }
                }
            }
            walk(root)
            for(const file of files){
                const normalized = path.resolve(file).toLowerCase()
                if(!keepSet.has(normalized)){
                    fs.removeSync(file)
                    console.log('[KTZ Mod Sync] Removed stale managed mod:', file)
                    removeEmptyDirs(path.dirname(file), root)
                }
            }
        }

        KtzProcessBuilder.prototype.ktzCleanupManagedMods = function(){
            if(this.server.rawServer?.id === 'sunlitvalley') return
            const keepSet = new Set()
            collectKtzManagedModPaths(this.server.modules, keepSet)
            cleanupRoot(path.join(this.commonDir, 'modstore', 'ktz'), keepSet)
            cleanupRoot(path.join(this.commonDir, 'mods', 'fabric', 'ktz'), keepSet)
        }

        KtzProcessBuilder.prototype.build = function(...args){
            this.ktzCleanupManagedMods()
            return originalBuild.apply(this, args)
        }
    } catch(err) {
        console.error('Unable to patch KTZ managed mod cleanup.', err)
    }
}

setTimeout(() => {
    ktzBindLandingServerSelectButton()
    ktzBindMaintenanceLaunchGuard()
    ktzPatchManagedModCleanup()
    ktzRefreshMaintenanceState()
    ktzApplyLandingBackground()
}, 0)

async function ktzFetchNewsFeed(newsFeed, label){
    if(!newsFeed){
        return []
    }

    return await new Promise((resolve) => {
        if(!/^https:\/\//i.test(newsFeed)) return resolve([])
        $.ajax({
            url: newsFeed,
            dataType: 'text',
            success: (data) => {
                const xml = new DOMParser().parseFromString(data, 'application/xml')
                const items = $(xml).find('item')
                const articles = []

                for(let i=0; i<items.length; i++){
                    const el = $(items[i])
                    const rawDate = el.find('pubDate').text()
                    const parsedDate = new Date(rawDate)
                    const date = parsedDate.toLocaleDateString('en-US', {month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: 'numeric'})

                    let comments = el.find('slash\\:comments').text() || '0'
                    comments = comments + ' Comment' + (comments === '1' ? '' : 's')

                    let content = el.find('content\\:encoded').text() || el.find('description').text()

                    let link   = el.find('link').text()
                    let title  = el.find('title').text()
                    let author = el.find('dc\\:creator').text() || label || 'KTZ'

                    if(label){
                        title = `[${label}] ${title}`
                    }

                    articles.push({
                        link,
                        title,
                        date,
                        rawDate: parsedDate.getTime(),
                        author,
                        content,
                        comments,
                        commentsLink: link + '#comments'
                    })
                }

                resolve(articles)
            },
            timeout: 2500
        }).catch(() => {
            resolve([])
        })
    })
}

// Override original loadNews(): NEWS displays global news plus selected-server news.
loadNews = async function(){
    const distroData = await DistroAPI.getDistribution()
    const selectedServer = distroData.getServerById(ConfigManager.getSelectedServer()) || distroData.getMainServer()
    const globalNews = distroData.rawDistribution.ktz?.globalNews || distroData.rawDistribution.rss
    const serverNews = selectedServer?.rawServer?.ktz?.news
    const serverName = selectedServer?.rawServer != null ? ktzLocalizedServerName(selectedServer.rawServer) : null

    const [globalArticles, serverArticles, notes] = await Promise.all([
        ktzFetchNewsFeed(globalNews, ktzLandingText('globalNews')),
        ktzFetchNewsFeed(serverNews, serverName),
        selectedServer?.rawServer?.id === 'astervale'
            ? require('./assets/js/astervalepackmanager').notes(selectedServer.rawServer, Boolean(serverNews))
            : null
    ])
    const articles = [...globalArticles, ...serverArticles]
    articles.sort((a, b) => (b.rawDate || 0) - (a.rawDate || 0))
    if(notes){
        const match = articles.find(item => item.link === notes.link)
        if(match) match.content = notes.content
        else articles.unshift(notes)
    }

    return { articles }
}
