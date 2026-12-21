const fs = require('node:fs/promises')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { createHash, randomUUID } = require('node:crypto')
const { download, digest } = require('./transfer')
const loader = require('./prominence-loader.json')

const artwork = name => pathToFileURL(path.join(__dirname, '../images/servers', name)).href
const thumbnail = artwork('prominence2_thumb.png')
const background = artwork('prominence2_bg.png')
const subtitle = 'Hasturian Era 4.2.0 · Fabric 1.20.1'
const profile = {
    id: 'prominence2', name: '프로미넌스2 모드팩', description: subtitle,
    version: '4.2.0', icon: thumbnail, address: '1.224.237.11:25565',
    minecraftVersion: '1.20.1', mainServer: false, autoconnect: true,
    javaOptions: { supported: '17.x', suggestedMajor: 17, ram: { minimum: 6144, recommended: 8192 } },
    ktz: {
        loader: 'fabric', loaderVersion: '0.19.5', loaderName: 'Fabric',
        serverSelectVisible: true, maintenance: false, shortName: '프로미넌스2 모드팩',
        subtitle, thumbnail, landingBackground: background, serverSelectBackground: background,
        i18n: {
            ko_KR: { name: '프로미넌스2 모드팩', subtitle },
            en_US: { name: 'Prominence II', subtitle },
            ja_JP: { name: 'プロミネンス II', subtitle }
        }
    },
    modules: [loader]
}

async function atomicWrite(file, data) {
    await fs.mkdir(path.dirname(file), {recursive: true})
    const temp = file + '.' + randomUUID() + '.tmp'
    try {
        await fs.writeFile(temp, data, {flag: 'wx'})
        await fs.rename(temp, file)
    } finally {
        await fs.rm(temp, {force: true})
    }
}

// The live Fabric profile contains changing timestamps. Seed the pinned
// metadata before Helios verifies it and downloads the actual libraries.
async function installLoader(common, server) {
    const manifest = loader.subModules.find(m => m.type === 'VersionManifest')
    const file = path.join(common, 'versions', manifest.id, manifest.id + '.json')
    const resolved = server.modules.find(m => m.rawModule.id === loader.id)
        ?.subModules.find(m => m.rawModule.id === manifest.id)
    const data = manifest.artifact.ktzEmbeddedManifest
    if(resolved?.getPath() !== file || resolved.rawModule.artifact.MD5 !== manifest.artifact.MD5 ||
        createHash('md5').update(data).digest('hex') !== manifest.artifact.MD5) {
        throw new Error('Incompatible Prominence Fabric metadata')
    }
    if(!await matches(file, {size: manifest.artifact.size, hash: manifest.artifact.MD5}, 'md5')) {
        await atomicWrite(file, data)
    }
}

async function stat(file) {
    try {
        const info = await fs.lstat(file)
        if(info.isSymbolicLink()) throw new Error('Unexpected link in Prominence instance')
        return info
    } catch(err) {
        if(err.code === 'ENOENT') return null
        throw err
    }
}

async function matches(file, entry, algorithm = 'sha256') {
    const info = await stat(file)
    return info?.isFile() && info.size === entry.size && await digest(file, algorithm) === entry.hash
}

async function prepare(config, hooks = {}) {
    const manifest = require('../prominence2/manifest.json')
    const defaults = path.join(__dirname, '..', 'prominence2', 'defaults')
    return install(manifest, defaults, config, hooks)
}

// All paths and hashes below come from the bundled inventory.
// Only named files are read from the origin ZIP, never extract the full tree.
function validateEntry(entry, downloadable) {
    if(!Number.isSafeInteger(entry.size) || entry.size < 0 || !/^[0-9a-f]{64}$/.test(entry.hash)) {
        throw new Error('Invalid Prominence inventory')
    }
    if(downloadable && !/^https:\/\/edge\.forgecdn\.net\/files\/[0-9]+\/[0-9]+\/[^/?#]+$/.test(entry.url)) {
        throw new Error('Unexpected Prominence download URL')
    }
}

function validatePath(relative) {
    if(!relative || relative.split('/').some(part => !part || /[:\\\0]|[. ]$/.test(part))) {
        throw new Error('Invalid Prominence path')
    }
}

async function install(manifest, defaults, config, hooks = {}) {
    if(manifest.version !== profile.version || !manifest.files.length) throw new Error('Incompatible Prominence pack')
    const root = path.resolve(config.getInstanceDirectory(), profile.id)
    const cache = path.resolve(config.getCommonDirectory(), 'packs', profile.id)
    const checked = new Set()
    async function checkDir(dir) {
        if(checked.has(dir)) return
        if(dir !== root && dir !== cache) await checkDir(path.dirname(dir))
        const info = await stat(dir)
        if(info && !info.isDirectory()) throw new Error('Invalid Prominence directory')
        checked.add(dir)
    }
    const pending = []
    const seen = new Set()
    const required = new Map()
    const assetPath = entry => path.join(cache, entry.hash)
    validateEntry(manifest.base, true)
    await checkDir(cache)

    for(const entry of manifest.files) {
        validatePath(entry.path)
        validateEntry(entry, entry.source === 'download')
        const key = entry.path.toLowerCase()
        if(seen.has(key) || !['base', 'bundle', 'download'].includes(entry.source)) {
            throw new Error('Ambiguous Prominence inventory')
        }
        seen.add(key)
        const target = path.join(root, entry.path)
        await checkDir(path.dirname(target))
        // Restore required content, but seed user settings only when absent.
        const managed = /^(mods|resourcepacks|shaderpacks|datapacks|config\/(paxi|prominent\/dimensions))\//.test(key)
        if(managed ? await matches(target, entry) : (await stat(target))?.isFile()) continue
        pending.push({entry, target})
        const asset = entry.source === 'base' ? manifest.base : entry.source === 'download' ? entry : null
        if(asset) required.set(asset.hash, asset)
    }
    if(!pending.length) return 0

    const queue = []
    for(const asset of required.values()) {
        const file = assetPath(asset)
        if(!await matches(file, asset)) queue.push({...asset, path: file, algo: 'sha256'})
    }
    if(queue.length) await download(queue, hooks)

    let archive
    let written = 0
    const total = pending.reduce((sum, item) => sum + item.entry.size, 0)
    let transferred = 0, last = 0
    try {
        if(required.has(manifest.base.hash)) {
            const StreamZip = require('node-stream-zip')
            archive = new StreamZip.async({file: assetPath(manifest.base)})
        }
        for(const {entry, target} of pending) {
            let data
            if(entry.source === 'base') {
                const member = await archive.entry(entry.entry || 'overrides/' + entry.path)
                if(!member || member.isDirectory || member.size !== entry.size) throw new Error('Invalid pack member: ' + entry.path)
                data = await archive.entryData(member)
            } else {
                const source = entry.source === 'bundle' ? path.join(defaults, entry.path) : assetPath(entry)
                data = await fs.readFile(source)
            }
            if(data.length !== entry.size || createHash('sha256').update(data).digest('hex') !== entry.hash) {
                throw new Error('SHA-256 mismatch: ' + entry.path)
            }
            await atomicWrite(target, data)
            written++
            transferred += entry.size
            if(Date.now() - last > 150 || written === pending.length) {
                last = Date.now()
                hooks.progress?.({transferred, total, bytesPerSecond: 0})
            }
        }
    } finally {
        await archive?.close()
    }
    return written
}

module.exports = {profile, installLoader, prepare, install}
