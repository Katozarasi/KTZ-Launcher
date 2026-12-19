const assert = require('node:assert/strict')
const fs = require('fs-extra')
const crypto = require('node:crypto')
const path = require('node:path')
const os = require('node:os')
const vm = require('node:vm')
const { Readable } = require('node:stream')
const { createRequire } = require('node:module')
const AdmZip = require('adm-zip')
const mods = require('../app/assets/js/astervalemods')
const fallback = require('../app/assets/js/astervale-fallback.json')

const tmp = process.platform === 'win32' && fs.existsSync('C:\\codex\\Temp')
    ? 'C:\\codex\\Temp\\ktz-integrity' : os.tmpdir()
fs.ensureDirSync(tmp)
const root = fs.mkdtempSync(path.join(tmp, 'integrity-'))
const common = path.join(root, 'common')
const pack = path.join(common, 'packs', 'astervale')
const game = path.join(root, 'instances', 'astervale')
const stateFile = path.join(game, '.ktz-pack-state.json')
const local = path.join(game, '.ktz-local-mods.json')
const server = { minecraftVersion: '26.3', ktz: { loader: 'neoforge', loaderVersion: '26.3.0.101' } }
const sha = body => crypto.createHash('sha256').update(body).digest('hex')
const read = name => fs.readFileSync(path.join(game, name), 'utf8')
const write = (name, content) => fs.outputFileSync(path.join(game, name), content)
const state = () => fs.readJsonSync(stateFile)
const a = 'mods/first.jar'
const b = 'mods/second.jar'
const files = {
    [a]: 'first', [b]: 'other', 'resourcepacks/test.zip': 'pack', 'emotes/test.emotecraft': 'emote',
    'shaderpacks/test.zip': 'shader', 'config/example.json': '{"volume":1,"new":true}'
}
const zip = new AdmZip()
for(const [name, body] of Object.entries(files)) zip.addFile(name, Buffer.from(body))
const archive = zip.toBuffer()
const indexed = mods.fromArchive(zip)
const release = {
    schemaVersion: 1, packId: 'astervale', version: '2.0.1', minecraftVersion: server.minecraftVersion,
    loader: { type: server.ktz.loader, version: server.ktz.loaderVersion }, fileName: 'pack.zip',
    url: 'https://example.invalid/pack.zip', sha256: sha(archive), size: archive.length,
    preserveClientPreferences: true, modFiles: indexed, resourcePacks: ['test.zip'], shaderPacks: ['test.zip']
}
let remote = release
let downloads = 0
let network = archive
let failCommit = false
const got = url => ({
    text: async () => {
        if(!remote || url.includes('-files.json')) throw new Error('Simulated offline')
        return JSON.stringify(remote)
    }
})
got.stream = () => {
    downloads++
    if(!network) throw new Error('Simulated download failure')
    const response = Readable.from([network])
    process.nextTick(() => response.emit('response', {statusCode: 200, headers: {}}))
    return response
}
const source = path.join(__dirname, '..', 'app/assets/js/astervalepackmanager.js')
const projectRequire = createRequire(source)
const sandbox = {
    module: { exports: {} }, console, globalThis: {},
    require: id => {
        if(id === './configmanager') return { getCommonDirectory: () => common, getInstanceDirectory: () => path.dirname(game) }
        if(id === '@electron/remote') return { app: { getVersion: () => '3.4.5' } }
        if(id === './astervale-fallback.json') return release
        if(id === 'got') return got
        if(id === 'fs-extra') return {
            ...fs,
            renameSync: (from, to) => {
                if(failCommit && to === stateFile) throw Error('Simulated state write failure')
                return fs.renameSync(from, to)
            }
        }
        return projectRequire(id)
    }
}
vm.runInNewContext(fs.readFileSync(source, 'utf8'), sandbox, { filename: source })
const api = sandbox.module.exports
const prepare = () => api.prepare('astervale', server)
const cached = path.join(pack, 'downloads', release.version, release.fileName)

