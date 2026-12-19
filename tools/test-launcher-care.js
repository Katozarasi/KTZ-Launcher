const assert = require('node:assert/strict')
const fs = require('fs-extra')
const http = require('node:http')
const crypto = require('node:crypto')
const vm = require('node:vm')
const path = require('node:path')
const {once} = require('node:events')
const {download} = require('../app/assets/js/transfer')
const {preferences} = require('../app/assets/js/preferences')
const {classify, lastDiagnosis, metrics} = require('../app/assets/js/diagnosis')
const js = path.join(__dirname, '../app/assets/js')
fs.ensureDirSync('C:/codex/Temp')
const root = fs.mkdtempSync('C:/codex/Temp/ktz-350-test-')
const hash = data => crypto.createHash('sha256').update(data).digest('hex')

async function transfers(){
    const data = crypto.randomBytes(280000)
    const ranges = []
    let mode
    const server = http.createServer((request, response) => {
        const offset = Number(request.headers.range?.match(/\d+/)?.[0] || 0)
        ranges.push(offset)
        if(mode === 'pause'){
            response.writeHead(200, {'content-length': data.length})
            response.write(data.subarray(0, 120000))
            return
        }
        if(mode === 'bad' && offset){
            response.writeHead(206, {'content-range': 'bytes 1-2/3'})
            return response.end('ab')
        }
        if(mode !== 'ignore' && offset){
            response.writeHead(206, {'content-range': 'bytes ' + offset + '-' + (data.length - 1) + '/' + data.length})
            return response.end(data.subarray(offset))
        }
        response.end(mode === 'corrupt' ? Buffer.alloc(data.length) : data)
    })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    try {
        const asset = {
            path: path.join(root, '사용자 경로', '시험.jar'), url: 'http://127.0.0.1:' + server.address().port + '/pack',
            algo: 'sha256', hash: hash(data), size: data.length
        }
        fs.outputFileSync(asset.path, 'old')
        for(const test of ['resume', 'ignore', 'bad']){
            mode = 'pause'
            let cancel, called = false
            await assert.rejects(download([asset], {
                cancel: action => { cancel = action },
                progress: info => {
                    if(info.transferred > 0 && !called) {
                        called = true
                        setTimeout(cancel, 50)
                    }
                }
            }), err => err.code === 'KTZ_CANCEL')
            assert.equal(cancel, null)
            assert.equal(fs.readFileSync(asset.path, 'utf8'), 'old')
            mode = test
            ranges.length = 0
            await download([asset])
            assert.ok(ranges[0] > 0 && ranges[0] <= 120000)
            if(test === 'bad') assert.equal(ranges[1], 0)
            assert.deepEqual(fs.readFileSync(asset.path), data)
            fs.writeFileSync(asset.path, 'old')
        }
        mode = 'corrupt'
        await assert.rejects(download([asset]), /SHA-256 mismatch/)
        assert.equal(fs.readFileSync(asset.path, 'utf8'), 'old')
        assert.deepEqual(fs.readdirSync(path.dirname(asset.path)), ['시험.jar'])
        mode = 'ok'
        const files = Array.from({length: 13}, (_, n) => ({...asset, path: path.join(root, n + '.jar')}))
        await download(files)
        assert.ok(files.every(a => hash(fs.readFileSync(a.path)) === asset.hash))
        console.log('PASS: cancel, resume, ignored Range, invalid Range, corrupt payload, 13 parallel files')
    } finally {
        server.closeAllConnections()
        server.close()
    }
}

