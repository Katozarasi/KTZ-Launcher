const fs = require('node:fs/promises')
const path = require('node:path')
const { createHash, randomUUID } = require('node:crypto')
const AdmZip = require('adm-zip')
const { download, digest } = require('./transfer')
const { filename, renderFix } = require('./sunlitrenderfix')
const { recoverOptions } = require('./sunlitsavedoptions')
const pack = require('../sunlitvalley/manifest.json')

const id = 'sunlitvalley'
const sha256 = data => createHash('sha256').update(data).digest('hex')

async function stat(file) {
    try {
        const info = await fs.lstat(file)
        if(info.isSymbolicLink()) throw new Error('Unexpected Sunlit Valley link: ' + file)
        return info
    } catch(err) {
        if(err.code === 'ENOENT') return null
        throw err
    }
}

async function matches(file, entry) {
    const info = await stat(file)
    if(info && !info.isFile()) throw new Error('Invalid Sunlit Valley file: ' + file)
    return info?.size === entry.size && await digest(file, 'sha256') === entry.hash
}

async function write(file, data) {
    const temp = path.join(path.dirname(file), '.' + randomUUID() + '.tmp')
    try {
        await fs.writeFile(temp, data, {flag: 'wx'})
        await fs.rename(temp, file)
    } finally {
        await fs.rm(temp, {force: true})
    }
}

function validatePath(relative) {
    for(const part of relative.split('/')) {
        if(!part || /[:\\\x00-\x1f<>|"?*]|[. ]$/.test(part) || /^(con|prn|nul|aux|com\d|lpt\d)(\.|$)/i.test(part)) {
            throw new Error('Unsafe Sunlit Valley path: ' + relative)
        }
    }
}

function verify(data, entry) {
    if(data.length !== entry.size || sha256(data) !== entry.hash) {
        throw new Error('Sunlit Valley SHA-256 mismatch: ' + (entry.path || entry.hash))
    }
    return data
}

// Both ZIPs are pinned by SHA-256. Only use regular data from pack directories,
// skipping generated caches, machine-specific data and default server lists.
function overrides(base, korean) {
    const files = new Map()
    for(const [data, prefix] of [[base, 'overrides/'], [korean, '']]) {
        const seen = new Set()
        for(const entry of new AdmZip(data).getEntries()) {
            if(entry.isDirectory || !entry.entryName.startsWith(prefix)) continue
            const name = entry.entryName.slice(prefix.length)
            validatePath(name)
            if(!/^(config|configureddefaults|defaultconfigs|kubejs|patchouli_books|resourcepacks|shaderpacks)\//.test(name)) {
                throw new Error('Unexpected Sunlit Valley override: ' + name)
            }
            if(/\.(log|bak|db)$|\/(servers\.dat|embeddium-fingerprint\.json)$|\/\.archive-unpack\//i.test(name)) continue
            const key = name.toLowerCase()
            if(seen.has(key)) throw new Error('Duplicate Sunlit Valley override: ' + name)
            seen.add(key)
            files.set(key, entry)
        }
    }
    return files
}

async function prepare(config, hooks = {}) {
    const root = path.resolve(config.getInstanceDirectory(), id)
    const cache = path.resolve(config.getCommonDirectory(), 'packs', id)
    const dirs = new Set()
    async function ensureDir(dir) {
        if(dirs.has(dir)) return
        const parent = path.dirname(dir)
        if(parent !== dir) await ensureDir(parent)
        const info = await stat(dir)
        if(!info) await fs.mkdir(dir)
        else if(!info.isDirectory()) throw new Error('Invalid Sunlit Valley directory: ' + dir)
        dirs.add(dir)
    }
    await ensureDir(cache)
    await ensureDir(root)

    const state = path.join(root, '.ktz-pack-state.json')
    const stateData = Buffer.from(JSON.stringify({installedVersion: pack.version}))
    const current = await matches(state, {size: stateData.length, hash: sha256(stateData)})
    const queue = []
    const pending = []
    const seen = new Map()
    const cached = entry => path.join(cache, entry.hash)
    for(const entry of [pack.base, ...pack.files]) {
        if(!Number.isSafeInteger(entry.size) || entry.size <= 0 || !/^[a-f0-9]{64}$/.test(entry.hash) ||
            !/^https:\/\/edge\.forgecdn\.net\/files\/\d+\/\d+\/[^/?#]+$/.test(entry.url)) {
            throw new Error('Invalid Sunlit Valley download metadata')
        }
        if(entry !== pack.base) {
            validatePath(entry.path)
            const key = entry.path.toLowerCase()
            if(!/^(mods\/[^/]+\.jar|(resourcepacks|shaderpacks)\/[^/]+\.zip)$/.test(key) || seen.has(key)) {
                throw new Error('Invalid Sunlit Valley add-on: ' + entry.path)
            }
            seen.set(key, entry)
            const target = path.join(root, entry.path)
            await ensureDir(path.dirname(target))
            if(await matches(target, entry)) continue
            pending.push({target, entry})
        }
        if(!await matches(cached(entry), entry)) {
            // transfer.js appends to a partial before renaming it.
            const partial = path.join(cache, '.' + sha256(entry.hash + ':' + entry.hash) + '.part')
            if((await stat(partial))?.nlink > 1) throw new Error('Linked Sunlit Valley partial')
            queue.push({...entry, path: cached(entry), algo: 'sha256'})
        }
    }
    if(queue.length) await download(queue, hooks)

    const base = verify(await fs.readFile(cached(pack.base)), pack.base)
    const korean = verify(await fs.readFile(path.join(__dirname, '../sunlitvalley/korean.zip')), pack.locale)
    const members = overrides(base, korean)
    for(const [key, member] of members) {
        // Complementary Reimagined is listed both in the manifest and the overrides.
        if(seen.has(key)) {
            verify(member.getData(), seen.get(key))
            continue
        }
        const target = path.join(root, member.entryName.replace(/^overrides\//, ''))
        await ensureDir(path.dirname(target))
        const info = await stat(target)
        if(info && !info.isFile()) throw new Error('Invalid Sunlit Valley file: ' + target)
        if(info) {
            // Preserve editable settings and scripts. Only restore packaged resources.
            if(!/^(shaderpacks|resourcepacks)\/.+\.zip$/.test(key)) continue
            if(info.size === member.header.size && await digest(target, 'sha256') === sha256(member.getData())) continue
        }
        pending.push({target, member})
    }

    const patch = renderFix(pack.files)
    const patchFile = path.join(root, 'mods', filename)
    const installPatch = !await matches(patchFile, {size: patch.length, hash: sha256(patch)})
    const total = pending.reduce((n, item) => n + (item.entry?.size ?? item.member.header.size), 0)
    let transferred = 0, last = 0
    const controller = new AbortController()
    hooks.cancel?.(() => controller.abort(Object.assign(new Error('Install interrupted'), {code: 'KTZ_CANCEL'})))
    try {
        for(const {target, entry, member} of pending) {
            controller.signal.throwIfAborted()
            const data = entry ? verify(await fs.readFile(cached(entry)), entry) : member.getData()
            await write(target, data)
            transferred += data.length
            if(Date.now() - last > 150 || transferred === total) {
                last = Date.now()
                hooks.progress?.({transferred, total, bytesPerSecond: 0})
            }
        }
        controller.signal.throwIfAborted()
        if(installPatch) await write(patchFile, patch)
        await recoverOptions(root, members.get('configureddefaults/options.txt').getData())
        if(!current) await write(state, stateData)
        return pending.length + Number(installPatch)
    } finally {
        hooks.cancel?.(null)
    }
}

module.exports = {prepare}
