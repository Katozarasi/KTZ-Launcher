// Set CF_PROFILE to the audited CurseForge instance. CF_PACK_ZIP optionally
// selects a local copy of the original CurseForge archive. No downloads here.
const fs = require('node:fs/promises')
const { createReadStream } = require('node:fs')
const path = require('node:path')
const { createHash } = require('node:crypto')
const StreamZip = require('node-stream-zip')

const output = path.resolve(__dirname, '../app/assets/prominence2')
const archive = process.env.CF_PACK_ZIP || 'C:/codex/Cache/KTZ-Launcher/Prominence2-4.2.0/prominence2-v4.2.0.zip'
const version = '4.2.0'
const baseHash = '1d77089d4e0cb2fc923af3edce9dd18cdaf921c60fb9cae7996fe25f11801cb7'
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')

// Additional files reviewed against this specific profile. Never recurse into
// local/, essential/, xaero/ or the instance root: those contain personal data.
const extras = [
    'options.txt', 'optionsviveprofiles.txt',
    'local/ftblibrary-client.snbt', 'local/ftbquests/client-config.snbt',
    'data/fabricDefaultResourcePacks.dat',
    'data/serilum/cache/config/mod_toggles.json',
    'data/serilum/translations/applied.json', 'data/serilum/translations/pack.mcmeta',
    'data/serilum/translations/assets/collective/lang/ko_kr.json',
    'resourcepacks/한글화.zip',
    'config/ftbq-linespacing.properties', 'config/koreanpatch.json5',
    'config/modernui-label-fix.properties', 'config/tiered.json5', 'config/tooltippadding.properties',
    'config/fancymenu/locals/ko_kr.local',
    'config/ModernUI/bootstrap.properties', 'config/ModernUI/client.toml',
    'config/ModernUI/common.toml', 'config/ModernUI/korean_font.ttf', 'config/ModernUI/text.toml',
    'config/paxi/datapacks/WDA-NamedMobs-Translatable.zip',
    'config/paxi/resourcepacks/WDA-NamedMobs-KO.zip',
    'mods/aquamirae-book-i18n-1.0.0.jar', 'mods/collective-utf8-fix-1.0.0.jar',
    'mods/ftbq-linespacing-1.0.0.jar', 'mods/hardcoded-book-i18n-1.0.0.jar',
    'mods/modernui-label-fix-1.0.0.jar', 'mods/prominence-dialogue-fontfix-1.0.0.jar',
    'mods/prominent-i18n-1.0.0.jar', 'mods/tooltip-padding-1.0.0.jar'
]

// These files can occur even in the publisher's overrides. Do not transfer
// anyone's account state, consent, caches, host fingerprint or diagnostics.
const omit = new Set([
    'config/yosbr/essential/onboarding.json', 'config/fancymenu/user_variables.db',
    'config/resourceful-config-web.json', 'config/sodium-fingerprint.json',
    'config/euphoria_patcher/.data.json', 'config/jade/usernamecache.json',
    'config/bclib/cache.json', 'config/rpg_series/tag_cache.json', 'config/ftbqt-cache.json'
])

function useOverride(name) {
    return /^(?:config|defaultconfigs|mods|resourcepacks|datapacks|shaderpacks)\//.test(name) &&
        !/^config\/(?:tfq-batch-state|spark\/tmp|ktnilcks\/nodes)\//i.test(name) &&
        !/(?:\.bak\d*$|[._]backup|\.old$|\.tmp$|\.log$)/i.test(name) && !omit.has(name)
}