async function main(){
    assert.equal(fallback.packId, 'astervale')
    assert.ok(mods.checkIndex(fallback.modFiles, fallback.modFiles.map(f => f.path)).length)
    assert.equal(await api.prepare('tokemon', {}), null)
    assert.equal(fs.existsSync(common), false)

    // Start from a schema-2 installation, without remote metadata or a cached manifest.
    for(const [name, body] of Object.entries(files)) write(name, body)
    const legacy = { schemaVersion: 2, installedVersion: release.version, packId: 'astervale',
        managedFiles: Object.keys(files), sha256: release.sha256 }
    fs.outputJsonSync(stateFile, legacy)
    const personal = {
        'options.txt': 'resourcePacks:[]\nfov:0.25\n',
        'config/iris.properties': 'enableShaders=false\nshaderPack=mine.zip\n',
        'config/voicechat/voicechat-client.properties': 'volume=2\n',
        'config/pastelpocket-client.properties': 'hide=true\n',
        'journeymap/waypoints/example.json': '{"test":true}\n'
    }
    for(const [name, body] of Object.entries(personal)) write(name, body)
    remote = null
    await prepare()
    assert.equal(state().schemaVersion, 3)
    assert.equal(downloads, 0)
    assert.deepEqual(state().modFiles, indexed)

    fs.outputFileSync(cached, archive)
    fs.unlinkSync(path.join(game, a))
    const untouched = fs.statSync(path.join(game, b)).mtimeMs
    await prepare()
    assert.equal(read(a), files[a])
    assert.equal(fs.statSync(path.join(game, b)).mtimeMs, untouched)
    write(b, 'wrong')
    await prepare()
    assert.equal(read(b), files[b])
    assert.equal(downloads, 0)
    const backups = path.join(pack, 'mod-backups')
    assert.equal(fs.readFileSync(path.join(backups, fs.readdirSync(backups)[0], b), 'utf8'), 'wrong')
    console.log('PASS: offline fallback, migration, missing file, same-size corruption, backups and cache reuse')

    write(a, 'local')
    fs.outputJsonSync(local, {packId: 'astervale', version: release.version, mods: [a]})
    write(b, 'wrong')
    await prepare()
    assert.equal(read(a), 'local')
    assert.equal(read(b), files[b])
    assert.throws(() => api.reset(), /로컬 개발/)
    const dev = 'mods/local-dev.jar'
    fs.renameSync(path.join(game, a), path.join(game, dev))
    fs.outputJsonSync(local, {packId: 'astervale', version: release.version, mods: [{path: a, replacement: dev}]})
    await prepare()
    assert.equal(read(dev), 'local')
    assert.equal(fs.existsSync(path.join(game, a)), false)
    remote = {...release, version: '2.0.2'}
    await assert.rejects(prepare, /로컬 개발/)
    assert.equal(read(dev), 'local')
    fs.unlinkSync(local)
    fs.renameSync(path.join(game, dev), path.join(game, a))
    console.log('PASS: explicitly pinned local builds survive ordinary prepare, reset and upgrades')

    remote = {...release, version: '2.0.0'}
    fs.writeFileSync(cached, Buffer.alloc(archive.length))
    network = Buffer.alloc(archive.length)
    await assert.rejects(prepare, /SHA-256 mismatch/)
    assert.equal(read(a), 'local')
    assert.equal(state().installedVersion, release.version)
    network = archive
    assert.equal((await prepare()).version, release.version)
    assert.equal(read(a), files[a])
    assert.equal(downloads, 2)
    console.log('PASS: no downgrade and no install from damaged cache or corrupt download')

    // Ensure an older release without modFiles cannot inherit the bundled index.
    remote = {...release, version: '2.0.0'}
    delete remote.modFiles
    fs.writeJsonSync(stateFile, {...legacy, installedVersion: remote.version})
    fs.outputFileSync(path.join(pack, 'downloads', remote.version, remote.fileName), archive)
    await prepare()
    assert.equal(state().manifest.modFiles, undefined)
    assert.deepEqual(state().modFiles, indexed)
    remote = release
    write('config/example.json', '{"volume":0.2}')
    write(a, 'local')
    const priorState = fs.readFileSync(stateFile)
    failCommit = true
    await assert.rejects(prepare, /Simulated state write failure/)
    assert(fs.readFileSync(stateFile).equals(priorState))
    assert.equal(read(a), 'local')
    assert.equal(read('config/example.json'), '{"volume":0.2}')
    for(const [name, body] of Object.entries(personal)) assert.equal(read(name), body)
    failCommit = false
    await prepare()
    assert.equal(read(a), files[a])
    assert.equal(fs.readFileSync(path.join(pack, 'backup', state().backupPath, a), 'utf8'), 'local')
    assert.deepEqual(JSON.parse(read('config/example.json')), {volume: 0.2, new: true})
    for(const [name, body] of Object.entries(personal)) assert.equal(read(name), body)
    console.log('PASS: old release, failed commit rollback, upgrade, settings and developer backup')

    remote = null
    fs.removeSync(pack)
    network = null
    await prepare()
    assert.equal(state().installedVersion, release.version)
    assert.equal(downloads, 2)
    assert.throws(() => mods.checkIndex(indexed.slice(1), [a,b]))
    assert.throws(() => mods.checkIndex([{...indexed[0],path:'mods/../bad.jar'}], ['mods/../bad.jar']))
    console.log('PASS: healthy installation without remote/cache, incomplete inventory and invalid paths')
}

main().catch(err => { console.error(err); process.exitCode = 1 }).finally(() => fs.removeSync(root))