function backups(){
    const config = {getCommonDirectory: () => path.join(root, 'common'), getInstanceDirectory: () => root}
    const game = path.join(root, 'astervale')
    const store = preferences(config, 'astervale')
    const files = ['options.txt', 'config/voicechat/voicechat-client.properties', 'config/pastelpocket-client.properties', 'config/iris.properties', 'shaderpacks/test.zip.txt']
    for(const name of files) fs.outputFileSync(path.join(game, name), 'original')
    fs.outputFileSync(path.join(game, 'config.json'), 'SECRET')
    const key = store.backup('auto')
    assert.equal(store.backup('auto'), key)
    assert.equal(store.list().length, 1)
    for(const name of files) fs.outputFileSync(path.join(game, name), 'changed')
    const undo = store.restore(key)
    assert.ok(files.every(name => fs.readFileSync(path.join(game, name), 'utf8') === 'original'))
    store.restore(undo)
    assert.ok(files.every(name => fs.readFileSync(path.join(game, name), 'utf8') === 'changed'))
    assert.deepEqual(preferences(config, 'tokemon').list(), [])
    const backupPath = path.join(config.getCommonDirectory(), 'preferences', 'astervale', key)
    const json = fs.readJsonSync(backupPath)
    assert.deepEqual(Object.keys(json.files).sort(), files.sort())
    json.files['../config.json'] = 'QUJD'
    fs.writeJsonSync(backupPath, json)
    assert.throws(() => store.restore(key), /checksum/)
    json.hash = hash(JSON.stringify(json.files))
    fs.writeJsonSync(backupPath, json)
    assert.throws(() => store.restore(key), /Invalid preferences/)
    for(let n = 0; n < 7; n++) store.backup()
    assert.equal(store.list().filter(key => key.endsWith('manual.json')).length, 5)
    console.log('PASS: backup, rollback, isolation, path and tamper checks, retention')
}

async function auth(){
    let calls = 0, saved = 0
    const user = {uuid: 'test', type: 'microsoft', accessToken: 'old', expiresAt: Date.now() + 30000,
        microsoft: {expires_at: Date.now() + 70000, access_token: 'stale', refresh_token: 'refresh'}}
    let selected = user
    const config = {
        getSelectedAccount: () => selected,
        updateMicrosoftAuthAccount: (uuid, token, _ms, refresh, _expires, expiresAt) => {
            assert.equal(uuid, user.uuid)
            assert.equal(refresh, 'new')
            Object.assign(user, {accessToken: token, expiresAt})
            saved++
        },
        save: () => {}
    }
    const result = data => Promise.resolve({data, responseStatus: 'OK'})
    const api = {
        getAccessToken: () => { calls++; return result({access_token: 'active', refresh_token: 'new', expires_in: 3600}) },
        getXBLToken: token => token === 'stale' ? Promise.reject(new Error('revoked')) : result({}),
        getXSTSToken: () => result({}), getMCAccessToken: () => result({access_token: 'game', expires_in: 3600}),
        getMCProfile: () => result({id: 'test'})
    }
    const mocks = {
        './configmanager': config, 'helios-core/microsoft': {MicrosoftAuth: api, MicrosoftErrorCode: {UNKNOWN: 1}},
        'helios-core': {LoggerUtil: {getLogger: () => ({warn(){}})}}, 'helios-core/common': {RestResponseStatus: {ERROR: 'ERR'}},
        './langloader': {queryJS: () => 'retry'}
    }
    const sandbox = {exports: {}, require: id => mocks[id] || {}}
    vm.runInNewContext(fs.readFileSync(path.join(js, 'authmanager.js'), 'utf8'), sandbox)
    const validate = sandbox.exports.validateSelected
    assert.equal(await validate(), true)
    assert.equal(calls, 0)
    assert.deepEqual(await Promise.all([validate({forLaunch: true}), validate({forLaunch: true})]), [true, true])
    assert.equal(calls, 1)
    assert.equal(await validate({forLaunch: true}), true)
    assert.equal(saved, 1)
    const pending = validate({force: true})
    selected = {...user}
    assert.equal(await pending, false)
    assert.equal(saved, 1)
    console.log('PASS: launch expiry margin, one shared renewal, fallback and stale account protection')
}

async function main(){
    await transfers()
    backups()
    await auth()
    const file = path.join(root, 'latest.log')
    fs.writeFileSync(file, 'a'.repeat(260000) + '\nfailed to log in: Invalid session\n')
    assert.equal(await lastDiagnosis(file), 'KTZ-1003')
    assert.equal(classify({code: 'ENOSPC'}), 'KTZ-1005')
    assert.equal(classify('Failed to download resource pack'), 'KTZ-1007')
    assert.equal(classify('java.lang.OutOfMemoryError'), 'KTZ-1001')
    assert.equal(classify('Incompatible mods found!'), 'KTZ-1004')
    assert.equal(classify('UnsupportedClassVersionError'), 'KTZ-1002')
    assert.match(metrics({transferred: 0, total: 100, bytesPerSecond: 2}), /ETA 0:50/)
    console.log('PASS: bounded diagnosis, memory, Java, session, mods, disk and resource pack')
}

main().catch(err => {
    console.error(err)
    process.exitCode = 1
}).finally(() => fs.removeSync(root))
