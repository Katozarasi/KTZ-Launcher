const fs = require('fs-extra')
const path = require('node:path')
const { createHash, randomUUID } = require('node:crypto')

const fixed = [
    'options.txt', 'optionsshaders.txt', 'config/iris.properties', 'config/pastelpocket-client.properties',
    'config/katoquest-hud.properties', 'config/emotecraft.json', 'config/skinlayers.json',
    'config/sodium-options.json'
]
const groups = {
    'config/voicechat': /^[\w.-]+\.(properties|json|toml)$/i,
    shaderpacks: /^[^\\/:*?"<>|\x00-\x1f]+\.zip\.txt$/i
}
const limit = 8 * 1024 * 1024
const checksum = files => createHash('sha256').update(JSON.stringify(files)).digest('hex')

function safe(root, name) {
    let current = root
    for(const part of ['', ...name.split('/')]) {
        if(part === '..' || part === '.' || /[\\:]/.test(part)) throw new Error('Unsafe preferences path')
        current = path.join(current, part)
        if(fs.lstatSync(current, {throwIfNoEntry: false})?.isSymbolicLink()) throw new Error('Preferences link not allowed')
    }
    return current
}

function preferences(config, id) {
    if(!/^[a-z0-9_-]+$/i.test(id) || !id) throw new Error('Invalid preferences server')
    const game = safe(config.getInstanceDirectory(), id)
    const root = safe(config.getCommonDirectory(), 'preferences/' + id)
    function collect() {
        const names = [...fixed]
        for(const [folder, pattern] of Object.entries(groups)) {
            const dir = safe(game, folder)
            if(!fs.existsSync(dir)) continue
            for(const file of fs.readdirSync(dir).sort()) {
                if(pattern.test(file)) names.push(folder + '/' + file)
            }
        }
        let total = 0
        const files = {}
        for(const name of names) {
            const file = safe(game, name)
            if(!fs.existsSync(file)) continue
            const stat = fs.statSync(file)
            total += stat.size
            if(!stat.isFile() || total > limit) throw new Error('Invalid preferences size')
            files[name] = fs.readFileSync(file).toString('base64')
        }
        return files
    }
    function list() {
        if(!fs.existsSync(root)) return []
        return fs.readdirSync(root).filter(n => /^\d{13}-[0-9a-f-]{36}-(auto|manual|undo)\.json$/.test(n)).sort().reverse()
    }
    function read(key) {
        if(!list().includes(key)) throw new Error('Unknown preferences snapshot')
        const file = safe(root, key)
        if(fs.statSync(file).size > limit * 2) throw new Error('Invalid preferences size')
        const data = fs.readJsonSync(file)
        if(data.server !== id || !data.files || checksum(data.files) !== data.hash) throw new Error('Preferences checksum mismatch')
        for(const [name, content] of Object.entries(data.files)) {
            const parts = name.split('/')
            const pattern = groups[parts.slice(0, -1).join('/')]
            if(!fixed.includes(name) && !(pattern instanceof RegExp && pattern.test(parts.at(-1)))) throw new Error('Invalid preferences file')
            if(typeof content !== 'string' || !/^[a-zA-Z0-9+/]*={0,2}$/.test(content)) throw new Error('Invalid preferences data')
            safe(game, name)
        }
        return data
    }
    function backup(kind = 'manual') {
        if(!['manual', 'auto', 'undo'].includes(kind)) throw new Error('Invalid snapshot type')
        const files = collect()
        if(!Object.keys(files).length) return null
        const hash = checksum(files)
        const history = list().filter(n => n.endsWith('-' + kind + '.json'))
        if(kind === 'auto' && history.length) {
            try {
                if(read(history[0]).hash === hash) return history[0]
            } catch(_err) { /* Replace a damaged snapshot with a fresh one. */ }
        }
        const name = Date.now() + '-' + randomUUID() + '-' + kind + '.json'
        fs.ensureDirSync(root)
        const dest = safe(root, name)
        fs.writeFileSync(dest + '.tmp', JSON.stringify({server: id, files, hash}), {flag: 'wx'})
        fs.renameSync(dest + '.tmp', dest)
        for(const old of history.slice(4)) fs.unlinkSync(safe(root, old))
        return name
    }
    function restore(key) {
        const {files} = read(key)
        const undo = backup('undo')
        const changes = []
        try {
            for(const [name, content] of Object.entries(files)) {
                const file = safe(game, name)
                const previous = fs.existsSync(file) ? fs.readFileSync(file) : null
                const tmp = file + '.' + randomUUID() + '.tmp'
                fs.ensureDirSync(path.dirname(file))
                try {
                    fs.writeFileSync(tmp, Buffer.from(content, 'base64'), {flag: 'wx'})
                    fs.renameSync(tmp, file)
                    changes.push({file, previous})
                } finally {
                    fs.rmSync(tmp, {force: true})
                }
            }
        } catch(err) {
            for(const {file, previous} of changes.reverse()) {
                if(previous) fs.writeFileSync(file, previous)
                else fs.unlinkSync(file)
            }
            throw err
        }
        return undo
    }
    return {list, backup, restore}
}
module.exports = {preferences}
