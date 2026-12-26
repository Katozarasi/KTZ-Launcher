// Fail before publishing if the installer and updater metadata do not match.
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const assert = require('node:assert/strict')
const yaml = require('js-yaml')
const asar = require('@electron/asar')
const version = require('../package.json').version
const directory = path.resolve(process.argv[2] || 'dist')

async function hash(file, algorithm, encoding){
    const digest = crypto.createHash(algorithm)
    for await(const chunk of fs.createReadStream(file)) digest.update(chunk)
    return digest.digest(encoding)
}
async function main(){
    assert.match(version, /^\d+\.\d+\.\d+$/, 'Stable version required')
    const installerName = `KTZ-Launcher-setup-${version}.exe`
    const installer = path.join(directory, installerName)
    const portable = path.join(directory, `KTZ-Launcher-portable-${version}.zip`)
    const manifestPath = path.join(directory, 'latest.yml')
    const manifest = yaml.load(fs.readFileSync(manifestPath, 'utf8'))
    assert.equal(manifest.version, version)
    const entry = manifest.files.find(file => file.url === installerName)
    assert.ok(entry, 'Installer missing from latest.yml')
    assert.equal(manifest.path, installerName)
    const sha512 = await hash(installer, 'sha512', 'base64')
    assert.equal(entry.sha512, sha512)
    assert.equal(manifest.sha512, sha512)
    assert.equal(entry.size, fs.statSync(installer).size)
    for(const file of [installer, installer + '.blockmap', portable]) assert.ok(fs.statSync(file).size > 1000)
    const archive = path.join(directory, 'win-unpacked/resources/app.asar')
    const files = asar.listPackage(archive).map(file => file.split(path.sep).join('/'))
    for(const required of ['/app/launcherShell.ejs', '/app/skins.ejs', '/app/assets/js/scripts/ktzSkins.js', '/app/assets/js/skinmanager.js']) assert.ok(files.includes(required), `Missing ${required}`)
    for(const required of ['/app/assets/js/javadiscovery.js', '/app/assets/js/javadiscoveryworker.js', '/app/assets/js/configureddistribution.js']) assert.ok(files.includes(required), `Missing runtime fix ${required}`)
    for(const privateRoot of ['/tools', '/admin', '/.codex-remote-attachments', '/.github', '/output', '/.ktz-cache']) assert.ok(!files.some(file => file === privateRoot || file.startsWith(privateRoot + '/')), `Private files packaged: ${privateRoot}`)
    for(const required of ['/app/assets/js/javaruntime.js', '/app/assets/js/packcompatibility.js']) assert.ok(files.includes(required), `Missing Minecraft 26 runtime support: ${required}`)
    for(const name of ['astervalemods.js', 'astervalepackmanager.js', 'astervale-fallback.json', 'scripts/ktzCare.js', 'gamefiles.js', 'transfer.js', 'preferences.js', 'diagnosis.js']){
        const relative = 'app/assets/js/' + name
        assert.ok(files.includes('/' + relative), 'Missing pack recovery file ' + relative)
        assert.deepEqual(asar.extractFile(archive, path.normalize(relative)), fs.readFileSync(path.join(__dirname, '..', relative)))
    }
    const fallback = JSON.parse(asar.extractFile(archive, path.normalize('app/assets/js/astervale-fallback.json')))
    const sunlit = require('../app/assets/sunlitvalley/manifest.json')
    const {profile} = require('../app/assets/js/sunlitvalley')
    assert.equal(sunlit.version, profile.version)
    assert.equal(sunlit.minecraftVersion, profile.minecraftVersion)
    assert.equal(sunlit.loader, profile.ktz.loader + '-' + profile.ktz.loaderVersion)
    assert.equal(sunlit.files.length, 364)
    for(const name of ['js/sunlitvalley.js', 'js/sunlitpack.js', 'js/sunlitforge.js', 'sunlitvalley/manifest.json',
        'js/sunlitrenderfix.js', 'js/sunlitsavedoptions.js', 'sunlitvalley/render-fix.js',
        'sunlitvalley/korean.zip', 'images/servers/sunlitvalley_bg.png']){
        const relative = 'app/assets/' + name
        const packaged = asar.extractFile(archive, path.normalize(relative))
        assert.deepEqual(packaged, fs.readFileSync(path.join(__dirname, '..', relative)))
        if(name === 'sunlitvalley/korean.zip'){
            assert.equal(crypto.createHash('sha256').update(packaged).digest('hex'), sunlit.locale.hash)
        }
    }
    const inventory = require('../docs/packs/astervale-files.json')
    assert.deepEqual(fallback, require('../docs/packs/astervale.json'))
    assert.equal(inventory.version, fallback.version)
    assert.ok(fallback.modFiles.length > 0)
    assert.deepEqual(fallback.modFiles, inventory.files.filter(file => file.path.startsWith('mods/')))
    assert.equal(JSON.parse(asar.extractFile(archive, 'package.json')).version, version)
    const update = yaml.load(fs.readFileSync(path.join(directory, 'win-unpacked/resources/app-update.yml'), 'utf8'))
    assert.equal(update.provider, 'github')
    assert.equal(update.owner, 'Katozarasi')
    assert.equal(update.repo, 'KTZ-Launcher')
    const result = { version, installer: installerName, installerSize: entry.size, installerSha256: await hash(installer, 'sha256', 'hex'), portableSha256: await hash(portable, 'sha256', 'hex'), updaterHashMatched: true, privateFilesExcluded: true, fallbackVersion: fallback.version, verifiedModEntries: fallback.modFiles.length }
    console.log(JSON.stringify(result, null, 2))
    fs.writeFileSync(path.join(directory, 'release-verification.json'), JSON.stringify(result, null, 2) + '\n')
}
main().catch(error => { console.error(error.message); process.exitCode = 1 })
