const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const path = require('node:path')
const {createHash} = require('node:crypto')
const Zip = require('adm-zip')
const {HeliosDistribution} = require('helios-core/common')
const {profile, installLoader, install} = require('../app/assets/js/prominence2')
const manifest = require('../app/assets/prominence2/manifest.json')

function describe(data){
    return {size: Buffer.byteLength(data), hash: createHash('sha256').update(data).digest('hex')}
}
async function main(){
    const temp = path.resolve(process.platform === 'win32' ? 'C:/codex/Temp' : require('node:os').tmpdir())
    await fs.mkdir(temp, {recursive:true})
    const root = await fs.mkdtemp(path.join(temp,'ktz-prominence-'))
    const common = path.join(root, 'common')
    const instances = path.join(root, 'instances')
    const config = { getCommonDirectory: () => common, getInstanceDirectory: () => instances }
    const home = path.join(instances, profile.id)
    const cache = path.join(common, 'packs', profile.id)
    const mock = path.join(root, 'bundle')
    const distro = new HeliosDistribution({servers:[profile]}, common, instances)
    const server = distro.getServerById(profile.id)
    assert.equal(server.effectiveJavaOptions.suggestedMajor, 17)
    assert.equal(server.port, 25565)
    await installLoader(common, server)
    const module = server.modules[0].subModules.find(m => m.rawModule.type === 'VersionManifest')
    assert.equal(JSON.parse(await fs.readFile(module.getPath(), 'utf8')).inheritsFrom, '1.20.1')
    await fs.writeFile(module.getPath(), 'bad')
    await installLoader(common, server)
    assert.equal(JSON.parse(await fs.readFile(module.getPath(), 'utf8')).mainClass, 'net.fabricmc.loader.impl.launch.knot.KnotClient')
    assert.equal(manifest.files.filter(f => f.path.startsWith('mods/')).length, 483)
    assert.equal(manifest.files.length, new Set(manifest.files.map(f => f.path.toLowerCase())).size)
    for(const file of manifest.files){
        assert.doesNotMatch(file.path, /(^|\/)(?:servers.*\.dat|minecraftinstance\.json|usercache\.json|.*secrets.*|logs|screenshots|saves|\.bobby|onboarding\.json)(\/|$)/i)
        assert.ok(!file.path.startsWith('xaero/'))
        if(file.source === 'bundle'){
            const data = await fs.readFile(path.join(__dirname, '../app/assets/prominence2/defaults', file.path))
            assert.deepEqual(describe(data), {hash:file.hash, size:file.size})
        }
    }
    const archive = new Zip()
    archive.addFile('overrides/config/test.json', Buffer.from('{}'))
    archive.addFile('overrides/config/empty', Buffer.alloc(0))
    archive.addFile('overrides/unlisted.txt', Buffer.from('do not extract'))
    const bytes = archive.toBuffer()
    const zip = {...describe(bytes), url:manifest.base.url}
    const asset = {path:'mods/test.jar',source:'download',url:manifest.base.url,...describe('dummy')}
    const opts = {path:'options.txt',source:'bundle',...describe('lang:ko_kr')}
    const files = [asset, opts, {path:'config/test.json',source:'base',...describe('{}')},
        {path:'config/empty', source:'base', ...describe('')}]
    const run = (items = files) => install({version: profile.version,base:zip,files:items},mock,config)
    await fs.mkdir(cache,{recursive:true})
    await fs.mkdir(mock)
    await fs.writeFile(path.join(mock,opts.path),'lang:ko_kr')
    await fs.writeFile(path.join(cache,zip.hash),bytes)
    await fs.writeFile(path.join(cache,asset.hash),'dummy')
    await fs.mkdir(path.join(instances,'tokemon'),{recursive:true})
    await fs.writeFile(path.join(instances,'tokemon','options.txt'),'old')
    assert.equal(await run(),4)
    await assert.rejects(fs.stat(path.join(home,'unlisted.txt')), {code:'ENOENT'})
    assert.equal(await run(),0)
    await fs.writeFile(path.join(home,opts.path),'lang:ja_jp')
    await fs.writeFile(path.join(home,asset.path),'wrong')
    await fs.writeFile(path.join(home,'config/test.json'),'custom')
    assert.equal(await run(),1)
    assert.equal(await fs.readFile(path.join(home,asset.path),'utf8'),'dummy')
    assert.equal(await fs.readFile(path.join(home,opts.path),'utf8'),'lang:ja_jp')
    assert.equal(await fs.readFile(path.join(home,'config/test.json'),'utf8'),'custom')
    assert.equal(await fs.readFile(path.join(instances,'tokemon','options.txt'),'utf8'),'old')
    for(const name of ['../escape','/absolute','C:/test','mods\\bad']){
        await assert.rejects(run([{...opts,path:name}]),/Invalid Prominence path/)
    }
    await assert.rejects(run([opts,opts]),/Ambiguous/)
    await assert.rejects(run([{...asset,url:'https://example.invalid/file'}]),/Unexpected/)
    await fs.writeFile(path.join(mock,'extra.txt'),'wrong')
    await assert.rejects(run([{...opts,path:'extra.txt'}]),/mismatch/)
    await assert.rejects(fs.stat(path.join(home,'extra.txt')), {code:'ENOENT'})
    console.log('Prominence II passed: Fabric, bundled defaults, first install, empty overrides, settings, repair, profile isolation and invalid input')
}
main().catch(err => { console.error(err); process.exitCode = 1 })
