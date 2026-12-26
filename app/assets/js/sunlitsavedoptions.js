const fs = require('node:fs/promises')
const path = require('node:path')
const {randomUUID} = require('node:crypto')

async function regular(file, directory = false) {
    try {
        const info = await fs.lstat(file)
        return directory ? info.isDirectory() : info.isFile() && info.nlink === 1
    } catch(err) {
        if(err.code === 'ENOENT' || err.code === 'ENOTDIR') return false
        throw err
    }
}

// Require the exception and Platform frame in the same resource-pack failure.
function resetByPlatform(log) {
    let inReset = false, concurrent = false
    for(const line of log.split(/\r?\n/)) {
        if(line.endsWith('Caught error loading resourcepacks, removing all selected resourcepacks')) {
            inReset = true
            concurrent = false
        } else if(inReset) {
            if(/^(?:Caused by: |java\.util\.concurrent\.CompletionException: )?java\.util\.ConcurrentModificationException$/.test(line)) {
                concurrent = true
            } else if(concurrent && /^\s+at net\.minecraft\.client\.resources\.model\.ModelBakery\.handler\$[\w]+\$addModel\(ModelBakery\.java:\d+\)/.test(line)) {
                return true
            } else if(!/^\s+at /.test(line)) {
                inReset = false
            }
        }
    }
    return false
}

const fields = /^(lang|resourcePacks|incompatibleResourcePacks):([^\r\n]*)/gm
function options(text) {
    const values = [...text.matchAll(fields)].map(([, key, value]) => [key, value])
    return values.length === 3 ? Object.fromEntries(values) : {}
}

async function recoverOptions(root, defaults) {
    if(!path.isAbsolute(root)) return false
    for(let dir = path.resolve(root); ; dir = path.dirname(dir)) {
        if(!await regular(dir, true)) return false
        if(path.dirname(dir) === dir) break
    }
    const file = path.join(root, 'options.txt')
    const logs = path.join(root, 'logs')
    const log = path.join(logs, 'latest.log')
    if(!await regular(file) || !await regular(logs, true) || !await regular(log)) return false

    // Latin-1 gives a reversible byte mapping, including mixed endings and non-ASCII keys.
    const original = await fs.readFile(file)
    const text = original.toString('latin1')
    const current = options(text)
    if(!['en_us', 'ko_kr'].includes(current.lang) || current.resourcePacks !== '[]' ||
        current.incompatibleResourcePacks !== '[]') return false
    if(!resetByPlatform(await fs.readFile(log, 'utf8'))) return false
    const saved = options(defaults.toString('latin1'))
    if(saved.lang !== 'ko_kr' || !saved.resourcePacks?.startsWith('["') ||
        !saved.incompatibleResourcePacks?.startsWith('[')) return false

    const updated = Buffer.from(text.replace(fields, (_, key) => key + ':' + saved[key]), 'latin1')
    const stem = file + '.ktz-sunlit-' + randomUUID()
    const temp = stem + '.tmp'
    await fs.writeFile(temp, updated, {flag: 'wx', mode: 0o600})
    try {
        await fs.writeFile(stem + '.bak', original, {flag: 'wx', mode: 0o600})
        if(!await regular(file) || !(await fs.readFile(file)).equals(original)) return false
        await fs.rename(temp, file)
        return true
    } finally {
        await fs.rm(temp, {force: true})
    }
}

module.exports = {recoverOptions}
