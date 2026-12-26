const fs = require('node:fs/promises')
const path = require('node:path')
const { spawn } = require('node:child_process')
const AdmZip = require('adm-zip')
const { download, digest } = require('./transfer')
const { profile } = require('./sunlitvalley')

const mc = profile.minecraftVersion
const version = mc + '-' + profile.ktz.loaderVersion
const filename = 'forge-' + version + '-installer.jar'
const url = 'https://maven.minecraftforge.net/net/minecraftforge/forge/' + version + '/' + filename
const hash = 'f3f57465e2cbdc328193f77ba7f0c94cb64405f31ed556753d9275e8bdc06e2c'

async function valid(file, expected, algorithm) {
    try {
        return (await fs.lstat(file)).isFile() && await digest(file, algorithm) === expected
    } catch(err) {
        if(err.code === 'ENOENT') return false
        throw err
    }
}

// Pre-update can cache the installer before a Java runtime has been selected.
async function prepareInstaller(common, hooks) {
    const file = path.resolve(common, 'forge', version, filename)
    if(!await valid(file, hash, 'sha256')) {
        await download([{path: file, url, hash, algo: 'sha256', size: 6056587}], hooks)
    }
    return file
}

async function install(java, common, file) {
    const root = path.dirname(file)
    const client = path.join('versions', mc, mc + '.jar')
    await fs.mkdir(path.join(root, 'versions', mc), {recursive: true})
    await fs.copyFile(path.join(common, client), path.join(root, client))
    await fs.writeFile(path.join(root, 'launcher_profiles.json'), '{"profiles":{},"settings":{}}')
    const status = await new Promise((resolve, reject) => {
        const child = spawn(java, ['-Djava.awt.headless=true', '-jar', file, '--installClient', root], {
            cwd: root, windowsHide: true, timeout: 600000, stdio: 'ignore'
        })
        child.once('error', reject)
        child.once('close', resolve)
    })
    if(status !== 0) throw new Error('Forge client installation failed')
}

// Read library paths and launch arguments only from the verified installer.
// Keep Forge processors and generated Minecraft jars in KTZ's private runtime.
async function ensureRuntime(config, file) {
    const common = config.getCommonDirectory()
    if(file !== path.resolve(common, 'forge', version, filename) || !await valid(file, hash, 'sha256')) {
        throw new Error('Invalid Forge installer')
    }
    const installer = new AdmZip(file)
    const manifest = JSON.parse(installer.readAsText('version.json'))
    const setup = JSON.parse(installer.readAsText('install_profile.json'))
    const libs = path.join(path.dirname(file), 'libraries')
    const generated = [
        {path: 'net/minecraftforge/forge/' + version + '/forge-' + version + '-client.jar',
            sha1: setup.data.PATCHED_SHA.client.replaceAll('\'', '')},
        {path: 'net/minecraft/client/1.20.1-20230612.114412/client-1.20.1-20230612.114412-extra.jar',
            sha1: setup.data.MC_EXTRA_SHA.client.replaceAll('\'', '')}
    ]
    const fml = setup.libraries.filter(lib =>
        /^net\.minecraftforge:(fmlcore|javafmllanguage|mclanguage|lowcodelanguage|forge):/.test(lib.name))
    const artifacts = [...manifest.libraries, ...fml].map(lib => lib.downloads.artifact).concat(generated)
    async function ready() {
        for(const artifact of artifacts) {
            if(!await valid(path.join(libs, artifact.path), artifact.sha1, 'sha1')) return false
        }
        return true
    }
    if(!await ready()) {
        await install(config.getJavaExecutable(profile.id), common, file)
        if(!await ready()) throw new Error('Incomplete Forge runtime')
    }
    manifest.arguments.jvm = manifest.arguments.jvm.map(arg => arg.replaceAll('${library_directory}', () => libs))
    manifest.ktzForgeLibraries = Object.fromEntries(manifest.libraries.map(lib =>
        [lib.name.split(':').slice(0, 2).join(':'), path.join(libs, lib.downloads.artifact.path)]))
    return manifest
}

module.exports = {prepareInstaller, ensureRuntime}