// Only allow reviewed differences to the publisher's defaults. A new local
// edit to another file should be reviewed before it can go into a release.
const customConfig = new Set([
    'bhmenu/bhmenu-general.properties', 'bhmenu/bhmenu-public_server_list.properties',
    'bhmenu/bhmenu-server_creator_banner.properties', 'distraction_free_recipes-client.toml',
    'fabric/indigo-renderer.properties', 'indium-renderer.properties', 'iris.properties',
    'ironchests/defaults.properties', 'itemborders-common.toml', 'languagereload.json',
    'legendarytooltips-common.toml', 'mcda/mcda_enable_armors.json5',
    'naturalist-client.properties', 'naturalist-server.properties', 'packetfixer.properties',
    'progressivevelocity-network.signed.json', 'prominent_settings/prominence_audio.json',
    'smart_tooltip_scroll.json5', 'sodium-options.json', 'sodiumextras-client.toml',
    'tierify-client.json5', 'uwrad.properties', 'fancymenu/options.txt',
    'fancymenu/assets/tips.txt', 'fancymenu/audio_element_controller_metas.json'
].map(name => 'config/' + name))

function checkBundle(name, bytes) {
    if(!extras.includes(name) && !customConfig.has(name) &&
        !/^config\/(?:ftbquests\/quests\/.+\.snbt|fancymenu\/(?:customization\/[^/]+\.txt|assets\/gui\/inventory\/side_button_label_\w+\.png))$/.test(name)) {
        throw new Error('Review unexpected local override: ' + name)
    }
    if(/\.(?:jar|zip|png|ttf|dat)$/.test(name)) return
    const text = bytes.toString('utf8')
    if(/\b[A-Z]:[\\/]+Users[\\/]|\/(?:home|Users)\/|(?:api[_-]?key|access[_-]?token|password|client[_-]?secret|refresh[_-]?token)["']?\s*[:=]|\b[\w.-]+@[\w.-]+\.\w{2,}\b/i.test(text)) {
        throw new Error('Review possible personal data in ' + name)
    }
    if(name === 'options.txt' && (!/^lang:ko_kr$/m.test(text) || !/^resourcePacks:.*file\/한글화\.zip/m.test(text) ||
        /^lastServer:[^\r\n]+/m.test(text) || /^soundDevice:(?!""\r?$)[^\r\n]+/m.test(text))) {
        throw new Error('Check language, enabled resource packs, last server and audio device in options.txt')
    }
}

function downloadInfo(file) {
    const url = new URL(file.downloadUrl)
    const parts = url.pathname.split('/')
    if(url.origin !== 'https://edge.forgecdn.net' || url.search || url.hash || url.username || url.password ||
        !/^\/files\/\d+\/\d+\/[^/]+$/.test(url.pathname) || Number(parts[2]) * 1000 + Number(parts[3]) !== file.id ||
        decodeURIComponent(parts[4]) !== file.fileName || /[\\/:]/.test(file.fileName)) {
        throw new Error('Invalid CurseForge URL for file ' + file.id)
    }
    return { url: url.href, size: file.fileLength, sha1: file.hashes.find(h => h.type === 1)?.value }
}

async function verifyArchive(file) {
    const { url, sha1, size } = downloadInfo(file)
    const sha1sum = createHash('sha1')
    const sha256sum = createHash('sha256')
    for await(const chunk of createReadStream(archive)) {
        sha1sum.update(chunk)
        sha256sum.update(chunk)
    }
    const hash = sha256sum.digest('hex')
    if(file.id !== 10364740 || (await fs.stat(archive)).size !== size || hash !== baseHash || sha1sum.digest('hex') !== sha1) {
        throw new Error('Incorrect or damaged Prominence II v4.2.0 archive')
    }
    return { url, hash, size }
}

function findDownloads(root, installed, manifest) {
    // Four additional CurseForge entries: Prominent UI, Korean Patch,
    // Mandala's Legacy GUI Background and Modern UI.
    const remaining = new Set([...manifest.files.map(f => f.fileID), 6371827, 8221010, 8394460, 6956341])
    const downloads = new Map()
    for(const addon of installed) {
        const file = addon.installedFile
        if(addon.filePaths.length !== 1 || !remaining.delete(file.id)) throw new Error('Unexpected addon ' + file.id)
        const name = path.relative(root, addon.filePaths[0]).split(path.sep).join('/')
        if(!/^(?:mods\/[^/]+\.jar|(?:resourcepacks|datapacks|shaderpacks)\/[^/]+\.zip)$/i.test(name) ||
            path.posix.basename(name) !== file.fileName || downloads.has(name)) {
            throw new Error('Unexpected file path for addon ' + file.id)
        }
        downloads.set(name, downloadInfo(file))
    }
    if(remaining.size) throw new Error('Missing CurseForge files: ' + [...remaining].join(', '))
    return downloads
}

async function collect(root, zip, installed) {
    const manifest = JSON.parse((await zip.entryData('manifest.json')).toString('utf8'))
    const downloads = findDownloads(root, installed, manifest)
    const names = new Set([...downloads.keys(), ...extras])
    for(const entry of Object.values(await zip.entries())) {
        if(entry.isDirectory || !entry.name.startsWith('overrides/')) continue
        const name = entry.name.slice('overrides/'.length)
        if(useOverride(name)) names.add(name)
    }
    for(const mod of await fs.readdir(path.join(root, 'mods'))) {
        if(/\.jar$/i.test(mod) && !names.has('mods/' + mod)) throw new Error('Unreviewed mod: ' + mod)
    }
    const files = []
    const bundle = new Map()
    for(const name of [...names].sort()) {
        const source = path.join(root, name)
        if(await fs.realpath(source) !== source || !(await fs.lstat(source)).isFile()) {
            throw new Error('Expected a regular, non-linked file: ' + name)
        }
        const bytes = await fs.readFile(source)
        const file = { path: name, hash: sha256(bytes), size: bytes.length }
        const download = downloads.get(name)
        const original = await zip.entry('overrides/' + name)
        if(download) {
            if(download.size !== file.size || createHash('sha1').update(bytes).digest('hex') !== download.sha1) {
                throw new Error('CurseForge addon differs from official download: ' + name)
            }
            files.push({ ...file, source: 'download', url: download.url })
        } else if(original && original.size === file.size && bytes.equals(await zip.entryData(original))) {
            files.push({ ...file, source: 'base' })
        } else {
            checkBundle(name, bytes)
            bundle.set(name, bytes)
            files.push({ ...file, source: 'bundle' })
        }
    }
    return { files, bundle }
}

async function build() {
    if(!process.env.CF_PROFILE) throw new Error('Set CF_PROFILE to the CurseForge game directory')
    const root = await fs.realpath(process.env.CF_PROFILE)
    const instance = JSON.parse(await fs.readFile(path.join(root, 'minecraftinstance.json'), 'utf8'))
    const base = await verifyArchive(instance.installedModpack.installedFile)
    const zip = new StreamZip.async({ file: archive })
    try {
        const { files, bundle } = await collect(root, zip, instance.installedAddons)
        const defaults = path.join(output, 'defaults')
        await fs.mkdir(defaults, { recursive: true })
        for(const item of await fs.readdir(defaults, { recursive: true, withFileTypes: true })) {
            const name = path.relative(defaults, path.join(item.parentPath, item.name)).split(path.sep).join('/')
            if(!item.isDirectory() && (!item.isFile() || !bundle.has(name))) throw new Error('Review stale output: ' + name)
        }
        for(const [name, bytes] of bundle) {
            const dest = path.join(defaults, name)
            await fs.mkdir(path.dirname(dest), { recursive: true })
            await fs.writeFile(dest, bytes)
            if(!bytes.equals(await fs.readFile(dest))) throw new Error('Failed to verify bundle: ' + name)
        }
        const serialized = JSON.stringify({ version, base, files }, null, 2) + '\n'
        await fs.writeFile(path.join(output, 'manifest.json'), serialized)
        for(const source of ['base', 'download', 'bundle']) {
            const items = files.filter(f => f.source === source)
            console.log(source, items.length, 'files,', items.reduce((sum, f) => sum + f.size, 0), 'bytes')
        }
        console.log('manifest SHA-256:', sha256(serialized))
    } finally {
        await zip.close()
    }
}

build().catch(error => {
    console.error(error.message)
    process.exitCode = 1
})
